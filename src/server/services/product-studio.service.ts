import { cmsMutationBatch } from '../cms-schedule-context';
import { adminActor, adminAuditStatements } from '../admin-context';
import type { D1Database } from '@cloudflare/workers-types';
import { blankProduct, defaultWarrantyMonthsForCondition, formatShortWarrantyBadge, productDocumentSchema, studioWriteSchema, type ProductDocument } from '../../contracts/cms/product-studio';
import { sanitizeHtml } from '../../lib/sanitize-html';
import { MediaError, mediaDetail, getAsset, resolveMediaPresentation, resolveAssetsByIds, type MediaEnvironment } from './media-library.service';

function studioError(status: number, message: string, code?: string): MediaError {
  const err = new MediaError(message, status) as MediaError & { code?: string };
  if (code) err.code = code;
  return err;
}

export type ProductKind = 'LAPTOP' | 'ACCESSORY' | 'MOUSE' | 'TECH' | 'OTHER';

export interface CatalogListOptions {
  q?: string;
  ids?: string[];
  kind?: string;
  categoryId?: string;
  brand?: string;
  publicationStatus?: 'ALL' | 'PUBLISHED' | 'DRAFT' | 'UNPUBLISHED' | 'ARCHIVED';
  availability?: 'ALL' | 'AVAILABLE' | 'PREORDER' | 'CONTACT' | 'UNAVAILABLE';
  minPrice?: number | null;
  maxPrice?: number | null;
  page?: number;
  limit?: number;
  sort?: 'updatedAt' | 'name' | 'price' | 'status';
  order?: 'asc' | 'desc';
}

export interface CatalogItem {
  id: string;
  name: string;
  publicName: string;
  slug: string;
  price: number;
  publicPrice: number;
  originalPrice: number | null;
  productStatus: string;
  revision: number;
  isPublished: boolean;
  isDraftOnly: boolean;
  hasUnpublishedDraft: boolean;
  availability: string;
  publicAvailability: string | null;
  publicTemplate?: ProductDocument['template'];
  kind: ProductKind;
  category: { id: string; name: string; slug?: string } | null;
  brand: string;
  brandId?: string | null;
  condition?: string;
  isNewArrival?: boolean;
  isBestSeller?: boolean;
  isFeatured?: boolean;
  image: string;
  stock?: number;
  availableSerialsCount?: number;
  updatedAt: string;
  hasStudio: boolean;
}

export interface CatalogListResult {
  items: CatalogItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  categories: { id: string; name: string; slug: string }[];
  brands: { id: string; name: string }[];
}

type Studio = { productId: string; revision: number; draft: string; published: string | null };

function publicationSummary(document: ProductDocument | null) {
  if (!document) return null;
  const { name, slug, template, price, availability } = document;
  return { name, slug, template, price, availability };
}

export function parseRamGb(raw?: string | null): number | null {
  if (!raw) return null;
  const s = String(raw).trim();
  const m = s.match(/(?:^|\D)(\d+)\s*(?:GB|G)(?:\b|$)/i) || s.match(/^(\d+)$/);
  if (!m) return null;
  const val = parseInt(m[1], 10);
  return Number.isFinite(val) && val > 0 ? val : null;
}

export function parseStorageGb(raw?: string | null): number | null {
  if (!raw) return null;
  const s = String(raw).trim();
  const tbMatch = s.match(/(?:^|\D)(\d+(?:\.\d+)?)\s*(?:TB|T)(?:\b|$)/i);
  if (tbMatch) {
    const tb = parseFloat(tbMatch[1]);
    if (Number.isFinite(tb) && tb > 0) return Math.round(tb * 1024);
  }
  const gbMatch = s.match(/(?:^|\D)(\d+)\s*(?:GB|G)(?:\b|$)/i) || s.match(/^(\d+)$/);
  if (!gbMatch) return null;
  const gb = parseInt(gbMatch[1], 10);
  if (!Number.isFinite(gb) || gb <= 0) return null;
  if (gb === 1000) return 1024;
  if (gb === 2000) return 2048;
  if (gb === 4000) return 4096;
  return gb;
}

export function deriveCpuSeries(raw?: string | null): string | null {
  if (!raw || !String(raw).trim()) return null;
  const s = String(raw).trim();
  const ultra = s.match(/\b(?:Core\s+)?Ultra\s+([3579])\b/i);
  if (ultra) return `Core Ultra ${ultra[1]}`;
  const coreI = s.match(/\b(?:Core\s+)?i([3579])(?:\b|[-–—\s]\d)/i);
  if (coreI) return `Core i${coreI[1]}`;
  const coreSeries = s.match(/\bCore\s+([357])\s+\d{3}/i);
  if (coreSeries) return `Core ${coreSeries[1]}`;
  const ryzen = s.match(/\bRyzen\s+(?:AI\s+)?([3579])\b/i) || s.match(/\bR([3579])[-–—\s]\d{3,4}/i);
  if (ryzen) return `Ryzen ${ryzen[1]}`;
  const appleM = s.match(/\b(?:Apple\s+)?(M[1-9])(?:\s+(?:Pro|Max|Ultra))?\b/i);
  if (appleM) return `Apple ${appleM[1].toUpperCase()}`;
  if (/\bSnapdragon\s+X\b/i.test(s)) return 'Snapdragon X';
  const celPent = s.match(/\b(Celeron|Pentium)\b/i);
  if (celPent) return `Intel ${celPent[1][0].toUpperCase()}${celPent[1].slice(1).toLowerCase()}`;
  if (/\bIntel\s+N\d{2,3}\b/i.test(s)) return 'Intel N-Series';
  return null;
}

export function deriveGpuSeries(raw?: string | null): string | null {
  if (!raw || !String(raw).trim()) return null;
  const s = String(raw).trim();
  if (/\bRTX\s*A\d{3,4}\b/i.test(s) || /\bRTX\s*\d{3,4}\s*Ada\b/i.test(s) || /\bQuadro\b/i.test(s)) {
    return 'RTX Workstation';
  }
  const rtxGtx = s.match(/\b(RTX|GTX)\s*(\d{4})\s*(Ti|SUPER)?\b/i);
  if (rtxGtx) {
    const prefix = rtxGtx[1].toUpperCase();
    const num = rtxGtx[2];
    const suffix = rtxGtx[3] ? (/^ti$/i.test(rtxGtx[3]) ? 'Ti' : ` ${rtxGtx[3].toUpperCase()}`) : '';
    return `${prefix} ${num}${suffix}`;
  }
  const rx = s.match(/\bRX\s*(\d{4}[A-Z]*)\b/i);
  if (rx) return `RX ${rx[1].toUpperCase()}`;
  if (/\bApple\b.*GPU|\b\d+-Core\s+GPU\b|\bApple\s+Silicon\b/i.test(s)) {
    return 'Apple Silicon';
  }
  if (/\b(?:Iris\s+Xe|Intel\s+UHD|UHD\s+Graphics|Intel\s+Arc|Intel\s+Graphics|Radeon\s+\d{3}M|Radeon\s+Graphics|AMD\s+Radeon|Onboard|Integrated|Tích\s+hợp)\b/i.test(s)) {
    return 'Onboard';
  }
  return null;
}

export function parseSpecMetrics(specs: Record<string, string | null | undefined>) {
  const cpuStr = specs.CPU || specs.cpu || '';
  const gpuStr = specs['Card màn hình'] || specs.GPU || specs.gpu || specs.VGA || '';
  const ramStr = specs.RAM || specs.Ram || specs.ram || '';
  const storageStr = specs['Ổ cứng'] || specs.SSD || specs.storage || '';
  const displayStr = specs['Độ phân giải'] || specs['Màn hình'] || specs.display || '';

  const cpuSeries = deriveCpuSeries(cpuStr);
  const gpuSeries = deriveGpuSeries(gpuStr);
  const ramGb = parseRamGb(ramStr);
  const storageGb = parseStorageGb(storageStr);

  let screenSize: number | null = null;
  let refreshRate: number | null = null;
  const sizeMatch = String(displayStr).match(/(\d+(?:\.\d+)?)\s*(?:inch|"|'')/i);
  if (sizeMatch) screenSize = parseFloat(sizeMatch[1]);
  const hzMatch = String(displayStr).match(/(\d+)\s*Hz/i);
  if (hzMatch) refreshRate = parseInt(hzMatch[1], 10);

  return { cpuSeries, gpuSeries, ramGb, storageGb, screenSize, refreshRate };
}

/**
 * Server-paginated, multi-filter catalog query.
 * Replaces hardcoded LIMIT 100 with scalable, index-friendly pagination and stable tie-breaker.
 */
export async function catalogList(db: D1Database, opts: CatalogListOptions = {}): Promise<CatalogListResult> {
  let page = Number.isSafeInteger(opts.page) ? Math.max(1, opts.page!) : 1;
  const limit = Number.isSafeInteger(opts.limit) ? Math.min(100, Math.max(1, opts.limit!)) : 20;
  const q = String(opts.q || '').trim().slice(0, 200);
  const kind = String(opts.kind || 'ALL').toUpperCase();
  const categoryId = String(opts.categoryId || '').trim();
  const brand = String(opts.brand || '').trim();
  const publicationStatus = String(opts.publicationStatus || 'ALL').toUpperCase();
  const availability = String(opts.availability || 'ALL').toUpperCase();
  const minPrice = opts.minPrice != null && Number.isFinite(opts.minPrice) ? Number(opts.minPrice) : null;
  const maxPrice = opts.maxPrice != null && Number.isFinite(opts.maxPrice) ? Number(opts.maxPrice) : null;

  const whereClauses: string[] = ['p.deletedAt IS NULL'];
  const params: (string | number)[] = [];

  if (opts.ids?.length) {
    const cleanIds = opts.ids.map(s => String(s).trim()).filter(Boolean).slice(0, 100);
    if (cleanIds.length > 0) {
      whereClauses.push(`p.id IN (${cleanIds.map(() => '?').join(', ')})`);
      params.push(...cleanIds);
    }
  }

  // Search filter (name, slug, id, model, draft name, or variant SKU)
  if (q) {
    whereClauses.push(`(
      instr(lower(p.name), lower(?)) > 0
      OR instr(lower(p.slug), lower(?)) > 0
      OR p.id = ?
      OR instr(lower(COALESCE(p.model, '')), lower(?)) > 0
      OR instr(lower(COALESCE(json_extract(s.draft, '$.name'), '')), lower(?)) > 0
      OR EXISTS (SELECT 1 FROM ProductVariant pv WHERE pv.productId = p.id AND instr(lower(pv.sku), lower(?)) > 0)
      OR EXISTS (SELECT 1 FROM json_each(s.draft, '$.variants') v WHERE instr(lower(json_extract(v.value, '$.sku')), lower(?)) > 0)
    )`);
    params.push(q, q, q, q, q, q, q);
  }

  // Kind filter: LAPTOP vs ACCESSORY vs ALL
  if (kind === 'LAPTOP') {
    whereClauses.push(`(
      json_extract(s.draft, '$.template') = 'LAPTOP'
      OR (s.draft IS NULL AND (
        p.cpu IS NOT NULL
        OR p.categoryId IN ('cat-gaming', 'cat-van-phong', 'cat-do-hoa', 'cat-macbook', 'cat-like-new')
        OR instr(lower(COALESCE(c.name, '')), 'laptop') > 0
      ))
    )`);
  } else if (kind === 'ACCESSORY') {
    whereClauses.push(`(
      json_extract(s.draft, '$.template') IN ('ACCESSORY', 'MOUSE', 'KEYBOARD', 'HEADPHONE', 'CHARGER', 'HUB', 'BAG', 'MONITOR', 'TECH')
      OR (s.draft IS NULL AND (
        p.categoryId = 'cat-phu-kien'
        OR c.slug IN ('linh-kien', 'phu-kien', 'chuot-gaming', 'ban-phim-co')
        OR instr(lower(COALESCE(c.name, '')), 'phụ kiện') > 0
        OR instr(lower(COALESCE(c.name, '')), 'linh kiện') > 0
      ))
    )`);
  }

  // Category filter
  if (categoryId) {
    whereClauses.push("COALESCE(json_extract(s.draft, '$.categoryId'), p.categoryId) = ?");
    params.push(categoryId);
  }

  // Brand filter
  if (brand) {
    whereClauses.push("lower(COALESCE(json_extract(s.draft, '$.brand'), p.brand)) = lower(?)");
    params.push(brand);
  }

  // Publication status filter
  if (publicationStatus === 'PUBLISHED') {
    whereClauses.push(`((s.published IS NOT NULL AND p.status IN ('ACTIVE', 'active')) OR (s.productId IS NULL AND p.status IN ('ACTIVE', 'active')))`);
  } else if (publicationStatus === 'DRAFT') {
    whereClauses.push(`p.status NOT IN ('ARCHIVED', 'archived') AND ((s.draft IS NOT NULL AND s.published IS NULL) OR (s.productId IS NULL AND p.status IN ('DRAFT', 'draft')))`);
  } else if (publicationStatus === 'UNPUBLISHED') {
    whereClauses.push(`((s.draft IS NOT NULL AND s.published IS NULL AND p.status IN ('DRAFT', 'draft')) OR p.status IN ('ARCHIVED', 'archived', 'INACTIVE', 'inactive'))`);
  } else if (publicationStatus === 'ARCHIVED') {
    whereClauses.push(`p.status IN ('ARCHIVED', 'archived')`);
  }

  // Availability filter (e.g. AVAILABLE, PREORDER, CONTACT, UNAVAILABLE)
  if (availability && availability !== 'ALL') {
    whereClauses.push(`(
      COALESCE(json_extract(s.draft, '$.availability'), json_extract(s.published, '$.availability')) = ?
      OR (s.draft IS NULL AND ? = 'AVAILABLE' AND p.status IN ('ACTIVE', 'active'))
    )`);
    params.push(availability, availability);
  }

  // Price range filters
  if (minPrice !== null) {
    whereClauses.push('COALESCE(json_extract(s.draft, "$.price"), p.price) >= ?');
    params.push(minPrice);
  }
  if (maxPrice !== null) {
    whereClauses.push('COALESCE(json_extract(s.draft, "$.price"), p.price) <= ?');
    params.push(maxPrice);
  }

  const whereSql = whereClauses.join(' AND ');

  // Allowlist sort with tie-breaker
  const sortCol = opts.sort === 'name' ? "COALESCE(json_extract(s.draft, '$.name'), p.name)" : opts.sort === 'price' ? "COALESCE(json_extract(s.draft, '$.price'), p.price)" : opts.sort === 'status' ? 'p.status' : 'COALESCE(s.updatedAt, p.updatedAt)';
  const sortOrder = opts.order === 'asc' ? 'ASC' : 'DESC';
  const orderSql = `ORDER BY ${sortCol} ${sortOrder}, p.id DESC`;

  // 1. Total count & rows queries (run in parallel on page 1 to save a full D1 round-trip)
  const joins = "FROM Product p LEFT JOIN ProductStudio s ON s.productId = p.id LEFT JOIN Category c ON c.id = COALESCE(json_extract(s.draft, '$.categoryId'), p.categoryId)";
  const countSql = `SELECT count(*) AS total ${joins} WHERE ${whereSql}`;
  const countStmt = db.prepare(countSql);

  // 2. Rows query (avoid correlated json_each + MediaAsset full scans & avoid transferring full draft/published blobs)
  const itemsSql = `
    SELECT
      p.id,
      p.name,
      p.slug,
      p.price,
      p.originalPrice,
      p.stock,
      p.status AS productStatus,
      p.images,
      p.brand,
      p.brandId,
      p.condition,
      p.isNewArrival,
      p.isBestSeller,
      p.isFeatured,
      p.isFlashSale,
      p.cpu,
      c.id AS categoryId,
      c.name AS categoryName,
      c.slug AS categorySlug,
      s.productId AS studioId,
      s.revision,
      CASE WHEN s.draft IS NOT NULL THEN 1 ELSE 0 END AS hasDraft,
      CASE WHEN s.published IS NOT NULL THEN 1 ELSE 0 END AS hasPublished,
      CASE WHEN s.published IS NOT NULL AND s.draft IS NOT NULL AND s.draft != s.published THEN 1 ELSE 0 END AS hasUnpublishedDraft,
      COALESCE(s.updatedAt, p.updatedAt) AS updatedAt,
      json_extract(s.draft, '$.template') AS draftTemplate,
      json_extract(s.draft, '$.name') AS draftName,
      json_extract(s.draft, '$.price') AS draftPrice,
      json_extract(s.draft, '$.originalPrice') AS draftOriginalPrice,
      json_extract(s.draft, '$.stock') AS draftStock,
      json_extract(s.draft, '$.brand') AS draftBrand,
      json_extract(s.draft, '$.media') AS draftMediaJson,
      json_extract(s.published, '$.template') AS publicTemplate,
      json_extract(s.draft, '$.availability') AS draftAvailability,
      json_extract(s.published, '$.availability') AS publishedAvailability
    ${joins}
    WHERE ${whereSql}
    ${orderSql}
    LIMIT ? OFFSET ?
  `;
  const itemsStmt = db.prepare(itemsSql);

  const categoriesQuery = db.prepare("SELECT id, name, slug FROM Category WHERE status='ACTIVE' ORDER BY sortOrder, name").all<{ id: string; name: string; slug: string }>();
  // Query Brand table (~39 rows) instead of scanning & JSON-parsing all 479 ProductStudio blobs
  const brandsQuery = db.prepare("SELECT name AS id, name FROM Brand WHERE deletedAt IS NULL AND status='ACTIVE' ORDER BY name").all<{ id: string; name: string }>();

  let total: number;
  let totalPages: number;
  let itemsRows: { results?: Record<string, unknown>[] };
  let categoriesRes: { results?: { id: string; name: string; slug: string }[] };
  let brandsRes: { results?: { id: string; name: string }[] };

  if (page === 1) {
    const [countRow, firstPageRows, cats, brs] = await Promise.all([
      (params.length ? countStmt.bind(...params) : countStmt).first<{ total: number }>(),
      itemsStmt.bind(...params, limit, 0).all<Record<string, unknown>>(),
      categoriesQuery,
      brandsQuery,
    ]);
    total = countRow?.total ?? 0;
    totalPages = Math.max(1, Math.ceil(total / limit));
    itemsRows = firstPageRows;
    categoriesRes = cats;
    brandsRes = brs;
  } else {
    const [countRow, cats, brs] = await Promise.all([
      (params.length ? countStmt.bind(...params) : countStmt).first<{ total: number }>(),
      categoriesQuery,
      brandsQuery,
    ]);
    total = countRow?.total ?? 0;
    totalPages = Math.max(1, Math.ceil(total / limit));
    page = Math.min(page, totalPages);
    const offset = (page - 1) * limit;
    itemsRows = await itemsStmt.bind(...params, limit, offset).all<Record<string, unknown>>();
    categoriesRes = cats;
    brandsRes = brs;
  }

  const rawRows = itemsRows.results || [];
  const pageProductIds = rawRows.map((r) => String(r.id));

  // Resolve serial counts and first READY cover image ONLY for the 20 products on this page
  const candidateAssetIdsByProduct = new Map<string, string[]>();
  const allAssetIds = new Set<string>();
  for (const r of rawRows) {
    if (!r.draftMediaJson) continue;
    try {
      const mediaArr = JSON.parse(String(r.draftMediaJson)) as Array<{ assetId?: string; kind?: string }>;
      if (Array.isArray(mediaArr)) {
        const ids = mediaArr
          .filter((m) => m && typeof m.assetId === 'string' && m.assetId && (!m.kind || m.kind === 'IMAGE'))
          .map((m) => m.assetId as string);
        if (ids.length > 0) {
          candidateAssetIdsByProduct.set(String(r.id), ids);
          for (const aid of ids.slice(0, 3)) allAssetIds.add(aid);
        }
      }
    } catch { /* ignore malformed media JSON */ }
  }

  const serialCountByProduct = new Map<string, number>();
  const readyAssetById = new Map<string, { id: string; storageKey: string }>();

  const assetIdList = [...allAssetIds].slice(0, 90);
  const [serialRows, assetRows] = await Promise.all([
    pageProductIds.length > 0
      ? db
          .prepare(
            `SELECT productId, COUNT(*) AS cnt FROM SerialUnit WHERE status = 'AVAILABLE' AND productId IN (${pageProductIds.map(() => '?').join(',')}) GROUP BY productId`
          )
          .bind(...pageProductIds)
          .all<{ productId: string; cnt: number }>()
      : Promise.resolve({ results: [] as Array<{ productId: string; cnt: number }> }),
    assetIdList.length > 0
      ? db
          .prepare(
            `SELECT id, storageKey FROM MediaAsset WHERE kind = 'IMAGE' AND state = 'READY' AND id IN (${assetIdList.map(() => '?').join(',')})`
          )
          .bind(...assetIdList)
          .all<{ id: string; storageKey: string }>()
      : Promise.resolve({ results: [] as Array<{ id: string; storageKey: string }> }),
  ]);

  for (const sr of serialRows.results || []) {
    serialCountByProduct.set(sr.productId, Number(sr.cnt) || 0);
  }
  for (const ar of assetRows.results || []) {
    if (ar.storageKey) readyAssetById.set(ar.id, ar);
  }

  const items: CatalogItem[] = rawRows.map((r: Record<string, unknown>) => {
    const hasDraft = Boolean(r.hasDraft);
    const hasPublished = Boolean(r.hasPublished);
    const isPublished = (hasPublished && ['ACTIVE', 'active'].includes(String(r.productStatus))) || (r.studioId == null && ['ACTIVE', 'active'].includes(String(r.productStatus)));
    const isDraftOnly = !hasPublished && hasDraft;
    const hasUnpublishedDraft = Boolean(r.hasUnpublishedDraft);

    const draftTemplate = String(r.draftTemplate || '');
    const categoryId = String(r.categoryId || '');
    const categoryName = String(r.categoryName || '');
    const categorySlug = String(r.categorySlug || '');

    let resolvedKind: ProductKind = 'OTHER';
    if (draftTemplate === 'LAPTOP') resolvedKind = 'LAPTOP';
    else if (['ACCESSORY', 'MOUSE', 'KEYBOARD', 'HEADPHONE', 'CHARGER', 'HUB', 'BAG', 'MONITOR', 'TECH'].includes(draftTemplate)) resolvedKind = 'ACCESSORY';
    else if (r.cpu || ['cat-gaming', 'cat-van-phong', 'cat-do-hoa', 'cat-macbook', 'cat-like-new'].includes(categoryId) || (categoryName && /laptop/i.test(categoryName))) resolvedKind = 'LAPTOP';
    else if (categoryId === 'cat-phu-kien' || ['linh-kien', 'phu-kien'].includes(categorySlug) || (categoryName && /phụ kiện|linh kiện/i.test(categoryName))) resolvedKind = 'ACCESSORY';
    else resolvedKind = 'LAPTOP';

    let image = '/images/placeholder-laptop.svg';
    try {
      if (hasDraft) {
        const candidates = candidateAssetIdsByProduct.get(String(r.id)) || [];
        const cover = candidates.map((aid) => readyAssetById.get(aid)).find(Boolean) || null;
        if (cover?.storageKey?.startsWith('library/')) image = `/api/library/${encodeURIComponent(cover.id)}`;
        else if (cover?.storageKey && /^(products|brand)\/[a-zA-Z0-9_./-]+\.(png|jpe?g|webp)$/.test(cover.storageKey) && !cover.storageKey.includes('..')) image = `/api/media/${cover.storageKey}`;
      } else {
        const parsed = JSON.parse(String(r.images || '[]'));
        if (Array.isArray(parsed) && parsed[0]) image = parsed[0];
      }
    } catch {
      if (!hasDraft && typeof r.images === 'string' && r.images.startsWith('http')) image = r.images;
    }

    return {
      id: String(r.id),
      name: String(r.draftName || r.name),
      publicName: String(r.name),
      slug: String(r.slug),
      price: Number(r.draftPrice ?? r.price),
      publicPrice: Number(r.price),
      originalPrice: (hasDraft ? r.draftOriginalPrice : r.originalPrice) == null ? null : Number(hasDraft ? r.draftOriginalPrice : r.originalPrice),
      productStatus: String(r.productStatus),
      revision: Number(r.revision ?? 0),
      isPublished,
      isDraftOnly,
      hasUnpublishedDraft,
      availability: String(r.draftAvailability || r.publishedAvailability || (isPublished ? 'AVAILABLE' : 'CONTACT')),
      publicAvailability: isPublished ? String(r.publishedAvailability || 'AVAILABLE') : null,
      publicTemplate: r.publicTemplate ? r.publicTemplate as ProductDocument['template'] : undefined,
      kind: resolvedKind,
      category: r.categoryName ? { id: String(r.categoryId), name: String(r.categoryName), slug: String(r.categorySlug || '') } : null,
      brand: String(r.draftBrand ?? r.brand ?? ''),
      brandId: r.brandId ? String(r.brandId) : null,
      condition: String(r.condition || 'NEW'),
      isNewArrival: !!r.isNewArrival,
      isBestSeller: !!r.isBestSeller,
      isFeatured: !!r.isFeatured,
      isFlashSale: !!r.isFlashSale,
      image,
      stock: Number(r.draftStock ?? r.stock ?? 0),
      availableSerialsCount: serialCountByProduct.get(String(r.id)) ?? 0,
      updatedAt: String(r.updatedAt),
      hasStudio: r.studioId != null,
    };
  });

  return {
    items,
    total,
    page,
    limit,
    totalPages,
    categories: categoriesRes.results || [],
    brands: (brandsRes.results || []).filter(b => !!b.name),
  };
}

/**
 * Backward compatibility wrapper for studioList.
 */
export async function studioList(db: D1Database, q = '') {
  const res = await catalogList(db, { q, limit: 100 });
  return {
    items: res.items.map(it => ({
      id: it.id,
      name: it.publicName,
      draftName: it.name,
      status: it.isPublished ? 'ACTIVE' : 'DRAFT',
      revision: it.revision,
    })),
    categories: res.categories,
  };
}

function normalizeStudioDocument(rawDoc: ProductDocument, legacyStock?: number | null, legacyWarranty?: string | null): ProductDocument {
  const d = rawDoc;
  d.schemaVersion = 1;
  d.name = String(d.name ?? '');
  d.slug = String(d.slug ?? '');
  d.categoryId = String(d.categoryId ?? '');
  d.brand = String(d.brand ?? '');
  d.brandId ??= null;
  if (['STAND', 'HARDWARE'].includes(d.template as string) || !d.template) {
    d.template = d.template ? 'ACCESSORY' : 'LAPTOP';
  }
  d.condition ??= 'NEW';
  if ((d.availability as string) === 'IN_STOCK' || !d.availability) {
    d.availability = 'AVAILABLE';
  }
  d.isNewArrival = Boolean(d.isNewArrival);
  d.isBestSeller = Boolean(d.isBestSeller);
  d.isFeatured = Boolean(d.isFeatured);
  d.isFlashSale = Boolean(d.isFlashSale);
  d.tags = Array.isArray(d.tags) ? d.tags : [];
  d.description = String(d.description ?? '');
  d.contentHtml = String(d.contentHtml ?? '');
  d.price = typeof d.price === 'number' && Number.isFinite(d.price) ? Math.max(0, Math.round(d.price)) : 0;
  d.originalPrice = typeof d.originalPrice === 'number' && Number.isFinite(d.originalPrice) ? Math.max(0, Math.round(d.originalPrice)) : null;
  d.seoTitle = String(d.seoTitle ?? '');
  d.seoDescription = String(d.seoDescription ?? '');
  if (d.warrantyType !== 'SHOP' && d.warrantyType !== 'BRAND') {
    const rawW = String(legacyWarranty || d.warranties?.[0]?.name || '');
    d.warrantyType = /hãng|brand|manufacturer/i.test(rawW) ? 'BRAND' : 'SHOP';
  }
  if (!Number.isInteger(d.warrantyMonths) || d.warrantyMonths < 1) {
    const rawW = String(legacyWarranty || d.warranties?.[0]?.name || '');
    const m = rawW.match(/(\d+)\s*(?:tháng|t\b)/i);
    const defaultMonths = defaultWarrantyMonthsForCondition(d.condition);
    d.warrantyMonths = m ? Math.min(60, Math.max(1, parseInt(m[1], 10))) : defaultMonths;
  }
  if (!Number.isInteger(d.stock) || d.stock < 0) {
    d.stock = typeof legacyStock === 'number' && legacyStock >= 0 ? legacyStock : 1;
  }
  if (!Array.isArray(d.specs)) {
    if (d.specs && typeof d.specs === 'object') {
      d.specs = Object.entries(d.specs as unknown as Record<string, unknown>).map(([key, value]) => ({
        key,
        value: String(value ?? ''),
      }));
    } else {
      d.specs = [];
    }
  }
  if (Array.isArray(d.variants)) {
    d.variants = d.variants.map((v) => ({
      ...v,
      condition: v.condition || 'NEW',
      availability: ((v.availability as string) === 'IN_STOCK' ? 'AVAILABLE' : v.availability) || 'AVAILABLE',
      stock: typeof v.stock === 'number' && v.stock >= 0 ? v.stock : (typeof v.options?.stock === 'string' ? parseInt(v.options.stock, 10) || 0 : undefined),
      tag: v.tag ?? v.options?.tag ?? undefined,
    }));
  } else {
    d.variants = [];
  }
  d.faqs ??= [];
  d.gifts ??= [];
  d.accessoryProductIds ??= [];
  d.relatedProductIds ??= [];
  d.warranties ??= [];
  d.media ??= [];
  return d;
}

/**
 * Retrieves editorial detail for a product.
 * Adopts legacy products into standard ProductDocument on-read without mutating DB.
 */
export async function studioDetail(db: D1Database, id: string) {
  const row = await db.prepare('SELECT s.*,p.tags legacyTags,p.stock legacyStock,p.warranty legacyWarranty FROM ProductStudio s JOIN Product p ON p.id=s.productId WHERE productId=? AND p.deletedAt IS NULL').bind(id).first<Studio & { legacyTags: string | null; legacyStock: number | null; legacyWarranty: string | null }>();
  if (row) {
    const document = normalizeStudioDocument(JSON.parse(row.draft) as ProductDocument, row.legacyStock, row.legacyWarranty);
    if (!document.tags) {
      try { document.tags = row.legacyTags?.startsWith('[') ? JSON.parse(row.legacyTags) : (row.legacyTags || '').split(',').map(tag => tag.trim()).filter(Boolean); }
      catch { document.tags = []; }
    }
    if (document.isFlashSale === undefined) {
      document.isFlashSale = false;
    }
    return { id, revision: row.revision, document, published: !!row.published,
      publishedSummary: publicationSummary(row.published ? normalizeStudioDocument(JSON.parse(row.published), row.legacyStock, row.legacyWarranty) : null),
      hasUnpublishedDraft: !!row.published && row.draft !== row.published };
  }

  const p = await db.prepare('SELECT * FROM Product WHERE id=? AND deletedAt IS NULL').bind(id).first<Record<string, unknown>>();
  if (!p) throw new MediaError('Không tìm thấy sản phẩm.', 404);

  const d = blankProduct();
  for (const k of ['name', 'slug', 'categoryId', 'brand', 'description', 'contentHtml', 'seoTitle', 'seoDescription'] as const) {
    d[k] = String(p[k] || '');
  }
  d.price = Number(p.price);
  d.originalPrice = p.originalPrice == null ? null : Number(p.originalPrice);
  d.stock = typeof p.stock === 'number' && p.stock >= 0 ? Number(p.stock) : 1;
  const rawW = String(p.warranty || '');
  d.warrantyType = /hãng|brand|manufacturer/i.test(rawW) ? 'BRAND' : 'SHOP';
  const wMonthsMatch = rawW.match(/(\d+)\s*(?:tháng|t\b)/i);
  const defaultMonths = defaultWarrantyMonthsForCondition((p.condition as string) || 'NEW');
  d.warrantyMonths = wMonthsMatch ? Math.min(60, Math.max(1, parseInt(wMonthsMatch[1], 10))) : defaultMonths;
  try { d.tags = String(p.tags || '').startsWith('[') ? JSON.parse(String(p.tags)) : String(p.tags || '').split(',').map(tag => tag.trim()).filter(Boolean); } catch { d.tags = []; }

  // Determine template from category or specs
  if (p.categoryId === 'cat-phu-kien') {
    d.template = 'ACCESSORY';
  } else {
    d.template = 'LAPTOP';
  }

  // Parse specs
  try {
    const rawSpecs = JSON.parse(String(p.specs || '{}'));
    if (rawSpecs && typeof rawSpecs === 'object' && !Array.isArray(rawSpecs)) {
      d.specs = Object.entries(rawSpecs).map(([key, value]) => ({ key, value: String(value) }));
    }
  } catch {
    // If specs wasn't JSON, extract from column fields
    const specEntries: { key: string; value: string }[] = [];
    if (p.cpu) specEntries.push({ key: 'CPU', value: String(p.cpu) });
    if (p.gpu) specEntries.push({ key: 'GPU', value: String(p.gpu) });
    if (p.ram) specEntries.push({ key: 'RAM', value: String(p.ram) });
    if (p.storage) specEntries.push({ key: 'SSD', value: String(p.storage) });
    if (p.display) specEntries.push({ key: 'Màn hình', value: String(p.display) });
    if (specEntries.length > 0) d.specs = specEntries;
  }

  const isLegacyActive = ['ACTIVE', 'active'].includes(String(p.status));
  d.availability = isLegacyActive ? 'AVAILABLE' : 'CONTACT';
  d.brandId = p.brandId ? String(p.brandId) : null;
  d.condition = (p.condition as ProductDocument['condition']) || 'NEW';
  d.isNewArrival = !!p.isNewArrival;
  d.isBestSeller = !!p.isBestSeller;
  d.isFeatured = !!p.isFeatured;
  d.isFlashSale = !!p.isFlashSale;

  // Variants
  const variants = await db.prepare("SELECT * FROM ProductVariant WHERE productId=? AND status='ACTIVE'").bind(id).all<Record<string, unknown>>();
  if (variants.results.length > 0) {
    d.variants = variants.results.map(v => {
      let optionsObj: Record<string, string> = {};
      if (typeof v.options === 'string' && v.options.startsWith('{')) {
        try { optionsObj = JSON.parse(v.options); } catch { optionsObj = {}; }
      }
      const { condition, tag, ...options } = optionsObj;
      return {
        id: String(v.id),
        sku: String(v.sku),
        name: String(v.name),
        price: Number(v.price),
        stock: typeof v.stock === 'number' && v.stock >= 0 ? Number(v.stock) : undefined,
        tag: tag || undefined,
        condition: (['NEW', 'LIKE_NEW', 'USED', 'REFURBISHED'].includes(condition) ? condition : 'NEW') as ProductDocument['variants'][number]['condition'],
        originalPrice: v.originalPrice != null ? Number(v.originalPrice) : null,
        availability: 'AVAILABLE',
        ram: String(v.ram || ''),
        storage: String(v.storage || ''),
        gpu: String(v.gpu || ''),
        options,
        image: '',
      };
    });
  }

  // Media
  const media = await db.prepare("SELECT DISTINCT a.id, a.alt FROM MediaUsage u JOIN MediaAsset a ON a.id=u.assetId WHERE u.ownerType='PRODUCT' AND u.ownerId=? AND a.state='READY'").bind(id).all<{ id: string; alt: string }>();
  d.media = media.results.map(a => ({ assetId: a.id, alt: a.alt || '', variantId: '' }));

  return { id, revision: 0, document: d, published: isLegacyActive,
    publishedSummary: publicationSummary(isLegacyActive ? d : null), hasUnpublishedDraft: false };
}

/**
 * Standardized single authoring writer.
 * Handles concurrency, asset validation, atomic SQL projection, and legacy product adoption.
 * Critical invariant: first draft save of a legacy active product does NOT unpublish or hide it from the website!
 */
export async function writeStudio(env: MediaEnvironment, id: string | null, input: unknown) {
  const parsed = studioWriteSchema.parse(input);
  const { expectedRevision, action } = parsed;
  const db = env.DB;
  const actor = adminActor();

  const existing = id ? await studioDetail(db, id) : null;
  if ((existing?.revision ?? 0) !== expectedRevision) {
    throw studioError(409, 'Xung đột phiên bản, vui lòng tải lại', 'REVISION_CONFLICT');
  }

  // Check if ProductStudio record already existed in DB
  const existingStudioRow = id
    ? await db.prepare('SELECT revision, draft, published FROM ProductStudio WHERE productId=?').bind(id).first<{ revision: number; draft: string; published: string | null }>()
    : null;

  // Allow action === 'unpublish' to succeed even if the draft document has incomplete/invalid fields
  if (action === 'unpublish') {
    if (!id || !existing) {
      throw studioError(400, 'Không thể ẩn sản phẩm chưa được tạo.');
    }
    const version = expectedRevision + 1;
    let draftSnapshot = existingStudioRow?.draft ?? JSON.stringify(existing.document);
    if (parsed.document && typeof parsed.document === 'object') {
      const validDraft = productDocumentSchema.safeParse(parsed.document);
      if (validDraft.success) {
        validDraft.data.contentHtml = sanitizeHtml(validDraft.data.contentHtml || '');
        draftSnapshot = JSON.stringify(validDraft.data);
      } else {
        const rawDraft = { ...existing.document, ...(parsed.document as Record<string, unknown>) };
        if (typeof rawDraft.contentHtml === 'string') {
          rawDraft.contentHtml = sanitizeHtml(rawDraft.contentHtml);
        }
        draftSnapshot = JSON.stringify(rawDraft);
      }
    }

    const statements = [
      db.prepare('INSERT OR IGNORE INTO ProductStudio(productId,draft,published) VALUES(?,?,NULL)').bind(id, draftSnapshot),
      db.prepare('INSERT INTO ProductStudioRevision(productId,revision,document,action,actor) VALUES(?,?,?,?,?)').bind(id, version, draftSnapshot, 'unpublish', actor),
      db.prepare(`
        UPDATE ProductStudio
        SET draft = ?,
            revision = ?,
            published = NULL,
            publishedRevision = NULL,
            updatedAt = CURRENT_TIMESTAMP
        WHERE productId = ? AND revision = ?
      `).bind(draftSnapshot, version, id, expectedRevision),
      db.prepare("UPDATE Product SET status='INACTIVE', updatedAt=CURRENT_TIMESTAMP WHERE id=?").bind(id),
      db.prepare('INSERT INTO ProductEditLog(id,productId,action,actorName,snapshot) VALUES(?,?,?,?,?)').bind(
        crypto.randomUUID(),
        id,
        'STUDIO_UNPUBLISH',
        actor,
        draftSnapshot
      ),
    ];

    try {
      const batchRes = await cmsMutationBatch(db, [
        ...statements,
        ...adminAuditStatements(db, 'product.unpublish', id, 'CMS mutation', null, 'order', { before: expectedRevision, after: version }),
      ]);
      const updateRes = Array.isArray(batchRes) ? batchRes.find((_, idx) => idx === 2 || idx === 3) : null;
      if (updateRes && typeof updateRes.meta?.changes === 'number' && updateRes.meta.changes === 0) {
        throw studioError(409, 'Xung đột phiên bản, vui lòng tải lại', 'REVISION_CONFLICT');
      }
    } catch (e) {
      if (e instanceof MediaError) throw e;
      if (e instanceof Error && /STUDIO_CONFLICT|ProductStudioRevision|REVISION_CONFLICT/i.test(e.message)) {
        throw studioError(409, 'Xung đột phiên bản, vui lòng tải lại', 'REVISION_CONFLICT');
      }
      if (e instanceof Error && /UNIQUE constraint|MEDIA_NOT_READY/.test(e.message)) {
        throw studioError(409, 'Xung đột phiên bản, slug, SKU hoặc trạng thái media. Tải lại và kiểm tra dữ liệu.', 'CONFLICT');
      }
      throw e;
    }

    return studioDetail(db, id);
  }

  const d = parsed.document;
  d.contentHtml = sanitizeHtml(d.contentHtml || '');
  const productId = id || crypto.randomUUID();

  // Pre-check duplicate slug across products
  const dupSlug = await db
    .prepare('SELECT id, name FROM Product WHERE slug=? AND id<>?')
    .bind(d.slug, productId)
    .first<{ id: string; name: string }>();
  if (dupSlug) {
    throw studioError(
      409,
      `Đường dẫn (slug) "${d.slug}" đã được dùng bởi sản phẩm "${dupSlug.name}"`,
      'DUPLICATE_SLUG'
    );
  }

  // Pre-check cross-product duplicate SKUs
  const variantSkus = [...new Set(d.variants.map(v => v.sku.trim()).filter(Boolean))];
  if (variantSkus.length > 0) {
    const dupSku = await db
      .prepare(
        `SELECT pv.sku, p.name FROM ProductVariant pv JOIN Product p ON p.id=pv.productId WHERE pv.sku IN (${variantSkus.map(() => '?').join(', ')}) AND pv.productId<>?`
      )
      .bind(...variantSkus, productId)
      .first<{ sku: string; name: string }>();
    if (dupSku) {
      throw studioError(
        409,
        `Mã SKU "${dupSku.sku}" đã tồn tại ở sản phẩm "${dupSku.name}"`,
        'DUPLICATE_SKU'
      );
    }
  }

  if (action === 'publish' && d.template !== 'LAPTOP' && await db.prepare("SELECT c.id FROM Category c JOIN Category parent ON parent.id=c.parentId WHERE c.slug=? AND parent.slug='phu-kien'").bind(d.slug).first()) {
    throw new MediaError('Slug sản phẩm trùng đường dẫn danh mục phụ kiện. Chọn slug khác.');
  }

  if (!await db.prepare("SELECT id FROM Category WHERE id=? AND status='ACTIVE'").bind(d.categoryId).first()) {
    throw new MediaError('Danh mục không tồn tại hoặc đã ẩn.');
  }

  if (d.accessoryProductIds.length > 0) {
    if (d.accessoryProductIds.includes(productId)) {
      throw new MediaError('Phụ kiện mua kèm không tồn tại hoặc trùng sản phẩm chính.');
    }
    const accRows = await db
      .prepare(`SELECT id FROM Product WHERE id IN (${d.accessoryProductIds.map(() => '?').join(', ')}) AND deletedAt IS NULL`)
      .bind(...d.accessoryProductIds)
      .all<{ id: string }>();
    const foundAccIds = new Set((accRows.results || []).map(r => r.id));
    if (d.accessoryProductIds.some(accId => !foundAccIds.has(accId))) {
      throw new MediaError('Phụ kiện mua kèm không tồn tại hoặc trùng sản phẩm chính.');
    }
  }

  const assets = await Promise.all(
    d.media.map(async (m) => {
      const [a, detail] = await Promise.all([
        getAsset(db, m.assetId),
        mediaDetail(db, m.assetId),
      ]);
      if (a.state !== 'READY' || !detail.asset.url) throw new MediaError('Tệp chưa sẵn sàng.');
      if (action === 'publish' && a.kind === 'IMAGE' && (!m.alt.trim() || !a.storageKey || !await env.PRODUCT_MEDIA.head(a.storageKey))) {
        throw new MediaError('Ảnh xuất bản cần mô tả alt và tệp tồn tại trong R2.');
      }
      return { ...a, url: detail.asset.url, ...m };
    })
  );

  if (action === 'publish' && !assets.some(a => a.kind === 'IMAGE')) {
    throw new MediaError('Thêm ít nhất một ảnh trước khi xuất bản.');
  }

  // Canonicalize before serializing: public snapshot and SQL projection share one price.
  if (action === 'publish') {
    const activeVariants = d.variants.filter(v => (!v.availability || ['AVAILABLE', 'PREORDER'].includes(v.availability)) && v.price > 0);
    const cheapest = activeVariants.reduce<(typeof activeVariants)[number] | null>((min, v) => !min || v.price < min.price ? v : min, null);
    if (cheapest) {
      d.price = cheapest.price;
      d.originalPrice = cheapest.originalPrice != null && cheapest.originalPrice >= d.price
        ? cheapest.originalPrice : d.originalPrice != null && d.originalPrice >= d.price ? d.originalPrice : null;
    }
  }
  const version = expectedRevision + 1;
  const snapshot = JSON.stringify(d);
  const statements = [];

  if (!id) {
    statements.push(db.prepare("INSERT INTO Product(id,name,slug,description,price,categoryId,status,updatedAt) VALUES(?,?,?,'',0,?,'DRAFT',CURRENT_TIMESTAMP)").bind(productId, d.name, d.slug, d.categoryId));
  }

  // LEGACY ADOPTION GUARD:
  // If this product was a legacy ACTIVE product adopting into Studio for the first time:
  // Preserving initialPublishedSnapshot ensures that saving a draft does NOT unpublish the active item!
  const isFirstTimeLegacyActive = !existingStudioRow && id && existing?.published;
  const initialPublishedSnapshot = isFirstTimeLegacyActive ? JSON.stringify(existing.document) : null;

  statements.push(db.prepare('INSERT OR IGNORE INTO ProductStudio(productId,draft,published) VALUES(?,?,?)').bind(
    productId,
    snapshot,
    action === 'publish' ? snapshot : initialPublishedSnapshot
  ));
  statements.push(db.prepare('INSERT INTO ProductStudioRevision(productId,revision,document,action,actor) VALUES(?,?,?,?,?)').bind(productId, version, snapshot, action, actor));

  const studioUpdateStmtIndex = statements.length;
  statements.push(db.prepare(`
    UPDATE ProductStudio
    SET draft = ?,
        revision = ?,
        published = CASE
          WHEN ? = 'publish' THEN ?
          WHEN ? = 'unpublish' THEN NULL
          ELSE published
        END,
        publishedRevision = CASE WHEN ?='publish' THEN ? WHEN ?='unpublish' THEN NULL ELSE publishedRevision END,
        updatedAt = CURRENT_TIMESTAMP
    WHERE productId = ? AND revision = ?
  `).bind(snapshot, version, action, snapshot, action, action, version, action, productId, expectedRevision));

  statements.push(
    db.prepare("DELETE FROM MediaUsage WHERE ownerId=? AND ownerType LIKE 'PRODUCT_%' AND slot LIKE ?").bind(productId, `${version}:%`)
  );

  for (const a of assets) {
    statements.push(db.prepare("INSERT OR IGNORE INTO MediaUsage(id,assetId,ownerType,ownerId,slot) VALUES(?,?,'PRODUCT_REVISION',?,?)").bind(crypto.randomUUID(), a.id, productId, `${version}:${a.id}`));
  }

  // Track MediaUsage for images embedded in rich content
  const htmlAssetMatches = [...(d.contentHtml || '').matchAll(/\/api\/media\/([a-f0-9-]{36})/gi)];
  const htmlAssetIds = [...new Set(htmlAssetMatches.map(m => m[1]))];
  for (const htmlAssetId of htmlAssetIds) {
    statements.push(db.prepare("INSERT OR IGNORE INTO MediaUsage(id,assetId,ownerType,ownerId,slot) VALUES(?,?,'PRODUCT_CONTENT',?,?)").bind(crypto.randomUUID(), htmlAssetId, productId, `${version}:${htmlAssetId}`));
  }

  if (action === 'publish') {
    const specs = Object.fromEntries(d.specs.map(s => [s.key, s.value]));
    const pubVariants = d.variants.filter(v => !v.availability || ['AVAILABLE', 'PREORDER'].includes(v.availability));
    const primaryVar = (pubVariants.length ? pubVariants : d.variants)[0];

    const effectiveCpu = (primaryVar?.options?.CPU || primaryVar?.options?.cpu || specs.CPU || specs.cpu || '').trim() || null;
    const effectiveGpu = (primaryVar?.gpu || primaryVar?.options?.GPU || primaryVar?.options?.gpu || specs['Card màn hình'] || specs.GPU || specs.gpu || '').trim() || null;
    const effectiveRam = (primaryVar?.ram || primaryVar?.options?.RAM || primaryVar?.options?.ram || specs.RAM || specs.Ram || specs.ram || '').trim() || null;
    const effectiveStorage = (primaryVar?.storage || primaryVar?.options?.SSD || primaryVar?.options?.['Ổ cứng'] || primaryVar?.options?.storage || specs['Ổ cứng'] || specs.SSD || specs.storage || '').trim() || null;
    const effectiveDisplay = (primaryVar?.options?.['Màn hình'] || primaryVar?.options?.display || specs['Độ phân giải'] || specs['Màn hình'] || specs.display || '').trim() || null;
    const effectiveCondition = primaryVar?.condition || d.condition || 'NEW';
    const effectiveWarrantyBadge = formatShortWarrantyBadge(
      d.warrantyType,
      d.warrantyMonths,
      d.warranties.find(w => w.recommended)?.name || d.warranties[0]?.name || null,
      effectiveCondition
    );
    const totalVariantStock = d.variants.reduce((sum, v) => sum + (typeof v.stock === 'number' && v.stock >= 0 ? v.stock : 0), 0);
    const effectiveProductStock = d.variants.length > 0 && d.variants.some(v => typeof v.stock === 'number')
      ? totalVariantStock
      : (typeof d.stock === 'number' && d.stock >= 0 ? d.stock : 1);

    const { cpuSeries, gpuSeries, ramGb, storageGb, screenSize, refreshRate } = parseSpecMetrics({
      ...specs,
      CPU: effectiveCpu || '',
      GPU: effectiveGpu || '',
      RAM: effectiveRam || '',
      SSD: effectiveStorage || '',
      'Màn hình': effectiveDisplay || '',
    });

    statements.push(db.prepare(`
      UPDATE Product SET
        name = ?,
        slug = ?,
        description = ?,
        contentHtml = ?,
        brand = ?,
        brandId = ?,
        condition = ?,
        warranty = ?,
        stock = ?,
        isNewArrival = ?,
        isBestSeller = ?,
        isFeatured = ?,
        isFlashSale = ?,
        tags = ?,
        categoryId = ?,
        price = ?,
        originalPrice = ?,
        seoTitle = ?,
        seoDescription = ?,
        images = ?,
        specs = ?,
        cpu = ?,
        cpuSeries = ?,
        gpu = ?,
        gpuSeries = ?,
        ram = ?,
        storage = ?,
        display = ?,
        ramGb = ?,
        storageGb = ?,
        screenSize = ?,
        refreshRate = ?,
        status = 'ACTIVE',
        updatedAt = CURRENT_TIMESTAMP
      WHERE id = ?
    `).bind(
      d.name, d.slug, d.description, d.contentHtml, d.brand, d.brandId || null,
      effectiveCondition, effectiveWarrantyBadge, effectiveProductStock,
      d.isNewArrival ? 1 : 0, d.isBestSeller ? 1 : 0, d.isFeatured ? 1 : 0, d.isFlashSale ? 1 : 0,
      JSON.stringify(d.tags),
      d.categoryId,
      d.price, d.originalPrice, d.seoTitle, d.seoDescription,
      JSON.stringify(assets.filter(a => a.kind === 'IMAGE').map(a => a.url)), JSON.stringify(specs),
      effectiveCpu, cpuSeries, effectiveGpu, gpuSeries, effectiveRam, effectiveStorage, effectiveDisplay,
      ramGb, storageGb, screenSize, refreshRate,
      productId
    ));

    // Batch variant owner check
    if (d.variants.length > 0) {
      const variantIds = d.variants.map(v => v.id);
      const existingOwners = await db
        .prepare(`SELECT id, productId FROM ProductVariant WHERE id IN (${variantIds.map(() => '?').join(', ')})`)
        .bind(...variantIds)
        .all<{ id: string; productId: string }>();
      for (const row of existingOwners.results || []) {
        if (row.productId !== productId) {
          throw studioError(409, 'Biến thể thuộc sản phẩm khác.', 'VARIANT_OWNER_CONFLICT');
        }
      }
    }

    // Deactivate removed variants and suffix their SKU so admin can reuse the SKU without hitting UNIQUE(sku)
    if (d.variants.length > 0) {
      const activeIds = d.variants.map(v => v.id);
      const idPlaceholders = activeIds.map(() => '?').join(', ');
      statements.push(
        db.prepare(`
          UPDATE ProductVariant
          SET status = 'INACTIVE',
              stock = 0,
              sku = CASE
                WHEN instr(sku, '-archived-') > 0 THEN sku
                ELSE sku || '-archived-' || substr(id, -6)
              END,
              updatedAt = CURRENT_TIMESTAMP
          WHERE productId = ? AND id NOT IN (${idPlaceholders})
        `).bind(productId, ...activeIds)
      );
    } else {
      statements.push(
        db.prepare(`
          UPDATE ProductVariant
          SET status = 'INACTIVE',
              stock = 0,
              sku = CASE
                WHEN instr(sku, '-archived-') > 0 THEN sku
                ELSE sku || '-archived-' || substr(id, -6)
              END,
              updatedAt = CURRENT_TIMESTAMP
          WHERE productId = ?
        `).bind(productId)
      );
    }

    for (const v of d.variants) {
      const vStatus = (!v.availability || ['AVAILABLE', 'PREORDER'].includes(v.availability)) ? 'ACTIVE' : 'INACTIVE';
      const vCpu = (v.options?.CPU || v.options?.cpu || specs.CPU || specs.cpu || '').trim() || null;
      const vDisplay = (v.options?.['Màn hình'] || v.options?.display || specs['Màn hình'] || specs.display || '').trim() || null;
      const vRam = (v.ram || v.options?.RAM || v.options?.ram || specs.RAM || specs.ram || '').trim() || null;
      const vStorage = (v.storage || v.options?.SSD || v.options?.['Ổ cứng'] || v.options?.storage || specs.SSD || specs['Ổ cứng'] || '').trim() || null;
      const vGpu = (v.gpu || v.options?.GPU || v.options?.gpu || specs.GPU || specs.gpu || '').trim() || null;
      const vStock = typeof v.stock === 'number' && v.stock >= 0 ? v.stock : (typeof d.stock === 'number' && d.stock >= 0 ? d.stock : 1);
      statements.push(db.prepare(`
        INSERT INTO ProductVariant(id,productId,sku,name,options,price,originalPrice,stock,status,cpu,display,ram,storage,gpu,updatedAt)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
        ON CONFLICT(id) DO UPDATE SET
          sku = excluded.sku,
          name = excluded.name,
          options = excluded.options,
          price = excluded.price,
          originalPrice = excluded.originalPrice,
          stock = excluded.stock,
          status = excluded.status,
          cpu = excluded.cpu,
          display = excluded.display,
          ram = excluded.ram,
          storage = excluded.storage,
          gpu = excluded.gpu,
          updatedAt = CURRENT_TIMESTAMP
      `).bind(
        v.id,
        productId,
        v.sku,
        v.name,
        JSON.stringify({ condition: v.condition || d.condition || 'NEW', ...(v.tag ? { tag: v.tag } : {}), ...(v.options || {}) }),
        v.price,
        v.originalPrice ?? null,
        vStock,
        vStatus,
        vCpu,
        vDisplay,
        vRam,
        vStorage,
        vGpu
      ));
    }

    statements.push(db.prepare('DELETE FROM ProductImage WHERE productId=?').bind(productId));
    for (const [i, a] of assets.filter(a => a.kind === 'IMAGE').entries()) {
      statements.push(db.prepare('INSERT INTO ProductImage(id,productId,variantId,r2Key,url,alt,sortOrder,isPrimary) VALUES(?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(), productId, a.variantId || null, a.storageKey, a.url, a.alt, i, i === 0 ? 1 : 0));
    }
  }

  statements.push(db.prepare('INSERT INTO ProductEditLog(id,productId,action,actorName,snapshot) VALUES(?,?,?,?,?)').bind(crypto.randomUUID(), productId, `STUDIO_${action.toUpperCase()}`, actor, snapshot));

  try {
    const batchRes = await cmsMutationBatch(db, [...statements, ...adminAuditStatements(db, 'product.' + action, productId, 'CMS mutation', null, 'order', { before: expectedRevision, after: version })]);
    if (Array.isArray(batchRes)) {
      const studioUpdateRes = batchRes[studioUpdateStmtIndex] || batchRes[studioUpdateStmtIndex + 1];
      if (studioUpdateRes && typeof studioUpdateRes.meta?.changes === 'number' && studioUpdateRes.meta.changes === 0) {
        throw studioError(409, 'Xung đột phiên bản, vui lòng tải lại', 'REVISION_CONFLICT');
      }
    }
  } catch (e) {
    if (e instanceof MediaError) throw e;
    if (e instanceof Error && /STUDIO_CONFLICT|ProductStudioRevision|REVISION_CONFLICT/i.test(e.message)) {
      throw studioError(409, 'Xung đột phiên bản, vui lòng tải lại', 'REVISION_CONFLICT');
    }
    if (e instanceof Error && /Product\.slug/i.test(e.message)) {
      throw studioError(409, `Đường dẫn (slug) "${d.slug}" đã tồn tại.`, 'DUPLICATE_SLUG');
    }
    if (e instanceof Error && /ProductVariant\.sku/i.test(e.message)) {
      throw studioError(409, 'Mã SKU đã tồn tại ở sản phẩm khác.', 'DUPLICATE_SKU');
    }
    if (e instanceof Error && /UNIQUE constraint|MEDIA_NOT_READY/.test(e.message)) {
      throw studioError(409, 'Xung đột phiên bản, slug, SKU hoặc trạng thái media. Tải lại và kiểm tra dữ liệu.', 'CONFLICT');
    }
    throw e;
  }

  return studioDetail(db, productId);
}

/**
 * Safely archives or soft-deletes a product without breaking historical order snapshots.
 */
export async function archiveProduct(db: D1Database, id: string) {
  const p = await db.prepare('SELECT id, status FROM Product WHERE id=? AND deletedAt IS NULL').bind(id).first<{ id: string; status: string }>();
  if (!p) throw new MediaError('Không tìm thấy sản phẩm.', 404);

  const orderCount = await db.prepare('SELECT count(*) AS cnt FROM OrderItem WHERE productId=?').bind(id).first<{ cnt: number }>();

  await db.batch([
    db.prepare("UPDATE Product SET status='ARCHIVED', updatedAt=CURRENT_TIMESTAMP WHERE id=?").bind(id),
    db.prepare("UPDATE ProductStudio SET published=NULL,publishedRevision=NULL, updatedAt=CURRENT_TIMESTAMP WHERE productId=?").bind(id),
    db.prepare("INSERT INTO ProductEditLog(id,productId,action,actorName) VALUES(?,?,'ARCHIVE',?)").bind(crypto.randomUUID(), id, adminActor()),
    ...adminAuditStatements(db, 'product.archive', id, 'Product archived'),
    db.prepare("UPDATE CmsSchedule SET state='CANCELLED',leaseUntil=NULL WHERE entityType='product' AND entityId=? AND state IN ('PENDING','RUNNING')").bind(id),
  ]);

  return { success: true, archived: true, id, orderReferenced: (orderCount?.cnt ?? 0) > 0 };
}

/**
 * Lists all revisions for a product (ProductStudioRevision + audit logs).
 */
export async function listProductRevisions(db: D1Database, productId: string) {
  const studio = await db
    .prepare('SELECT revision, published IS NOT NULL AS hasPublished, publishedRevision FROM ProductStudio WHERE productId=?')
    .bind(productId)
    .first<{ revision: number; hasPublished: number; publishedRevision: number | null }>();

  const studioRevs = await db.prepare(`
    SELECT
      r.revision,
      r.action,
      r.actor,
      r.createdAt,
      json_extract(r.document, '$.name') as docName,
      json_extract(r.document, '$.price') as docPrice,
      COALESCE(u.name, u.email, r.actor) as resolvedActor
    FROM ProductStudioRevision r
    LEFT JOIN User u ON u.id = r.actor
    WHERE r.productId=?
    ORDER BY r.revision DESC
    LIMIT 50
  `).bind(productId).all<{
    revision: number;
    action: string;
    actor: string | null;
    createdAt: string;
    docName: string | null;
    docPrice: number | null;
    resolvedActor: string | null;
  }>();

  const logs = await db.prepare(`
    SELECT l.action, COALESCE(u.name, u.email, l.actorName) AS actorName, l.createdAt
    FROM ProductEditLog l
    LEFT JOIN User u ON u.id = l.actorName
    WHERE l.productId=?
    ORDER BY l.createdAt DESC
    LIMIT 50
  `).bind(productId).all<{ action: string; actorName: string; createdAt: string }>();

  const currentRevision = studio?.revision ?? 0;
  const isPublished = Boolean(studio?.hasPublished);

  const revisions = (studioRevs.results || []).map(r => {
    const summary = r.docName
      ? `${r.docName} · ${new Intl.NumberFormat('vi-VN').format(Number(r.docPrice ?? 0))}đ`
      : 'Bản ghi revision';
    const matchingLog = (!r.actor || r.actor === 'admin')
      ? logs.results?.find(l => Math.abs(new Date(l.createdAt).getTime() - new Date(r.createdAt).getTime()) < 10000)
      : undefined;
    return {
      revision: r.revision,
      action: r.action,
      actor: r.actor || 'admin',
      createdAt: r.createdAt,
      actorName: (r.actor && r.actor !== 'admin' ? r.resolvedActor : matchingLog?.actorName) || r.resolvedActor || r.actor || 'admin',
      summary,
      isCurrent: r.revision === currentRevision,
      isPublished: isPublished && r.revision === studio?.publishedRevision,
      isLegacy: false,
    };
  });

  return {
    productId,
    currentRevision,
    isPublished,
    revisions,
  };
}

/**
 * Gets specific revision snapshot document.
 */
export async function getProductRevisionSnapshot(db: D1Database, productId: string, revision: number) {
  const rev = await db.prepare(`
    SELECT revision, action, actor, createdAt, document
    FROM ProductStudioRevision
    WHERE productId=? AND revision=?
  `).bind(productId, revision).first<{ revision: number; action: string; actor?: string; createdAt: string; document: string }>();

  if (!rev) {
    throw new MediaError('Không tìm thấy phiên bản yêu cầu.', 404);
  }

  let doc: ProductDocument;
  try {
    doc = normalizeStudioDocument(JSON.parse(rev.document) as ProductDocument);
  } catch {
    throw new MediaError('Dữ liệu phiên bản bị lỗi hoặc không hợp lệ.', 500);
  }

  return {
    productId,
    revision: rev.revision,
    action: rev.action,
    actor: rev.actor || 'admin',
    createdAt: rev.createdAt,
    document: doc,
  };
}

/**
 * Restores a past revision as a new draft revision.
 * INVARIANT: Does NOT overwrite the public published content!
 * Public content on website remains untouched until the operator explicitly clicks Publish!
 */
export async function restoreProductRevision(
  env: MediaEnvironment,
  productId: string,
  targetRevision: number,
  expectedRevision: number
) {
  const snapshot = await getProductRevisionSnapshot(env.DB, productId, targetRevision);
  const normalizedDocument = normalizeStudioDocument(snapshot.document);

  // Canonical restore writes a new draft and its audit atomically; public stays unchanged.
  const writeResult = await writeStudio(env, productId, {
    expectedRevision,
    action: 'restore',
    document: normalizedDocument,
  });

  return {
    success: true,
    message: `Đã khôi phục phiên bản #${targetRevision} thành bản nháp mới (rev #${writeResult.revision}). Nội dung trên website chưa thay đổi cho đến khi bạn xuất bản.`,
    restoredFromRevision: targetRevision,
    newRevision: writeResult.revision,
    document: normalizedDocument,
  };
}

/**
 * Public DTO resolver: resolves strictly the published snapshot. Drafts never leave this boundary.
 */
export async function publicStudio(db: D1Database, slug: string) {
  const row = await db.prepare("SELECT s.published,s.revision FROM ProductStudio s JOIN Product p ON p.id=s.productId WHERE p.slug=? AND p.status='ACTIVE' AND p.deletedAt IS NULL AND s.published IS NOT NULL").bind(slug).first<{ published: string; revision: number }>();
  if (!row) throw new MediaError('Không tìm thấy sản phẩm đã xuất bản.', 404);
  const d = normalizeStudioDocument(JSON.parse(row.published) as ProductDocument);
  const assetsById = await resolveAssetsByIds(db, d.media.map((m) => m.assetId));
  const media = d.media.flatMap((m) => {
    const asset = assetsById.get(m.assetId);
    if (!asset) return [];
    return [{ assetId: m.assetId, url: asset.url, kind: asset.kind, alt: m.alt, variantId: m.variantId }];
  });
  return { ...d, faqs: d.faqs || [], gifts: d.gifts || [], accessoryProductIds: d.accessoryProductIds || [], tags: d.tags || [], media, canOrder: ['AVAILABLE', 'PREORDER'].includes(d.availability) };
}
