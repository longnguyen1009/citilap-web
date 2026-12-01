import { adminAuditStatements } from '../admin-context';
import type { D1Database, R2Bucket, ImagesBinding } from '@cloudflare/workers-types';
import {
  DEFAULT_MEDIA_FOLDERS,
  googleDriveFileId,
  mediaBulkMoveSchema,
  mediaEditSchema,
  mediaFolderCreateSchema,
  mediaQuerySchema,
  slugifyMediaFolder,
  tiktokVideoId,
  videoSchema,
  youtubeId,
  type MediaAssetDto,
  type MediaAssetType,
  type MediaFilterKind,
  type MediaFolderDto,
  type MediaUsageDto,
} from '../../contracts/cms/media';
import { detectImageSignature, extractImageDimensions } from '../../infra/cloudflare/r2/storage';

export type CloudflareImagesBinding = ImagesBinding;

export interface MediaEnvironment {
  DB: D1Database;
  PRODUCT_MEDIA: R2Bucket;
  IMAGES?: CloudflareImagesBinding;
}
export class MediaError extends Error {
  status: number;
  issues?: Array<{ path: string; message: string }>;
  constructor(message: string, status = 400, issues?: Array<{ path: string; message: string }>) {
    super(message);
    this.status = status;
    if (issues) this.issues = issues;
  }
}
type Row = Omit<MediaAssetDto, 'url' | 'usageCount' | 'assetType' | 'embedUrl' | 'thumbnailUrl'> & {
  storageKey: string | null;
  externalId: string | null;
  folder?: string;
};
export const PAGE_SIZE = 24;
const fields = 'a.*,(SELECT count(*) FROM MediaUsage u WHERE u.assetId=a.id) AS usageCount';

const schemaReadyByDb = new WeakMap<D1Database, Promise<void>>();

/**
 * Lightweight schema check: `MediaFolder` and `MediaAsset_folder_idx` are now created
 * by D1 migration 0032, so normal read requests avoid running DDL/writes on cold starts.
 */
export async function ensureMediaFolderSchema(db: D1Database): Promise<void> {
  const existing = schemaReadyByDb.get(db);
  if (existing) return existing;

  const task = (async () => {
    // Fast read-only probe: if MediaFolder already has rows, skip all DDL/seed writes.
    try {
      const probe = await db.prepare('SELECT 1 AS ok FROM MediaFolder LIMIT 1').first<{ ok: number }>();
      if (probe?.ok === 1) return;
    } catch {
      // Table missing in an unmigrated local/test DB; fall through to bootstrap.
    }

    let addedColumn = false;
    try {
      await db.prepare("ALTER TABLE MediaAsset ADD COLUMN folder TEXT NOT NULL DEFAULT 'general'").run();
      addedColumn = true;
    } catch {
      // Column `folder` already exists on MediaAsset
    }

    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS MediaFolder (
          slug TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          sortOrder INTEGER NOT NULL DEFAULT 100,
          isSystem INTEGER NOT NULL DEFAULT 0,
          createdAt TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
        )`,
      )
      .run();

    await db
      .prepare('CREATE INDEX IF NOT EXISTS MediaAsset_folder_idx ON MediaAsset(state, folder, createdAt DESC)')
      .run()
      .catch(() => undefined);

    await db.batch(
      DEFAULT_MEDIA_FOLDERS.map((f) =>
        db
          .prepare('INSERT OR IGNORE INTO MediaFolder(slug, name, sortOrder, isSystem) VALUES(?, ?, ?, ?)')
          .bind(f.slug, f.name, f.sortOrder, f.isSystem ? 1 : 0),
      ),
    );

    if (addedColumn) {
      await db
        .batch([
          db.prepare("UPDATE MediaAsset SET folder = 'brands' WHERE folder = 'general' AND storageKey LIKE 'brand/%'"),
          db.prepare(
            "UPDATE MediaAsset SET folder = 'videos-docs' WHERE folder = 'general' AND (kind = 'VIDEO' OR mimeType = 'application/pdf')",
          ),
          db.prepare(
            "UPDATE MediaAsset SET folder = 'products' WHERE folder = 'general' AND (storageKey LIKE 'products/%' OR EXISTS (SELECT 1 FROM MediaUsage u WHERE u.assetId = MediaAsset.id AND u.ownerType = 'PRODUCT'))",
          ),
        ])
        .catch(() => undefined);
    }
  })().catch((err) => {
    schemaReadyByDb.delete(db);
    throw err;
  });

  schemaReadyByDb.set(db, task);
  return task;
}

export async function listMediaFolders(
  db: D1Database,
  state: 'READY' | 'ARCHIVED' = 'READY',
): Promise<{ folders: MediaFolderDto[]; totalAllFolders: number }> {
  await ensureMediaFolderSchema(db);
  const [folderRows, countRows] = await Promise.all([
    db
      .prepare('SELECT slug, name, isSystem FROM MediaFolder ORDER BY sortOrder ASC, name ASC')
      .all<{ slug: string; name: string; isSystem: number }>(),
    db
      .prepare("SELECT coalesce(folder, 'general') AS folder, count(*) AS cnt FROM MediaAsset WHERE state = ? GROUP BY coalesce(folder, 'general')")
      .bind(state)
      .all<{ folder: string; cnt: number }>(),
  ]);

  const counts = new Map<string, number>();
  let totalAllFolders = 0;
  for (const r of countRows.results) {
    const slug = r.folder || 'general';
    counts.set(slug, (counts.get(slug) || 0) + (r.cnt || 0));
    totalAllFolders += r.cnt || 0;
  }

  const folders: MediaFolderDto[] = folderRows.results.map((f) => ({
    slug: f.slug,
    name: f.name,
    isSystem: Boolean(f.isSystem),
    count: counts.get(f.slug) || 0,
  }));

  const knownSlugs = new Set(folders.map((f) => f.slug));
  for (const [slug, count] of counts.entries()) {
    if (!knownSlugs.has(slug)) {
      folders.push({
        slug,
        name: slug,
        isSystem: false,
        count,
      });
    }
  }

  return { folders, totalAllFolders };
}

export async function createMediaFolder(db: D1Database, input: unknown) {
  await ensureMediaFolderSchema(db);
  const data = mediaFolderCreateSchema.parse(input);
  const slug = slugifyMediaFolder(data.slug || data.name);
  if (slug === 'all') {
    throw new MediaError('Tên thư mục không hợp lệ.');
  }
  const existing = await db.prepare('SELECT slug FROM MediaFolder WHERE slug = ?').bind(slug).first<{ slug: string }>();
  if (existing) {
    throw new MediaError('Thư mục này đã tồn tại.', 409);
  }
  await db.batch([
    db
      .prepare('INSERT INTO MediaFolder(slug, name, sortOrder, isSystem) VALUES(?, ?, 55, 0)')
      .bind(slug, data.name.trim()),
    ...adminAuditStatements(db, 'media.folder.create', slug, `Created media folder ${data.name.trim()}`),
  ]);
  const { folders } = await listMediaFolders(db, 'READY');
  return { slug, name: data.name.trim(), folders };
}

export async function deleteMediaFolder(db: D1Database, rawSlug: string) {
  await ensureMediaFolderSchema(db);
  const slug = rawSlug.trim();
  const folder = await db
    .prepare('SELECT slug, name, isSystem FROM MediaFolder WHERE slug = ?')
    .bind(slug)
    .first<{ slug: string; name: string; isSystem: number }>();
  if (!folder) throw new MediaError('Không tìm thấy thư mục.', 404);
  if (folder.isSystem || DEFAULT_MEDIA_FOLDERS.some((f) => f.slug === slug)) {
    throw new MediaError('Không thể xóa thư mục mặc định của hệ thống.', 400);
  }
  await db.batch([
    db.prepare("UPDATE MediaAsset SET folder = 'general' WHERE folder = ?").bind(slug),
    db.prepare('DELETE FROM MediaFolder WHERE slug = ?').bind(slug),
    ...adminAuditStatements(db, 'media.folder.delete', slug, `Deleted media folder ${folder.name}`),
  ]);
  const { folders } = await listMediaFolders(db, 'READY');
  return { deleted: slug, folders };
}

export async function bulkMoveMediaAssets(db: D1Database, input: unknown) {
  await ensureMediaFolderSchema(db);
  const data = mediaBulkMoveSchema.parse(input);
  const targetFolder = await db
    .prepare('SELECT slug FROM MediaFolder WHERE slug = ?')
    .bind(data.folder)
    .first<{ slug: string }>();
  if (!targetFolder) throw new MediaError('Thư mục đích không tồn tại.', 404);

  const placeholders = data.assetIds.map(() => '?').join(',');
  await db
    .prepare(`UPDATE MediaAsset SET folder = ?, updatedAt = ? WHERE id IN (${placeholders})`)
    .bind(data.folder, new Date().toISOString(), ...data.assetIds)
    .run();

  return { moved: data.assetIds.length, folder: data.folder };
}

export function resolveMediaPresentation(row: {
  id: string;
  storageKey: string | null;
  externalId: string | null;
  mimeType: string | null;
  provider: string;
  kind: 'IMAGE' | 'VIDEO';
}): {
  assetType: MediaAssetType;
  url: string | null;
  embedUrl: string | null;
  thumbnailUrl: string | null;
} {
  const { storageKey, externalId, mimeType, provider, kind } = row;
  const libraryUrl = storageKey?.startsWith('library/')
    ? `/api/library/${encodeURIComponent(row.id)}`
    : storageKey && /^(products|brand)\/[a-zA-Z0-9_./-]+\.(png|jpe?g|webp|svg)$/.test(storageKey) && !storageKey.includes('..')
      ? `/api/media/${storageKey}`
      : null;

  if (provider === 'YOUTUBE' && externalId) {
    return {
      assetType: 'YOUTUBE',
      url: `https://www.youtube.com/watch?v=${externalId}`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${externalId}`,
      thumbnailUrl: `https://i.ytimg.com/vi/${externalId}/hqdefault.jpg`,
    };
  }

  if (mimeType === 'video/tiktok' || externalId?.startsWith('tiktok:')) {
    const vid = externalId?.replace(/^tiktok:/, '') || '';
    return {
      assetType: 'TIKTOK',
      url: vid ? `https://www.tiktok.com/@tiktok/video/${vid}` : null,
      embedUrl: vid ? `https://www.tiktok.com/player/v1/${vid}` : null,
      thumbnailUrl: null,
    };
  }

  if (externalId?.startsWith('gdrive:')) {
    const fileId = externalId.slice('gdrive:'.length);
    const isPdf = mimeType === 'application/pdf';
    return {
      assetType: isPdf ? 'PDF' : 'GDRIVE',
      url: `https://drive.google.com/file/d/${fileId}/view`,
      embedUrl: `https://drive.google.com/file/d/${fileId}/preview`,
      thumbnailUrl: `https://lh3.googleusercontent.com/d/${fileId}=w640`,
    };
  }

  if (mimeType === 'application/pdf') {
    const pdfUrl = libraryUrl || (externalId?.startsWith('https://') ? externalId : null);
    return {
      assetType: 'PDF',
      url: pdfUrl,
      embedUrl: pdfUrl,
      thumbnailUrl: null,
    };
  }

  if (mimeType === 'image/svg+xml') {
    const svgUrl = libraryUrl || (externalId?.startsWith('https://') ? externalId : null);
    return {
      assetType: 'SVG',
      url: svgUrl,
      embedUrl: null,
      thumbnailUrl: svgUrl,
    };
  }

  if (kind === 'VIDEO') {
    return {
      assetType: 'VIDEO_FILE',
      url: libraryUrl,
      embedUrl: libraryUrl,
      thumbnailUrl: null,
    };
  }

  const imageUrl = libraryUrl || (externalId?.startsWith('https://') ? externalId : null);
  const thumbnailUrl = libraryUrl ? `${libraryUrl}?size=thumb&v=2` : imageUrl;
  return {
    assetType: 'IMAGE',
    url: imageUrl,
    embedUrl: null,
    thumbnailUrl,
  };
}

function dto(row: Row & { usageCount: number }): MediaAssetDto {
  const { storageKey, externalId, ...rest } = row;
  void storageKey;
  void externalId;
  const presentation = resolveMediaPresentation(row);
  return { ...rest, folder: row.folder || 'general', ...presentation };
}

function buildKindFilterSql(kind: MediaFilterKind): { clause: string; bindings: string[] } {
  switch (kind) {
    case 'ALL':
      return { clause: '1=1', bindings: [] };
    case 'IMAGE':
      return { clause: "a.kind='IMAGE' AND coalesce(a.mimeType,'') != 'application/pdf'", bindings: [] };
    case 'SVG':
      return { clause: "a.mimeType='image/svg+xml'", bindings: [] };
    case 'VIDEO':
      return { clause: "a.kind='VIDEO'", bindings: [] };
    case 'YOUTUBE':
      return { clause: "a.provider='YOUTUBE'", bindings: [] };
    case 'TIKTOK':
      return { clause: "a.mimeType='video/tiktok'", bindings: [] };
    case 'GDRIVE':
      return { clause: "a.externalId LIKE 'gdrive:%'", bindings: [] };
    case 'PDF':
      return { clause: "a.mimeType='application/pdf'", bindings: [] };
  }
}

export async function getAsset(db: D1Database, id: string) {
  await ensureMediaFolderSchema(db);
  const row = await db.prepare('SELECT * FROM MediaAsset WHERE id=?').bind(id).first<Row>();
  if (!row) throw new MediaError('Không tìm thấy tệp.', 404);
  return row;
}

export interface ResolvedAssetUrl {
  id: string;
  kind: 'IMAGE' | 'VIDEO';
  url: string | null;
  thumbnailUrl: string | null;
}

/**
 * Lightweight batched media URL resolver for public storefront reads.
 * Avoids N+1 queries and skips `MediaUsage` counting + schema checks.
 */
export async function resolveAssetsByIds(db: D1Database, ids: string[]): Promise<Map<string, ResolvedAssetUrl>> {
  const uniqueIds = [...new Set(ids.filter((id): id is string => typeof id === 'string' && id.length > 0))];
  const map = new Map<string, ResolvedAssetUrl>();
  if (uniqueIds.length === 0) return map;

  const CHUNK_SIZE = 80;
  for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
    const placeholders = chunk.map(() => '?').join(',');
    const rows = await db
      .prepare(`SELECT id, storageKey, externalId, mimeType, provider, kind FROM MediaAsset WHERE id IN (${placeholders})`)
      .bind(...chunk)
      .all<{
        id: string;
        storageKey: string | null;
        externalId: string | null;
        mimeType: string | null;
        provider: string;
        kind: 'IMAGE' | 'VIDEO';
      }>();
    for (const row of rows.results || []) {
      const pres = resolveMediaPresentation(row);
      map.set(row.id, {
        id: row.id,
        kind: row.kind,
        url: pres.url,
        thumbnailUrl: pres.thumbnailUrl,
      });
    }
  }
  return map;
}
export async function listMedia(db: D1Database, input: unknown) {
  await ensureMediaFolderSchema(db);
  const query = mediaQuerySchema.parse(input);
  const kindFilter = buildKindFilterSql(query.kind);
  const hasFolderFilter = Boolean(query.folder && query.folder !== 'ALL');
  const trimmedQ = query.q.trim();
  const hasSearch = trimmedQ.length > 0;
  const folderClause = hasFolderFilter ? " AND a.folder = ?" : '';
  // Omit instr(lower(...)) when search is empty so SQLite uses MediaAsset_folder_idx / MediaAsset_state_createdAt_idx
  const searchClause = hasSearch
    ? ' AND (instr(lower(a.name),lower(?))>0 OR instr(lower(a.alt),lower(?))>0 OR instr(lower(a.caption),lower(?))>0)'
    : '';
  const where = `a.state=? AND (${kindFilter.clause})${folderClause}${searchClause}`;
  const args = [
    query.state,
    ...kindFilter.bindings,
    ...(hasFolderFilter ? [query.folder] : []),
    ...(hasSearch ? [trimmedQ, trimmedQ, trimmedQ] : []),
  ];

  const [count, folderSummary, firstPageRows] = await Promise.all([
    db.prepare(`SELECT count(*) AS total FROM MediaAsset a WHERE ${where}`).bind(...args).first<{ total: number }>(),
    listMediaFolders(db, query.state),
    query.page === 1
      ? db
          .prepare(`SELECT a.* FROM MediaAsset a WHERE ${where} ORDER BY a.createdAt DESC, a.id DESC LIMIT ? OFFSET 0`)
          .bind(...args, PAGE_SIZE)
          .all<Row>()
      : Promise.resolve(null),
  ]);

  const total = count?.total || 0;
  const page = Math.min(query.page, Math.max(1, Math.ceil(total / PAGE_SIZE)));
  const rawRows =
    firstPageRows && page === 1
      ? firstPageRows.results
      : (
          await db
            .prepare(`SELECT a.* FROM MediaAsset a WHERE ${where} ORDER BY a.createdAt DESC, a.id DESC LIMIT ? OFFSET ?`)
            .bind(...args, PAGE_SIZE, (page - 1) * PAGE_SIZE)
            .all<Row>()
        ).results;

  // Resolve usage counts in 1 grouped IN(...) query for only the <=24 visible rows
  const usageByAssetId = new Map<string, number>();
  if (rawRows.length > 0) {
    const ids = rawRows.map((r) => r.id);
    const usageRows = await db
      .prepare(`SELECT assetId, COUNT(*) AS cnt FROM MediaUsage WHERE assetId IN (${ids.map(() => '?').join(',')}) GROUP BY assetId`)
      .bind(...ids)
      .all<{ assetId: string; cnt: number }>();
    for (const u of usageRows.results || []) {
      usageByAssetId.set(u.assetId, Number(u.cnt) || 0);
    }
  }

  return {
    items: rawRows.map((row) => dto({ ...row, usageCount: usageByAssetId.get(row.id) ?? 0 })),
    total,
    page,
    pageSize: PAGE_SIZE,
    folders: folderSummary.folders,
    totalAllFolders: folderSummary.totalAllFolders,
  };
}
export async function mediaDetail(db: D1Database, id: string) {
  const row = await getAsset(db, id);
  const usages = await db.prepare('SELECT ownerType,ownerId,slot FROM MediaUsage WHERE assetId=? ORDER BY ownerType,ownerId LIMIT 100').bind(id).all<MediaUsageDto>();
  const count = await db.prepare('SELECT count(*) AS n FROM MediaUsage WHERE assetId=?').bind(id).first<{ n: number }>();
  return { asset: dto({ ...row, usageCount: count?.n || 0 }), usages: usages.results };
}
export async function editMedia(db: D1Database, id: string, input: unknown) {
  await ensureMediaFolderSchema(db);
  const data = mediaEditSchema.parse(input);
  const existing = await getAsset(db, id);
  const nextFolder = data.folder ? slugifyMediaFolder(data.folder) : existing.folder || 'general';
  // Atomic compare-and-swap; DB trigger also protects simultaneous usage creation.
  try {
    const [result] = await db.batch([db.prepare(`UPDATE MediaAsset SET name=?,alt=?,caption=?,folder=?,state=?,revision=revision+1,updatedAt=?
      WHERE id=? AND revision=?`).bind(data.name, data.alt, data.caption, nextFolder, data.state, new Date().toISOString(), id, data.revision), ...adminAuditStatements(db, 'media.update', id, 'Media metadata updated', null, 'order', { changed: true, before: data.revision, after: data.revision + 1 })]);
    if (!result.meta.changes) throw new MediaError('Tệp đã được sửa ở nơi khác. Tải lại trước khi lưu.', 409);
  } catch (error) {
    if (error instanceof Error && error.message.includes('MEDIA_IN_USE')) throw new MediaError('Tệp đang được sử dụng, không thể ẩn khỏi thư viện.', 409);
    throw error;
  }
  return mediaDetail(db, id);
}

function sanitizeSvgBuffer(buffer: Buffer): { sanitized: Buffer<ArrayBuffer>; width: number | null; height: number | null } {
  const raw = buffer.toString('utf8');
  if (!/<svg[\s>]/i.test(raw) || !/<\/svg\s*>/i.test(raw)) {
    throw new MediaError('Tệp SVG không hợp lệ.', 415);
  }
  const cleaned = raw
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<!ENTITY[\s\S]*?>/gi, '')
    .replace(/<script[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<script[^>]*\/?>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe\s*>/gi, '')
    .replace(/<object[\s\S]*?<\/object\s*>/gi, '')
    .replace(/<embed[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:xlink:)?href\s*=\s*(?:"\s*(?:javascript|data:text\/html)[^"]*"|'\s*(?:javascript|data:text\/html)[^']*')/gi, '');

  const svgTag = /<svg\b[^>]*>/i.exec(cleaned)?.[0] || '';
  const wMatch = /\bwidth\s*=\s*["'](\d+(?:\.\d+)?)(?:px)?["']/i.exec(svgTag);
  const hMatch = /\bheight\s*=\s*["'](\d+(?:\.\d+)?)(?:px)?["']/i.exec(svgTag);
  const vbMatch = /\bviewBox\s*=\s*["']\s*-?\d+(?:\.\d+)?[\s,]+\s*-?\d+(?:\.\d+)?[\s,]+(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)\s*["']/i.exec(svgTag);
  const width = wMatch ? Math.round(Number(wMatch[1])) : vbMatch ? Math.round(Number(vbMatch[1])) : null;
  const height = hMatch ? Math.round(Number(hMatch[1])) : vbMatch ? Math.round(Number(vbMatch[2])) : null;
  return {
    sanitized: Buffer.from(cleaned, 'utf8'),
    width: width && width > 0 ? width : null,
    height: height && height > 0 ? height : null,
  };
}

function detectVideoSignature(buffer: Buffer, mimeType: string): { mime: string; ext: string } | null {
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    if (mimeType === 'video/quicktime') return { mime: 'video/quicktime', ext: 'mov' };
    if (mimeType === 'video/mp4') return { mime: 'video/mp4', ext: 'mp4' };
  }
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3 &&
    mimeType === 'video/webm'
  ) {
    return { mime: 'video/webm', ext: 'webm' };
  }
  return null;
}

export async function uploadLibraryImage(
  env: MediaEnvironment,
  file: File,
  options?: { folder?: string; clientThumb?: File | null; originalName?: string },
) {
  await ensureMediaFolderSchema(env.DB);
  if (!file.size) throw new MediaError('Tệp tải lên không được rỗng.', 413);
  const buffer = Buffer.from(await file.arrayBuffer());
  const id = crypto.randomUUID();
  const isVideoOrPdf =
    file.type === 'application/pdf' || ['video/mp4', 'video/webm', 'video/quicktime'].includes(file.type);
  const rawFolder = options?.folder?.trim() || (isVideoOrPdf ? 'videos-docs' : 'products');
  const folder = slugifyMediaFolder(rawFolder);

  let kind: 'IMAGE' | 'VIDEO' = 'IMAGE';
  let key = '';
  let mime = '';
  let uploadBuffer = buffer;
  let thumbKey: string | null = null;
  let thumbBuffer: Buffer | null = null;
  let thumbMime = 'image/webp';
  let thumbnailStatus: 'READY' | 'PENDING' | 'NOT_APPLICABLE' = 'NOT_APPLICABLE';
  let thumbnailError: string | null = null;
  let width: number | null = null;
  let height: number | null = null;

  if (file.type === 'image/svg+xml') {
    if (file.size > 2 * 1024 * 1024) throw new MediaError('Ảnh SVG tối đa 2 MB.', 413);
    const svg = sanitizeSvgBuffer(buffer);
    uploadBuffer = svg.sanitized;
    width = svg.width;
    height = svg.height;
    mime = 'image/svg+xml';
    key = `library/${folder}/${id}.svg`;
  } else if (file.type === 'application/pdf') {
    if (file.size > 20 * 1024 * 1024) throw new MediaError('Tệp PDF tối đa 20 MB.', 413);
    const isPdf =
      buffer.length >= 5 &&
      buffer[0] === 0x25 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x44 &&
      buffer[3] === 0x46 &&
      buffer[4] === 0x2d;
    if (!isPdf) throw new MediaError('Chỉ nhận tệp PDF hợp lệ.', 415);
    mime = 'application/pdf';
    key = `library/${folder}/${id}.pdf`;
  } else if (['video/mp4', 'video/webm', 'video/quicktime'].includes(file.type)) {
    if (file.size > 50 * 1024 * 1024) throw new MediaError('Video tải lên tối đa 50 MB.', 413);
    const detectedVideo = detectVideoSignature(buffer, file.type);
    if (!detectedVideo) throw new MediaError('Chỉ nhận video MP4, WebM, MOV có nội dung hợp lệ.', 415);
    kind = 'VIDEO';
    mime = detectedVideo.mime;
    key = `library/${folder}/${id}.${detectedVideo.ext}`;
  } else {
    if (file.size > 15 * 1024 * 1024) throw new MediaError('Ảnh sau nén phải có dung lượng tối đa 15 MB.', 413);
    const detected = detectImageSignature(buffer);
    if (!detected || (file.type && file.type !== detected.mime)) {
      throw new MediaError('Chỉ nhận JPEG, PNG, WebP, SVG, Video (MP4/WebM/MOV) hoặc PDF hợp lệ.', 415);
    }
    const dim = extractImageDimensions(buffer, detected.ext);
    if (dim && (dim.width < 1 || dim.height < 1 || dim.width * dim.height > 40_000_000)) {
      throw new MediaError('Ảnh vượt quá 40 megapixel hoặc không hợp lệ.');
    }
    width = dim?.width ?? null;
    height = dim?.height ?? null;
    mime = detected.mime;
    key = `library/${folder}/${id}.${detected.ext}`;
    thumbnailStatus = 'PENDING';

    // Standardize uploaded product / post images into 2 versions:
    // + detail: max width 1600px, quality 90% (for PDP, zoom)
    // + thumbnail: width 480px, quality 75% (for product grid, listings)
    if (env.IMAGES && typeof env.IMAGES.input === 'function') {
      try {
        const detailResult = await env.IMAGES.input(new Blob([new Uint8Array(buffer)]).stream() as Parameters<ImagesBinding['input']>[0])
          .transform({ width: 1600, fit: 'scale-down' })
          .output({ format: 'image/webp', quality: 90 });
        const detailResp = detailResult.response();
        const detailBuf = Buffer.from(await detailResp.arrayBuffer());
        if (detailResp.ok && detectImageSignature(detailBuf)?.mime === 'image/webp') {
          uploadBuffer = detailBuf;
          mime = 'image/webp';
          key = `library/${folder}/${id}.webp`;
          const newDim = extractImageDimensions(detailBuf, 'webp');
          if (newDim) {
            width = newDim.width;
            height = newDim.height;
          } else if (dim) {
            if (dim.width > 1600) {
              width = 1600;
              height = Math.round(dim.height * (1600 / dim.width));
            }
          }
        }
      } catch (err) {
        console.warn('Worker IMAGES detail transformation fallback to original buffer:', err);
      }

      try {
        const thumbResult = await env.IMAGES.input(new Blob([new Uint8Array(buffer)]).stream() as Parameters<ImagesBinding['input']>[0])
          .transform({ width: 480, fit: 'scale-down' })
          .output({ format: 'image/webp', quality: 75 });
        const thumbResp = thumbResult.response();
        const thumbBuf = Buffer.from(await thumbResp.arrayBuffer());
        if (thumbResp.ok && detectImageSignature(thumbBuf)?.mime === 'image/webp') {
          thumbBuffer = thumbBuf;
          thumbMime = 'image/webp';
          thumbKey = `library/${id}_thumb-v2.webp`;
        }
      } catch (err) {
        console.warn('Worker IMAGES thumbnail transformation failed:', err);
      }
    }

    // Fallback to client-generated 480px WebP thumbnail when Worker IMAGES is unavailable (e.g. local dev)
    if (!thumbBuffer && options?.clientThumb && options.clientThumb.size > 0 && options.clientThumb.size <= 1024 * 1024) {
      const clientThumbBuf = Buffer.from(await options.clientThumb.arrayBuffer());
      if (detectImageSignature(clientThumbBuf)?.mime === 'image/webp') {
        thumbBuffer = clientThumbBuf;
        thumbMime = 'image/webp';
        thumbKey = `library/${id}_thumb-v2.webp`;
      }
    }

    if (!thumbBuffer) {
      thumbnailError = 'Ảnh thu nhỏ sẽ được tạo khi có dịch vụ tối ưu ảnh.';
    }
  }

  const result = await env.PRODUCT_MEDIA.put(key, uploadBuffer, { httpMetadata: { contentType: mime } });
  if (!result) throw new MediaError('Không thể tải tệp lên bộ lưu trữ.', 503);

  if (thumbKey && thumbBuffer) {
    const saved = await env.PRODUCT_MEDIA.put(thumbKey, thumbBuffer, { httpMetadata: { contentType: thumbMime } }).catch((err) => {
      console.warn('Thumbnail upload non-fatal failure:', err instanceof Error ? err.message : err);
      return null;
    });
    if (saved) thumbnailStatus = 'READY';
    else thumbnailError = 'Không thể lưu ảnh thu nhỏ vào bộ lưu trữ.';
  }

  const displayName = (options?.originalName || file.name || 'Tệp mới').slice(0, 180);

  try {
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO MediaAsset(id,kind,provider,storageKey,folder,name,mimeType,size,width,height)
      VALUES(?,?,'R2',?,?,?,?,?,?,?)`).bind(
        id,
        kind,
        key,
        folder,
        displayName,
        mime,
        uploadBuffer.length,
        width,
        height,
      ),
      ...adminAuditStatements(env.DB, 'media.upload', id, `Media uploaded to folder ${folder}`),
    ]);
  } catch (error) {
    await Promise.allSettled([
      env.PRODUCT_MEDIA.delete(key),
      thumbKey ? env.PRODUCT_MEDIA.delete(thumbKey) : Promise.resolve(),
    ]).catch(() => console.error('Media cleanup pending', id));
    throw error;
  }
  return { ...(await mediaDetail(env.DB, id)), optimization: { status: thumbnailStatus, error: thumbnailStatus === 'READY' ? null : thumbnailError } };
}

function isSafeHttpsUrl(input: string): boolean {
  try {
    const u = new URL(input);
    return u.protocol === 'https:' && !u.username && !u.password && !u.port;
  } catch {
    return false;
  }
}

export async function addVideo(db: D1Database, input: unknown) {
  await ensureMediaFolderSchema(db);
  const data = videoSchema.parse(input);
  const mediaKind = data.mediaKind || 'AUTO';
  const folder = slugifyMediaFolder(data.folder || 'videos-docs');

  let kind: 'IMAGE' | 'VIDEO' = 'VIDEO';
  let provider: 'YOUTUBE' | 'LEGACY' = 'YOUTUBE';
  let externalId: string | null = null;
  let mimeType: string | null = null;

  const yt = (mediaKind === 'AUTO' || mediaKind === 'YOUTUBE') ? youtubeId(data.url) : null;
  const tt = (mediaKind === 'AUTO' || mediaKind === 'TIKTOK') ? tiktokVideoId(data.url) : null;
  const gd = (mediaKind === 'AUTO' || mediaKind.startsWith('GDRIVE')) ? googleDriveFileId(data.url) : null;

  if (yt) {
    kind = 'VIDEO';
    provider = 'YOUTUBE';
    externalId = yt;
    mimeType = 'video/youtube';
  } else if (tt) {
    kind = 'VIDEO';
    provider = 'LEGACY';
    externalId = `tiktok:${tt}`;
    mimeType = 'video/tiktok';
  } else if (gd) {
    provider = 'LEGACY';
    externalId = `gdrive:${gd}`;
    if (mediaKind === 'GDRIVE_VIDEO') {
      kind = 'VIDEO';
      mimeType = 'video/gdrive';
    } else if (mediaKind === 'GDRIVE_PDF') {
      kind = 'IMAGE';
      mimeType = 'application/pdf';
    } else {
      kind = 'IMAGE';
      mimeType = 'image/gdrive';
    }
  } else if (
    isSafeHttpsUrl(data.url) &&
    (mediaKind === 'PDF_URL' || (mediaKind === 'AUTO' && /\.pdf(?:$|\?)/i.test(data.url)))
  ) {
    kind = 'IMAGE';
    provider = 'LEGACY';
    externalId = data.url;
    mimeType = 'application/pdf';
  } else if (
    isSafeHttpsUrl(data.url) &&
    (mediaKind === 'SVG_URL' || (mediaKind === 'AUTO' && /\.svg(?:$|\?)/i.test(data.url)))
  ) {
    kind = 'IMAGE';
    provider = 'LEGACY';
    externalId = data.url;
    mimeType = 'image/svg+xml';
  } else {
    throw new MediaError('Nhập liên kết HTTPS hợp lệ (YouTube, TikTok, Google Drive, PDF hoặc SVG).');
  }

  const id = crypto.randomUUID();
  await db.batch([
    db.prepare(
      'INSERT OR IGNORE INTO MediaAsset(id,kind,provider,externalId,folder,name,mimeType) VALUES(?,?,?,?,?,?,?)',
    ).bind(id, kind, provider, externalId, folder, data.name, mimeType),
    ...adminAuditStatements(db, 'media.create', id, 'External media added', null, 'order', { changed: true }),
  ]);
  const row = await db
    .prepare('SELECT id FROM MediaAsset WHERE provider=? AND externalId=?')
    .bind(provider, externalId)
    .first<{ id: string }>();
  return mediaDetail(db, row!.id);
}

export async function imageOptimization(
  env: MediaEnvironment,
  id: string,
  retry = false,
  preset: 'thumb' | 'icon' = 'thumb',
) {
  const row = await getAsset(env.DB, id);
  const applicable = row.provider === 'R2' && row.storageKey?.startsWith('library/') &&
    row.kind === 'IMAGE' && RASTER_MIME.includes(row.mimeType || '');
  if (!applicable) return { status: 'NOT_APPLICABLE', bytes: null };
  const key = preset === 'icon' ? `library/${id}_icon-v2.webp` : `library/${id}_thumb-v2.webp`;
  const targetWidth = preset === 'icon' ? 128 : 480;
  const targetQuality = preset === 'icon' ? 78 : 75;
  let head = await env.PRODUCT_MEDIA.head(key);
  if (!head && retry) {
    if (!env.IMAGES) throw new MediaError('Dịch vụ tối ưu ảnh chưa sẵn sàng. Thử lại sau.', 503);
    const original = await env.PRODUCT_MEDIA.get(row.storageKey!);
    if (!original) throw new MediaError('Không tìm thấy ảnh gốc.', 404);
    const output = await env.IMAGES.input(original.body)
      .transform({ width: targetWidth, fit: 'scale-down' }).output({ format: 'image/webp', quality: targetQuality });
    const response = output.response();
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!response.ok || detectImageSignature(bytes)?.mime !== 'image/webp') throw new MediaError('Không thể tạo ảnh thu nhỏ.', 503);
    const saved = await env.PRODUCT_MEDIA.put(key, bytes, { httpMetadata: { contentType: 'image/webp' } });
    if (!saved) throw new MediaError('Không thể lưu ảnh thu nhỏ.', 503);
    head = saved;
  }
  return { status: head ? 'READY' : 'PENDING', bytes: head?.size ?? null };
}

const RASTER_MIME = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Backfills v2 thumbnails for legacy library images, in-use assets first.
 * Processes a bounded batch per call; callers loop with `nextCursor` until it is null.
 * Originals are never modified; new thumbnails use the versioned `?size=thumb&v=2` URL.
 */
export async function backfillThumbnails(env: MediaEnvironment, input: { cursor?: string | null; limit?: number } = {}) {
  const limit = Math.min(Math.max(Math.trunc(input.limit ?? 10), 1), 25);
  // Cursor encodes "<inUse 1|0>:<id>" to keep a stable in-use-first ordering across calls.
  const [usedPart, idPart] = (input.cursor || '').split(':');
  const cursorUsed = usedPart === '0' ? 0 : 1;
  const cursorId = input.cursor ? idPart || '' : '';
  const placeholders = RASTER_MIME.map(() => '?').join(',');
  const { results } = await env.DB.prepare(`SELECT id,inUse FROM (
      SELECT a.id, CASE WHEN EXISTS(SELECT 1 FROM MediaUsage u WHERE u.assetId=a.id) THEN 1 ELSE 0 END AS inUse
      FROM MediaAsset a
      WHERE a.provider='R2' AND a.kind='IMAGE' AND a.storageKey LIKE 'library/%' AND a.mimeType IN (${placeholders})
    ) WHERE (inUse < ? OR (inUse = ? AND id > ?))
    ORDER BY inUse DESC, id LIMIT ?`)
    .bind(...RASTER_MIME, cursorUsed, cursorUsed, cursorId, limit)
    .all<{ id: string; inUse: number }>();
  let created = 0, ready = 0;
  const failed: Array<{ id: string; error: string }> = [];
  for (const row of results) {
    try {
      const before = await env.PRODUCT_MEDIA.head(`library/${row.id}_thumb-v2.webp`);
      if (before) { ready++; continue; }
      const outcome = await imageOptimization(env, row.id, true);
      if (outcome.status === 'READY') created++;
    } catch (error) {
      failed.push({ id: row.id, error: error instanceof MediaError ? error.message : 'Không thể tạo ảnh thu nhỏ.' });
    }
  }
  const last = results.at(-1);
  return {
    processed: results.length, created, alreadyReady: ready, failed,
    nextCursor: results.length === limit && last ? `${last.inUse}:${last.id}` : null,
  };
}

export async function serveLibraryImage(env: MediaEnvironment, id: string, request: Request) {
  const row = await getAsset(env.DB, id);
  // Archiving is library organization, not revocation; existing public links remain valid.
  if (row.provider !== 'R2' || !row.storageKey?.startsWith('library/')) throw new MediaError('Không tìm thấy tệp.', 404);

  const url = new URL(request.url);
  const sizeParam = url.searchParams.get('size');
  const isIcon = sizeParam === 'icon';
  const isThumb = isIcon || sizeParam === 'thumb' || url.searchParams.get('variant') === 'thumb' || url.searchParams.get('w') === 'thumb';

  let object = null;
  let pendingOptimization = false;
  let contentType = row.mimeType || 'application/octet-stream';

  if (isThumb && row.kind === 'IMAGE' && RASTER_MIME.includes(row.mimeType || '')) {
    const versioned = url.searchParams.get('v') === '2' || isIcon;
    const preset: 'thumb' | 'icon' = isIcon ? 'icon' : 'thumb';
    const thumbKey = isIcon
      ? `library/${id}_icon-v2.webp`
      : versioned
        ? `library/${id}_thumb-v2.webp`
        : row.storageKey.replace(/(\.[a-zA-Z0-9]+)$/, '_thumb$1');
    object = await env.PRODUCT_MEDIA.get(thumbKey);
    if (!object && versioned) {
      try {
        await imageOptimization(env, id, true, preset);
        object = await env.PRODUCT_MEDIA.get(thumbKey);
      } catch { /* Keep the original usable; never cache this fallback as immutable. */ }
      pendingOptimization = !object;
    }
    if (!object && isIcon) {
      object = await env.PRODUCT_MEDIA.get(`library/${id}_thumb-v2.webp`);
    }
    if (object) {
      contentType = object.httpMetadata?.contentType || 'image/webp';
    }
  }

  if (!object) {
    object = await env.PRODUCT_MEDIA.get(row.storageKey);
  }

  if (!object) throw new MediaError('Không tìm thấy tệp trong bộ lưu trữ.', 404);
  const headers: Record<string, string> = {
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': pendingOptimization ? 'no-store' : 'public, max-age=31536000, immutable',
    ETag: object.httpEtag,
  };
  if (row.mimeType === 'image/svg+xml') {
    headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox";
  }
  if (request.headers.get('if-none-match') === object.httpEtag) return new Response(null, { status: 304, headers });
  return new Response(object.body as unknown as ReadableStream, { headers });
}

export async function attachProductImage(env: MediaEnvironment, assetId: string, productId: string) {
  const asset = await getAsset(env.DB, assetId);
  if (asset.state !== 'READY' || asset.kind !== 'IMAGE' || asset.mimeType === 'application/pdf' || !asset.storageKey || !dto({ ...asset, usageCount: 0 }).url) throw new MediaError('Ảnh chưa sẵn sàng để sử dụng.');
  if (!await env.PRODUCT_MEDIA.head(asset.storageKey)) throw new MediaError('File ảnh chưa tồn tại trong R2.', 404);
  if (!await env.DB.prepare('SELECT id FROM Product WHERE id=?').bind(productId).first()) throw new MediaError('Không tìm thấy sản phẩm.', 404);
  const imageId = `library-${productId}-${assetId}`;
  // Trigger enforces usage tracking and unarchives under concurrent attachment.
  await env.DB.batch([env.DB.prepare(`INSERT OR IGNORE INTO ProductImage(id,productId,r2Key,url,mimeType,size,width,height,alt,sortOrder,isPrimary)
    SELECT ?,?,?,?,?,?,?,?,?,coalesce((SELECT max(sortOrder)+1 FROM ProductImage WHERE productId=?),0),
      CASE WHEN EXISTS(SELECT 1 FROM ProductImage WHERE productId=?) THEN 0 ELSE 1 END
    FROM MediaAsset WHERE id=? AND state='READY'`).bind(imageId, productId, asset.storageKey, dto({ ...asset, usageCount: 0 }).url,
      asset.mimeType, asset.size, asset.width, asset.height, asset.alt, productId, productId, assetId), ...adminAuditStatements(env.DB, 'media.attach', assetId, 'Image attached', null, 'order', { changed: true })]);
  if (!await env.DB.prepare('SELECT id FROM ProductImage WHERE id=?').bind(imageId).first()) throw new MediaError('Ảnh vừa bị ẩn. Tải lại thư viện.', 409);
  return mediaDetail(env.DB, assetId);
}
