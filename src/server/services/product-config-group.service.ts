import type { D1Database } from '@cloudflare/workers-types';
import { z } from 'zod';
import { MediaError, type MediaEnvironment } from './media-library.service';
import { formatLinkedConfigLabel, inferStandardSeries, slugifyConfigGroup } from '@/lib/product-config-label';
import { productHref } from '@/lib/product-paths';
import { bumpCmsVersion, getCacheKv } from '@/server/cache/kv-cache';

const memberInputSchema = z.object({
  productId: z.string().trim().min(1).max(200),
  customLabel: z.string().trim().max(200).nullable().optional(),
  sortOrder: z.number().int().min(0).max(10000).optional(),
});

export const configGroupWriteSchema = z.object({
  name: z.string().trim().min(1, 'Tên nhóm không được để trống').max(140),
  slug: z.string().trim().max(160).optional(),
  brandId: z.string().trim().max(100).nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
  sortOrder: z.number().int().min(0).max(10000).optional(),
  members: z.array(memberInputSchema).max(200).optional(),
});

export const productGroupAssignmentSchema = z.object({
  groupIds: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
  customLabel: z.string().trim().max(200).nullable().optional(),
  series: z.string().trim().max(160).nullable().optional(),
  model: z.string().trim().max(160).nullable().optional(),
});

export const applySuggestionsSchema = z.object({
  groups: z.array(
    z.object({
      name: z.string().trim().min(1).max(140),
      brandId: z.string().trim().max(100).nullable().optional(),
      productIds: z.array(z.string().trim().min(1)).min(1).max(200),
    })
  ).max(300),
  updateSeries: z.boolean().default(true),
});

export interface ConfigGroupSummary {
  id: string;
  name: string;
  slug: string;
  brandId: string | null;
  brandName: string | null;
  description: string | null;
  sortOrder: number;
  memberCount: number;
  sampleLabels: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ConfigGroupMemberDetail {
  productId: string;
  name: string;
  slug: string;
  model: string | null;
  series: string | null;
  condition: string;
  price: number;
  originalPrice: number | null;
  stock: number;
  status: string;
  customLabel: string | null;
  autoLabel: string;
  sortOrder: number;
}

export interface ConfigGroupDetail {
  id: string;
  name: string;
  slug: string;
  brandId: string | null;
  brandName: string | null;
  description: string | null;
  sortOrder: number;
  members: ConfigGroupMemberDetail[];
  createdAt: string;
  updatedAt: string;
}

export interface LinkedConfigSiblingRaw {
  productId: string;
  primaryVariantId: string | null;
  slug: string;
  href: string;
  name: string;
  label: string;
  condition: string;
  price: number;
  originalPrice: number | null;
  isFlashSale: boolean;
  inStock: boolean;
  isCurrent: boolean;
  sortOrder: number;
  minGroupSort: number;
}

async function invalidateStorefrontCache() {
  try {
    await bumpCmsVersion(await getCacheKv());
  } catch {
    // Non-fatal in local/test environments without KV
  }
}

export async function listConfigGroups(
  db: D1Database,
  options?: { q?: string; brandId?: string }
): Promise<{
  items: ConfigGroupSummary[];
  stats: { totalProducts: number; groupedProducts: number; ungroupedProducts: number; missingSeries: number };
  brands: Array<{ id: string; name: string }>;
}> {
  const q = (options?.q || '').trim().toLowerCase();
  const brandId = (options?.brandId || '').trim();

  const whereParts: string[] = [];
  const params: unknown[] = [];

  if (q) {
    whereParts.push('(LOWER(g.name) LIKE ? OR LOWER(g.slug) LIKE ?)');
    params.push(`%${q}%`, `%${q}%`);
  }
  if (brandId) {
    whereParts.push('g.brandId = ?');
    params.push(brandId);
  }

  const whereSql = whereParts.length ? `WHERE ${whereParts.join(' AND ')}` : '';

  const [groupsRes, membersPreviewRes, statsRes, brandsRes] = await Promise.all([
    db
      .prepare(
        `SELECT g.id, g.name, g.slug, g.brandId, b.name AS brandName, g.description, g.sortOrder, g.createdAt, g.updatedAt,
                COUNT(DISTINCT CASE WHEN p.deletedAt IS NULL THEN m.productId END) AS memberCount
         FROM ProductConfigGroup g
         LEFT JOIN Brand b ON b.id = g.brandId
         LEFT JOIN ProductConfigGroupMember m ON m.groupId = g.id
         LEFT JOIN Product p ON p.id = m.productId
         ${whereSql}
         GROUP BY g.id
         ORDER BY g.sortOrder ASC, g.name ASC`
      )
      .bind(...params)
      .all<{
        id: string;
        name: string;
        slug: string;
        brandId: string | null;
        brandName: string | null;
        description: string | null;
        sortOrder: number;
        memberCount: number;
        createdAt: string;
        updatedAt: string;
      }>(),
    db
      .prepare(
        `SELECT m.groupId, m.customLabel, p.name, p.cpu, p.ram, p.storage, p.gpu, p.display
         FROM ProductConfigGroupMember m
         INNER JOIN Product p ON p.id = m.productId AND p.deletedAt IS NULL
         ORDER BY m.groupId ASC, m.sortOrder ASC, p.price ASC`
      )
      .all<{
        groupId: string;
        customLabel: string | null;
        name: string;
        cpu: string | null;
        ram: string | null;
        storage: string | null;
        gpu: string | null;
        display: string | null;
      }>(),
    db
      .prepare(
        `SELECT
           COUNT(*) AS totalProducts,
           SUM(CASE WHEN EXISTS (SELECT 1 FROM ProductConfigGroupMember m WHERE m.productId = p.id) THEN 1 ELSE 0 END) AS groupedProducts,
           SUM(CASE WHEN p.series IS NULL OR TRIM(p.series) = '' THEN 1 ELSE 0 END) AS missingSeries
         FROM Product p
         WHERE p.deletedAt IS NULL AND p.status = 'ACTIVE'`
      )
      .first<{ totalProducts: number; groupedProducts: number; missingSeries: number }>(),
    db
      .prepare(`SELECT id, name FROM Brand WHERE deletedAt IS NULL ORDER BY name ASC`)
      .all<{ id: string; name: string }>(),
  ]);

  const sampleMap = new Map<string, string[]>();
  for (const row of membersPreviewRes.results || []) {
    const arr = sampleMap.get(row.groupId) || [];
    if (arr.length < 3) {
      arr.push(formatLinkedConfigLabel(row));
      sampleMap.set(row.groupId, arr);
    }
  }

  const totalProducts = Number(statsRes?.totalProducts || 0);
  const groupedProducts = Number(statsRes?.groupedProducts || 0);

  return {
    items: (groupsRes.results || []).map(g => ({
      id: g.id,
      name: g.name,
      slug: g.slug,
      brandId: g.brandId,
      brandName: g.brandName,
      description: g.description,
      sortOrder: Number(g.sortOrder || 0),
      memberCount: Number(g.memberCount || 0),
      sampleLabels: sampleMap.get(g.id) || [],
      createdAt: g.createdAt,
      updatedAt: g.updatedAt,
    })),
    stats: {
      totalProducts,
      groupedProducts,
      ungroupedProducts: Math.max(0, totalProducts - groupedProducts),
      missingSeries: Number(statsRes?.missingSeries || 0),
    },
    brands: brandsRes.results || [],
  };
}

export async function getConfigGroupDetail(db: D1Database, id: string): Promise<ConfigGroupDetail> {
  const group = await db
    .prepare(
      `SELECT g.id, g.name, g.slug, g.brandId, b.name AS brandName, g.description, g.sortOrder, g.createdAt, g.updatedAt
       FROM ProductConfigGroup g
       LEFT JOIN Brand b ON b.id = g.brandId
       WHERE g.id = ?`
    )
    .bind(id)
    .first<{
      id: string;
      name: string;
      slug: string;
      brandId: string | null;
      brandName: string | null;
      description: string | null;
      sortOrder: number;
      createdAt: string;
      updatedAt: string;
    }>();

  if (!group) throw new MediaError('Không tìm thấy nhóm cấu hình.', 404);

  const membersRes = await db
    .prepare(
      `SELECT m.productId, m.customLabel, m.sortOrder,
              p.name, p.slug, p.model, p.series, p.condition, p.price, p.originalPrice, p.stock, p.status,
              p.cpu, p.ram, p.storage, p.gpu, p.display
       FROM ProductConfigGroupMember m
       INNER JOIN Product p ON p.id = m.productId AND p.deletedAt IS NULL
       WHERE m.groupId = ?
       ORDER BY m.sortOrder ASC, p.price ASC, p.name ASC`
    )
    .bind(id)
    .all<{
      productId: string;
      customLabel: string | null;
      sortOrder: number;
      name: string;
      slug: string;
      model: string | null;
      series: string | null;
      condition: string;
      price: number;
      originalPrice: number | null;
      stock: number;
      status: string;
      cpu: string | null;
      ram: string | null;
      storage: string | null;
      gpu: string | null;
      display: string | null;
    }>();

  return {
    id: group.id,
    name: group.name,
    slug: group.slug,
    brandId: group.brandId,
    brandName: group.brandName,
    description: group.description,
    sortOrder: Number(group.sortOrder || 0),
    createdAt: group.createdAt,
    updatedAt: group.updatedAt,
    members: (membersRes.results || []).map(row => ({
      productId: row.productId,
      name: row.name,
      slug: row.slug,
      model: row.model,
      series: row.series,
      condition: row.condition || 'NEW',
      price: Number(row.price || 0),
      originalPrice: row.originalPrice !== null ? Number(row.originalPrice) : null,
      stock: Number(row.stock || 0),
      status: row.status,
      customLabel: row.customLabel,
      autoLabel: formatLinkedConfigLabel({ ...row, customLabel: null }),
      sortOrder: Number(row.sortOrder || 0),
    })),
  };
}

export async function createConfigGroup(env: MediaEnvironment, rawInput: unknown): Promise<ConfigGroupDetail> {
  const parsed = configGroupWriteSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new MediaError(parsed.error.issues[0]?.message || 'Dữ liệu nhóm cấu hình không hợp lệ.', 400);
  }
  const d = parsed.data;
  const slug = slugifyConfigGroup(d.slug || d.name);
  if (!slug) throw new MediaError('Tên hoặc slug nhóm không hợp lệ.', 400);

  const existing = await env.DB.prepare('SELECT id FROM ProductConfigGroup WHERE slug = ?').bind(slug).first<{ id: string }>();
  if (existing) {
    throw new MediaError(`Nhóm cấu hình với slug "${slug}" đã tồn tại.`, 409);
  }

  const id = `cfg_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const now = new Date().toISOString();
  const statements = [
    env.DB.prepare(
      `INSERT INTO ProductConfigGroup(id, name, slug, brandId, description, sortOrder, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, d.name, slug, d.brandId || null, d.description || null, d.sortOrder ?? 0, now, now),
  ];

  if (d.members && d.members.length > 0) {
    const seen = new Set<string>();
    d.members.forEach((m, idx) => {
      if (seen.has(m.productId)) return;
      seen.add(m.productId);
      statements.push(
        env.DB.prepare(
          `INSERT INTO ProductConfigGroupMember(groupId, productId, customLabel, sortOrder, createdAt)
           VALUES (?, ?, ?, ?, ?)`
        ).bind(id, m.productId, m.customLabel || null, m.sortOrder ?? idx, now)
      );
    });
  }

  await env.DB.batch(statements);
  await invalidateStorefrontCache();
  return getConfigGroupDetail(env.DB, id);
}

export async function updateConfigGroup(env: MediaEnvironment, id: string, rawInput: unknown): Promise<ConfigGroupDetail> {
  const parsed = configGroupWriteSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new MediaError(parsed.error.issues[0]?.message || 'Dữ liệu cập nhật nhóm không hợp lệ.', 400);
  }
  const d = parsed.data;
  const existing = await env.DB.prepare('SELECT id, slug FROM ProductConfigGroup WHERE id = ?').bind(id).first<{ id: string; slug: string }>();
  if (!existing) throw new MediaError('Không tìm thấy nhóm cấu hình.', 404);

  const slug = slugifyConfigGroup(d.slug || d.name) || existing.slug;
  const collision = await env.DB.prepare('SELECT id FROM ProductConfigGroup WHERE slug = ? AND id != ?').bind(slug, id).first<{ id: string }>();
  if (collision) {
    throw new MediaError(`Slug "${slug}" đã được dùng bởi nhóm khác.`, 409);
  }

  const now = new Date().toISOString();
  const statements = [
    env.DB.prepare(
      `UPDATE ProductConfigGroup
       SET name = ?, slug = ?, brandId = ?, description = ?, sortOrder = ?, updatedAt = ?
       WHERE id = ?`
    ).bind(d.name, slug, d.brandId || null, d.description || null, d.sortOrder ?? 0, now, id),
  ];

  if (d.members !== undefined) {
    statements.push(env.DB.prepare('DELETE FROM ProductConfigGroupMember WHERE groupId = ?').bind(id));
    const seen = new Set<string>();
    d.members.forEach((m, idx) => {
      if (seen.has(m.productId)) return;
      seen.add(m.productId);
      statements.push(
        env.DB.prepare(
          `INSERT INTO ProductConfigGroupMember(groupId, productId, customLabel, sortOrder, createdAt)
           VALUES (?, ?, ?, ?, ?)`
        ).bind(id, m.productId, m.customLabel || null, m.sortOrder ?? idx, now)
      );
    });
  }

  await env.DB.batch(statements);
  await invalidateStorefrontCache();
  return getConfigGroupDetail(env.DB, id);
}

export async function deleteConfigGroup(env: MediaEnvironment, id: string): Promise<{ deleted: true }> {
  const existing = await env.DB.prepare('SELECT id FROM ProductConfigGroup WHERE id = ?').bind(id).first<{ id: string }>();
  if (!existing) throw new MediaError('Không tìm thấy nhóm cấu hình.', 404);
  await env.DB.prepare('DELETE FROM ProductConfigGroup WHERE id = ?').bind(id).run();
  await invalidateStorefrontCache();
  return { deleted: true };
}

export async function getProductGroupMembership(db: D1Database, productId: string) {
  const [product, groupsRes, allGroupsRes] = await Promise.all([
    db
      .prepare('SELECT id, name, model, series, cpu, ram, storage, gpu, display FROM Product WHERE id = ? AND deletedAt IS NULL')
      .bind(productId)
      .first<{
        id: string;
        name: string;
        model: string | null;
        series: string | null;
        cpu: string | null;
        ram: string | null;
        storage: string | null;
        gpu: string | null;
        display: string | null;
      }>(),
    db
      .prepare(
        `SELECT g.id, g.name, g.slug, m.customLabel, m.sortOrder
         FROM ProductConfigGroupMember m
         INNER JOIN ProductConfigGroup g ON g.id = m.groupId
         WHERE m.productId = ?
         ORDER BY g.sortOrder ASC, g.name ASC`
      )
      .bind(productId)
      .all<{ id: string; name: string; slug: string; customLabel: string | null; sortOrder: number }>(),
    db
      .prepare(
        `SELECT g.id, g.name, g.slug,
                (SELECT COUNT(*) FROM ProductConfigGroupMember m WHERE m.groupId = g.id) AS memberCount
         FROM ProductConfigGroup g
         ORDER BY g.name ASC`
      )
      .all<{ id: string; name: string; slug: string; memberCount: number }>(),
  ]);

  if (!product) throw new MediaError('Không tìm thấy sản phẩm.', 404);

  const assigned = groupsRes.results || [];
  const customLabel = assigned.find(g => g.customLabel)?.customLabel || null;

  return {
    productId: product.id,
    model: product.model,
    series: product.series,
    autoLabel: formatLinkedConfigLabel({ ...product, customLabel: null }),
    customLabel,
    groupIds: assigned.map(g => g.id),
    groups: assigned,
    availableGroups: (allGroupsRes.results || []).map(g => ({
      id: g.id,
      name: g.name,
      slug: g.slug,
      memberCount: Number(g.memberCount || 0),
    })),
  };
}

export async function setProductGroupMembership(env: MediaEnvironment, productId: string, rawInput: unknown) {
  const parsed = productGroupAssignmentSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new MediaError(parsed.error.issues[0]?.message || 'Dữ liệu liên kết nhóm không hợp lệ.', 400);
  }
  const d = parsed.data;
  const product = await env.DB.prepare('SELECT id FROM Product WHERE id = ? AND deletedAt IS NULL').bind(productId).first<{ id: string }>();
  if (!product) throw new MediaError('Không tìm thấy sản phẩm.', 404);

  const now = new Date().toISOString();
  const uniqueGroupIds = [...new Set(d.groupIds)];
  const statements = [];

  // Update series / model if provided
  if (d.series !== undefined || d.model !== undefined) {
    const sets: string[] = [];
    const binds: unknown[] = [];
    if (d.series !== undefined) {
      sets.push('series = ?');
      binds.push(d.series || null);
    }
    if (d.model !== undefined) {
      sets.push('model = ?');
      binds.push(d.model || null);
    }
    sets.push('updatedAt = CURRENT_TIMESTAMP');
    binds.push(productId);
    statements.push(env.DB.prepare(`UPDATE Product SET ${sets.join(', ')} WHERE id = ?`).bind(...binds));
  }

  statements.push(env.DB.prepare('DELETE FROM ProductConfigGroupMember WHERE productId = ?').bind(productId));
  for (const gid of uniqueGroupIds) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO ProductConfigGroupMember(groupId, productId, customLabel, sortOrder, createdAt)
         VALUES (?, ?, ?, 0, ?)`
      ).bind(gid, productId, d.customLabel || null, now)
    );
  }

  await env.DB.batch(statements);
  await invalidateStorefrontCache();
  return getProductGroupMembership(env.DB, productId);
}

/**
 * Storefront query: fetches all active, publicly visible sibling products across
 * ALL ProductConfigGroups that `productId` belongs to, merged into a single
 * deduplicated list (no tabs).
 */
export async function getLinkedConfigProductsForStorefront(
  db: D1Database,
  productId: string
): Promise<LinkedConfigSiblingRaw[]> {
  const rows = await db
    .prepare(
      `SELECT
         p.id AS productId,
         p.slug,
         p.name,
         p.condition,
         p.price,
         p.originalPrice,
         p.isFlashSale,
         p.stock,
         p.cpu,
         p.ram,
         p.storage,
         p.gpu,
         p.display,
         c.slug AS categorySlug,
         s.published AS studioPublished,
         (SELECT v.id FROM ProductVariant v WHERE v.productId = p.id AND v.status = 'ACTIVE' ORDER BY v.price ASC LIMIT 1) AS primaryVariantId,
         (SELECT v.price FROM ProductVariant v WHERE v.productId = p.id AND v.status = 'ACTIVE' ORDER BY v.price ASC LIMIT 1) AS primaryVariantPrice,
         (SELECT v.originalPrice FROM ProductVariant v WHERE v.productId = p.id AND v.status = 'ACTIVE' ORDER BY v.price ASC LIMIT 1) AS primaryVariantOriginalPrice,
         MIN(m2.sortOrder) AS sortOrder,
         MIN(g.sortOrder) AS minGroupSort,
         MAX(CASE WHEN m2.customLabel IS NOT NULL AND TRIM(m2.customLabel) != '' THEN m2.customLabel ELSE NULL END) AS customLabel
       FROM ProductConfigGroupMember m1
       INNER JOIN ProductConfigGroup g ON g.id = m1.groupId
       INNER JOIN ProductConfigGroupMember m2 ON m2.groupId = m1.groupId
       INNER JOIN Product p ON p.id = m2.productId
       LEFT JOIN Category c ON c.id = p.categoryId
       LEFT JOIN ProductStudio s ON s.productId = p.id
       WHERE m1.productId = ?
         AND p.deletedAt IS NULL
         AND p.status = 'ACTIVE'
         AND (s.productId IS NULL OR (s.published IS NOT NULL AND s.published != ''))
       GROUP BY p.id
       ORDER BY
         CASE WHEN p.stock > 0 THEN 0 ELSE 1 END ASC,
         MIN(m2.sortOrder) ASC,
         p.price ASC,
         p.name ASC`
    )
    .bind(productId)
    .all<{
      productId: string;
      slug: string;
      name: string;
      condition: string;
      price: number;
      originalPrice: number | null;
      isFlashSale: number;
      stock: number;
      cpu: string | null;
      ram: string | null;
      storage: string | null;
      gpu: string | null;
      display: string | null;
      categorySlug: string | null;
      studioPublished: string | null;
      primaryVariantId: string | null;
      primaryVariantPrice: number | null;
      primaryVariantOriginalPrice: number | null;
      sortOrder: number;
      minGroupSort: number;
      customLabel: string | null;
    }>();

  const items = rows.results || [];
  // Only return if there are at least 2 products in the merged group(s)
  if (items.length < 2) return [];

  return items.map(row => {
    let price =
      row.primaryVariantPrice !== null && Number(row.primaryVariantPrice) > 0
        ? Number(row.primaryVariantPrice)
        : Number(row.price || 0);
    let originalPrice =
      row.primaryVariantPrice !== null && Number(row.primaryVariantPrice) > 0
        ? row.primaryVariantOriginalPrice !== null
          ? Number(row.primaryVariantOriginalPrice)
          : null
        : row.originalPrice !== null
        ? Number(row.originalPrice)
        : null;
    let primaryVariantId = row.primaryVariantId || null;
    let condition = row.condition || 'NEW';
    let isFlashSale = Boolean(row.isFlashSale);
    let inStock = Number(row.stock || 0) > 0;
    let template: string | undefined;

    if (row.studioPublished) {
      try {
        const pub = JSON.parse(row.studioPublished);
        if (Array.isArray(pub.variants) && pub.variants.length > 0) {
          const firstVar = pub.variants[0];
          if (typeof firstVar.price === 'number' && firstVar.price > 0) {
            price = firstVar.price;
            originalPrice = firstVar.originalPrice ?? null;
            primaryVariantId = firstVar.id || primaryVariantId;
          }
        } else if (typeof pub.price === 'number' && pub.price > 0) {
          price = pub.price;
          if (pub.originalPrice !== undefined) originalPrice = pub.originalPrice;
        }
        if (pub.condition) condition = pub.condition;
        if (typeof pub.isFlashSale === 'boolean') isFlashSale = pub.isFlashSale;
        if (pub.template) template = pub.template;
        if (pub.availability === 'UNAVAILABLE') inStock = false;
        else if (pub.availability === 'AVAILABLE' || pub.availability === 'PREORDER') {
          if (typeof pub.stock === 'number') inStock = pub.stock > 0;
        }
      } catch {
        // Fallback to Product table columns
      }
    }

    const kind = /phu-kien|linh-kien/.test(row.categorySlug || '') ? 'ACCESSORY' : 'LAPTOP';
    return {
      productId: row.productId,
      primaryVariantId,
      slug: row.slug,
      href: productHref({ slug: row.slug, template, kind }),
      name: row.name,
      label: formatLinkedConfigLabel({
        customLabel: row.customLabel,
        name: row.name,
        cpu: row.cpu,
        ram: row.ram,
        storage: row.storage,
        gpu: row.gpu,
        display: row.display,
      }),
      condition,
      price,
      originalPrice,
      isFlashSale,
      inStock,
      isCurrent: row.productId === productId,
      sortOrder: Number(row.sortOrder || 0),
      minGroupSort: Number(row.minGroupSort || 0),
    };
  });
}

export async function listProductsForGrouping(
  db: D1Database,
  options?: { q?: string; onlyUngrouped?: boolean; brandId?: string; limit?: number }
) {
  const q = (options?.q || '').trim().toLowerCase();
  const brandId = (options?.brandId || '').trim();
  const limit = Math.min(200, Math.max(10, Number(options?.limit || 80)));

  const whereParts = ["p.deletedAt IS NULL", "p.status = 'ACTIVE'"];
  const params: unknown[] = [];

  if (q) {
    whereParts.push('(LOWER(p.name) LIKE ? OR LOWER(COALESCE(p.model, \'\')) LIKE ? OR LOWER(COALESCE(p.series, \'\')) LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (brandId) {
    whereParts.push('p.brandId = ?');
    params.push(brandId);
  }
  if (options?.onlyUngrouped) {
    whereParts.push('NOT EXISTS (SELECT 1 FROM ProductConfigGroupMember m WHERE m.productId = p.id)');
  }

  const res = await db
    .prepare(
      `SELECT p.id, p.name, p.slug, p.model, p.series, p.brand, p.brandId, p.condition, p.price, p.stock,
              p.cpu, p.ram, p.storage, p.gpu, p.display,
              (SELECT COUNT(*) FROM ProductConfigGroupMember m WHERE m.productId = p.id) AS groupCount
       FROM Product p
       WHERE ${whereParts.join(' AND ')}
       ORDER BY p.name ASC
       LIMIT ?`
    )
    .bind(...params, limit)
    .all<{
      id: string;
      name: string;
      slug: string;
      model: string | null;
      series: string | null;
      brand: string | null;
      brandId: string | null;
      condition: string;
      price: number;
      stock: number;
      cpu: string | null;
      ram: string | null;
      storage: string | null;
      gpu: string | null;
      display: string | null;
      groupCount: number;
    }>();

  return (res.results || []).map(row => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    model: row.model,
    series: row.series,
    suggestedSeries: inferStandardSeries(row.name, row.brand),
    brand: row.brand,
    brandId: row.brandId,
    condition: row.condition || 'NEW',
    price: Number(row.price || 0),
    stock: Number(row.stock || 0),
    autoLabel: formatLinkedConfigLabel(row),
    groupCount: Number(row.groupCount || 0),
  }));
}

export async function suggestAutoConfigGroups(db: D1Database) {
  const res = await db
    .prepare(
      `SELECT p.id, p.name, p.model, p.series, p.brand, p.brandId, p.condition, p.price,
              p.cpu, p.ram, p.storage, p.gpu, p.display
       FROM Product p
       WHERE p.deletedAt IS NULL AND p.status = 'ACTIVE'
       ORDER BY p.name ASC`
    )
    .all<{
      id: string;
      name: string;
      model: string | null;
      series: string | null;
      brand: string | null;
      brandId: string | null;
      condition: string;
      price: number;
      cpu: string | null;
      ram: string | null;
      storage: string | null;
      gpu: string | null;
      display: string | null;
    }>();

  const existingGroupsRes = await db
    .prepare('SELECT id, slug, name FROM ProductConfigGroup')
    .all<{ id: string; slug: string; name: string }>();
  const existingSlugs = new Set((existingGroupsRes.results || []).map(g => g.slug));

  const buckets = new Map<
    string,
    {
      name: string;
      slug: string;
      brandId: string | null;
      alreadyExists: boolean;
      products: Array<{ id: string; name: string; condition: string; price: number; autoLabel: string }>;
    }
  >();

  for (const row of res.results || []) {
    const seriesName = (row.series && row.series.trim()) || inferStandardSeries(row.name, row.brand);
    if (!seriesName || seriesName.length < 4) continue;
    const slug = slugifyConfigGroup(seriesName);
    if (!slug) continue;

    let bucket = buckets.get(slug);
    if (!bucket) {
      bucket = {
        name: seriesName,
        slug,
        brandId: row.brandId || null,
        alreadyExists: existingSlugs.has(slug),
        products: [],
      };
      buckets.set(slug, bucket);
    }
    if (!bucket.brandId && row.brandId) bucket.brandId = row.brandId;
    bucket.products.push({
      id: row.id,
      name: row.name,
      condition: row.condition || 'NEW',
      price: Number(row.price || 0),
      autoLabel: formatLinkedConfigLabel(row),
    });
  }

  const suggestions = [...buckets.values()]
    .filter(b => b.products.length >= 2)
    .sort((a, b) => b.products.length - a.products.length || a.name.localeCompare(b.name));

  return {
    totalActiveProducts: (res.results || []).length,
    suggestedGroupCount: suggestions.length,
    suggestedProductCount: suggestions.reduce((sum, g) => sum + g.products.length, 0),
    suggestions,
  };
}

export async function applySuggestedConfigGroups(env: MediaEnvironment, rawInput: unknown) {
  const parsed = applySuggestionsSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new MediaError(parsed.error.issues[0]?.message || 'Danh sách gợi ý không hợp lệ.', 400);
  }
  const { groups, updateSeries } = parsed.data;
  const now = new Date().toISOString();

  const existingRes = await env.DB.prepare('SELECT id, slug FROM ProductConfigGroup').all<{ id: string; slug: string }>();
  const slugToId = new Map<string, string>();
  for (const row of existingRes.results || []) slugToId.set(row.slug, row.id);

  const statements = [];
  let createdGroups = 0;
  let linkedMembers = 0;

  for (const g of groups) {
    const slug = slugifyConfigGroup(g.name);
    if (!slug) continue;
    let groupId = slugToId.get(slug);
    if (!groupId) {
      groupId = `cfg_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      slugToId.set(slug, groupId);
      createdGroups++;
      statements.push(
        env.DB.prepare(
          `INSERT INTO ProductConfigGroup(id, name, slug, brandId, sortOrder, createdAt, updatedAt)
           VALUES (?, ?, ?, ?, 0, ?, ?)`
        ).bind(groupId, g.name, slug, g.brandId || null, now, now)
      );
    }

    for (const pid of new Set(g.productIds)) {
      linkedMembers++;
      statements.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO ProductConfigGroupMember(groupId, productId, sortOrder, createdAt)
           VALUES (?, ?, 0, ?)`
        ).bind(groupId, pid, now)
      );
      if (updateSeries) {
        statements.push(
          env.DB.prepare(`UPDATE Product SET series = ? WHERE id = ? AND (series IS NULL OR TRIM(series) = '')`).bind(
            g.name,
            pid
          )
        );
      }
    }
  }

  // Execute in chunks of 80 statements to stay well within D1 batch limits
  const CHUNK_SIZE = 80;
  for (let i = 0; i < statements.length; i += CHUNK_SIZE) {
    await env.DB.batch(statements.slice(i, i + CHUNK_SIZE));
  }

  await invalidateStorefrontCache();
  return { createdGroups, linkedMembers };
}
