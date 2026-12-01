import { prisma, type PrismaClient } from "@/lib/prisma";
import {catalogBatches} from './catalog-batches';
import { productHref } from '../../lib/product-paths';
import { categoryHref, categoryDescendantIds, type CategoryNode } from '../../lib/category-paths';
import { getProductImageUrl, getPublicMediaUrl } from "@/infra/cloudflare/r2/storage";
import { ACCESSORY_TYPES, getAccessoryTypeBySlug } from "@/config/accessory-taxonomy";
import { normalizeVnd, calculateEffectivePrice, getStorefrontPricingContext, type PriceEvaluationContext } from "./pricing.service";
import { parseRamGb, parseStorageGb, deriveCpuSeries, deriveGpuSeries, parseSpecMetrics } from "./product-studio.service";
import { formatShortWarrantyBadge } from "@/contracts/cms/product-studio";
export { parseRamGb, parseStorageGb, deriveCpuSeries, deriveGpuSeries, parseSpecMetrics };

/**
 * Standardized Homepage & Card Product Data Contract (STORE-05)
 * All fields are sourced from Cloudflare D1 and Cloudflare R2 media metadata.
 */
export interface HomepageProduct {
  href?: string;
  template?: string;
  availability?: string;
  id: string;
  slug: string;
  sku?: string;
  variantId?: string;
  name: string;
  brand?: string;
  category?: string;
  categorySlug?: string;
  model?: string;
  series?: string;
  condition: string; // Stable codes: "NEW", "LIKE_NEW", "USED", "REFURBISHED", "LIQUIDATION"
  rawPrice?: number;
  rawOriginalPrice?: number | null;
  price: number; // Integer VND
  originalPrice?: number | null; // Integer VND
  oldPrice?: number | null;
  discount?: string; // Formatted badge discount string e.g. "-14%"
  isFlashSale?: boolean;
  isOnSale?: boolean;
  saleCampaignId?: string;
  stock: number; // Transitional aggregate inventory
  warranty?: string;
  primaryImage: string | null;
  // Compatibility field for ProductCard component
  image: string | null;
  specs: {
    cpu?: string;
    ram?: string;
    ssd?: string;
    gpu?: string;
    display?: string;
  };
}

export interface ProductDetailVariant {
  id: string;
  sku: string;
  name: string;
  price: number;
  originalPrice: number | null;
  stock: number;
  cpu: string | null;
  gpu: string | null;
  ram: string | null;
  storage: string | null;
  display: string | null;
  image: string | null;
  options?: Record<string, string>;
}

export interface ProductDetailImage {
  id: string;
  r2Key: string;
  url: string;
  isPrimary: boolean;
  sortOrder: number;
  alt: string | null;
  variantId?: string | null;
}

export interface ProductDetailSpecItem {
  label: string;
  value: string;
}

export interface ProductDetailSpecGroup {
  group: string;
  items: ProductDetailSpecItem[];
}

export interface ProductDetailData {
  id: string;
  slug: string;
  canonicalSlug: string;
  name: string;
  brand: string | null;
  brandSlug: string | null;
  brandId: string | null;
  category: string | null;
  categorySlug: string | null;
  categoryId: string;
  model: string | null;
  series: string | null;
  warranty: string | null;
  condition: string;
  conditionLabel: string;
  origin: string | null;

  basePrice: number;
  baseOriginalPrice: number | null;
  baseStock: number;

  selectedVariantId: string | null;
  selectedSku: string | null;
  selectedVariantName: string | null;
  price: number;
  originalPrice: number | null;
  discount?: string;
  isFlashSale?: boolean;
  stock: number;

  specs: {
    cpu: string;
    gpu: string;
    ram: string;
    ssd: string;
    display: string;
    screenSize?: number | null;
    refreshRate?: number | null;
  };
  fullSpecs: ProductDetailSpecGroup[];

  description: string;
  shortDescription: string | null;
  contentHtml: string | null;

  images: ProductDetailImage[];
  primaryImageUrl: string | null;

  variants: ProductDetailVariant[];

  seoTitle: string | null;
  seoDescription: string | null;
}

export interface HomepageCatalogData {
  featured: HomepageProduct[];
  newArrivals: HomepageProduct[];
  gaming: HomepageProduct[];
  ultrabook: HomepageProduct[];
  workstation: HomepageProduct[];
  bestSelling: HomepageProduct[];
  likeNew: HomepageProduct[];
  accessories: HomepageProduct[];
}

export interface CategorySummary {
  href?: string;
  id: string;
  name: string;
  slug: string;
  description: string | null;
  image: string | null;
  parentId: string | null;
  sortOrder: number;
  productCount: number;
  subCategories?: CategorySummary[];
}

export function isAccessoryCategoryNode(c: CategoryNode): boolean {
  return (
    ['linh-kien', 'phu-kien'].includes(c.slug) ||
    c.id === 'cat-phu-kien' ||
    c.id.startsWith('ref-accessory-') ||
    /^(phu-kien|linh-kien)/.test(c.slug)
  );
}

export function getAccessoryCategoryIds(categories: CategoryNode[]): string[] {
  return [
    ...new Set(
      categories
        .filter((c) => isAccessoryCategoryNode(c))
        .flatMap((c) => categoryDescendantIds(c, categories))
    ),
  ];
}

export function categoryProductScope(category: CategoryNode, categories: CategoryNode[]) {
  if (category.slug === 'laptop') {
    const accessories = getAccessoryCategoryIds(categories);
    return { categoryId: { notIn: accessories } };
  }
  if (['laptop-cu', 'laptop-likenew', 'laptop-moi'].includes(category.slug)) {
    const accessories = getAccessoryCategoryIds(categories);
    const condList = category.slug === 'laptop-moi' ? ['NEW'] : ['LIKE_NEW', 'USED', 'REFURBISHED', 'LIQUIDATION'];
    return {
      AND: [
        {
          OR: [
            { condition: category.slug === 'laptop-moi' ? 'NEW' : { in: condList } },
            {
              variants: {
                some: {
                  status: { in: ['ACTIVE', 'active'] },
                  OR: condList.map((c) => ({ options: { contains: `"condition":"${c}"` } })),
                },
              },
            },
          ],
        },
        { categoryId: { notIn: accessories } },
      ],
    };
  }
  return { categoryId: { in: categoryDescendantIds(category, categories) } };
}

export interface BrandSummary {
  id: string;
  name: string;
  slug: string;
  logo: string | null;
  description: string | null;
  productCount: number;
}

export interface CategoryFilterOptions {
  categorySlug?: string;
  brand?: string | string[];
  condition?: string | string[];
  accessoryType?: string | string[];
  type?: string | string[];
  connection?: string | string[];
  power?: string | string[];
  minPrice?: number;
  maxPrice?: number;
  cpu?: string | string[];
  gpu?: string | string[];
  ram?: number | number[];
  storage?: number | number[];
  sort?: "newest" | "price-asc" | "price-desc" | "featured" | "best-selling";
  page?: number;
  limit?: number;
}

export interface FacetOption<T = string> {
  value: T;
  label: string;
  count: number;
}

export interface CategoryFilteredResult {
  category: {
    href?: string;
    id: string;
    name: string;
    slug: string;
    description: string | null;
    image: string | null;
  } | null;
  products: HomepageProduct[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  facets: {
    brands: FacetOption[];
    conditions: FacetOption[];
    accessoryTypes?: FacetOption[];
    connections?: FacetOption[];
    powers?: FacetOption[];
    cpuSeries: FacetOption[];
    gpuSeries: FacetOption[];
    ramOptions: FacetOption<number>[];
    storageOptions: FacetOption<number>[];
    priceRange: { min: number; max: number };
  };
}

export type ProductDbRow = {
  studio?: {published:string|null}|null;
  id: string;
  name: string;
  slug: string;
  description: string;
  shortDescription?: string | null;
  brand?: string | null;
  model?: string | null;
  series?: string | null;
  warranty?: string | null;
  condition: string;
  price: number;
  originalPrice?: number | null;
  images: string;
  stock: number;
  status: string;
  isFlashSale?: boolean | number;
  cpu?: string | null;
  cpuSeries?: string | null;
  gpu?: string | null;
  gpuSeries?: string | null;
  ram?: string | null;
  ramGb?: number | null;
  storage?: string | null;
  storageGb?: number | null;
  display?: string | null;
  specs?: string | null;
  tags?: string | null;
  category?: { id: string; name: string; slug: string } | null;
  brandRel?: { id: string; name: string; slug: string } | null;
  productImages?: Array<{
    id: string;
    r2Key: string;
    url?: string | null;
    isPrimary: boolean;
    sortOrder: number;
    alt?: string | null;
  }>;
  variants?: Array<{
    id: string;
    sku: string;
    name: string;
    price: number;
    originalPrice?: number | null;
    stock?: number;
    cpu?: string | null;
    display?: string | null;
    ram?: string | null;
    storage?: string | null;
    gpu?: string | null;
    condition?: string | null;
    options?: string | null;
  }>;
};

export function normalizeStorageBucket(bucket: number): number {
  if (bucket === 1000) return 1024;
  if (bucket === 2000) return 2048;
  if (bucket === 4000) return 4096;
  return bucket;
}

export function matchesRamBucket(raw: string | null | undefined, targetBuckets?: number[]): boolean {
  if (!targetBuckets || targetBuckets.length === 0) return true;
  const parsed = parseRamGb(raw);
  return parsed !== null && targetBuckets.includes(parsed);
}

export function matchesStorageBucket(raw: string | null | undefined, targetBuckets?: number[]): boolean {
  if (!targetBuckets || targetBuckets.length === 0) return true;
  const parsed = parseStorageGb(raw);
  return parsed !== null && targetBuckets.some((b) => normalizeStorageBucket(b) === parsed);
}

function normalizeGpuToken(val: string): string {
  return val.trim().toLowerCase().replace(/\s+ti\b/g, "ti").replace(/\s+/g, " ");
}

export function matchesCpuFilter(
  cpuText: string | null | undefined,
  fallbackCpuSeries: string | null | undefined,
  cpuFilters?: string[]
): boolean {
  if (!cpuFilters || cpuFilters.length === 0) return true;
  const rawCpu = (cpuText || "").trim();
  const effectiveSeries = (rawCpu ? deriveCpuSeries(rawCpu) : null) ?? (rawCpu ? null : fallbackCpuSeries || null);
  const lowerCpu = rawCpu.toLowerCase();
  const lowerSeries = (effectiveSeries || "").toLowerCase();
  return cpuFilters.some((f) => {
    const target = f.trim().toLowerCase();
    if (!target) return false;
    return lowerSeries === target || lowerCpu.includes(target);
  });
}

export function matchesGpuFilter(
  gpuText: string | null | undefined,
  fallbackGpuSeries: string | null | undefined,
  gpuFilters?: string[]
): boolean {
  if (!gpuFilters || gpuFilters.length === 0) return true;
  const rawGpu = (gpuText || "").trim();
  const effectiveSeries = (rawGpu ? deriveGpuSeries(rawGpu) : null) ?? (rawGpu ? null : fallbackGpuSeries || null);
  const normGpu = normalizeGpuToken(rawGpu);
  const normSeries = normalizeGpuToken(effectiveSeries || "");
  return gpuFilters.some((f) => {
    const target = normalizeGpuToken(f);
    if (!target) return false;
    return normSeries === target || normGpu.includes(target);
  });
}

export function extractVariantCondition(
  v?: { condition?: string | null; options?: string | Record<string, unknown> | null } | null,
  publishedVariant?: { condition?: string | null; options?: Record<string, unknown> | null } | null,
  fallbackCondition?: string | null
): string {
  if (publishedVariant?.condition && typeof publishedVariant.condition === "string") {
    return publishedVariant.condition;
  }
  if (v?.condition && typeof v.condition === "string") {
    return v.condition;
  }
  if (v?.options) {
    if (typeof v.options === "string") {
      try {
        const parsed = JSON.parse(v.options);
        if (parsed && typeof parsed.condition === "string" && parsed.condition) {
          return parsed.condition;
        }
      } catch {}
    } else if (typeof v.options === "object" && typeof v.options.condition === "string" && v.options.condition) {
      return v.options.condition;
    }
  }
  if (publishedVariant?.options && typeof publishedVariant.options.condition === "string" && publishedVariant.options.condition) {
    return publishedVariant.options.condition;
  }
  return fallbackCondition || "NEW";
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parsePublishedSpecMap(published: any, rowSpecs?: string | null): Record<string, string> {
  const map: Record<string, string> = {};
  if (rowSpecs) {
    try {
      const parsed = JSON.parse(rowSpecs);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        Object.assign(map, parsed);
      }
    } catch {}
  }
  if (published && Array.isArray(published.specs)) {
    for (const item of published.specs) {
      if (item && typeof item.key === "string" && typeof item.value === "string" && item.value.trim()) {
        map[item.key] = item.value.trim();
      }
    }
  }
  return map;
}

/**
 * Filters and enriches a product's variants against its published Studio document (if present)
 * so every active variant has authoritative condition, CPU, GPU, RAM, storage, display, and options.
 */
export function enrichPublishedVariants<
  T extends {
    id: string;
    sku: string;
    name: string;
    price: number;
    originalPrice?: number | null;
    stock?: number;
    cpu?: string | null;
    gpu?: string | null;
    ram?: string | null;
    storage?: string | null;
    display?: string | null;
    condition?: string | null;
    options?: string | null;
  }
>(
  variants: T[] | undefined,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  published: any,
  row: {
    condition?: string | null;
    cpu?: string | null;
    gpu?: string | null;
    ram?: string | null;
    storage?: string | null;
    display?: string | null;
    specs?: string | null;
  }
): Array<T & { condition: string; cpu: string | null; gpu: string | null; ram: string | null; storage: string | null; display: string | null }> {
  if (!variants || variants.length === 0) return [];
  const specMap = parsePublishedSpecMap(published, row.specs);
  const pubVariants: Array<{
    id: string;
    sku?: string;
    name?: string;
    condition?: string;
    price?: number;
    originalPrice?: number | null;
    stock?: number;
    availability?: string;
    ram?: string;
    storage?: string;
    gpu?: string;
    options?: Record<string, string>;
  }> | null = published && Array.isArray(published.variants) ? published.variants : null;

  const filtered = variants.filter((v) => {
    if (!pubVariants) return true;
    const pv = pubVariants.find((p) => p.id === v.id || (p.sku && p.sku === v.sku));
    return Boolean(pv && (!pv.availability || ["AVAILABLE", "PREORDER"].includes(pv.availability)));
  });

  return filtered.map((v) => {
    const pv = pubVariants?.find((p) => p.id === v.id || (p.sku && p.sku === v.sku)) || null;
    let parsedOpts: Record<string, string> = {};
    if (v.options) {
      try {
        const p = JSON.parse(v.options);
        if (p && typeof p === "object" && !Array.isArray(p)) parsedOpts = p;
      } catch {}
    }
    const mergedOpts = { ...parsedOpts, ...(pv?.options || {}) };
    const condition = extractVariantCondition(v, pv, published?.condition || row.condition || "NEW");
    const cpu =
      mergedOpts.CPU ||
      mergedOpts.cpu ||
      v.cpu ||
      specMap.CPU ||
      specMap.cpu ||
      row.cpu ||
      null;
    const gpu =
      pv?.gpu ||
      mergedOpts.GPU ||
      mergedOpts.gpu ||
      v.gpu ||
      specMap.GPU ||
      specMap.gpu ||
      specMap.VGA ||
      row.gpu ||
      null;
    const ram =
      pv?.ram ||
      mergedOpts.RAM ||
      mergedOpts.ram ||
      v.ram ||
      specMap.RAM ||
      specMap.ram ||
      row.ram ||
      null;
    const storage =
      pv?.storage ||
      mergedOpts.SSD ||
      mergedOpts["Ổ cứng"] ||
      mergedOpts.storage ||
      v.storage ||
      specMap.SSD ||
      specMap["Ổ cứng"] ||
      specMap.ssd ||
      specMap.Storage ||
      row.storage ||
      null;
    const display =
      mergedOpts["Màn hình"] ||
      mergedOpts.display ||
      v.display ||
      specMap["Màn hình"] ||
      specMap.display ||
      specMap.Screen ||
      row.display ||
      null;
    const optionsJson = JSON.stringify({ ...mergedOpts, condition });
    return {
      ...v,
      sku: pv?.sku || v.sku,
      name: pv?.name || v.name,
      price: pv?.price !== undefined ? Number(pv.price) : v.price,
      originalPrice: pv?.originalPrice !== undefined ? pv.originalPrice : v.originalPrice,
      stock: pv?.stock !== undefined ? Number(pv.stock) : v.stock,
      condition,
      cpu,
      gpu,
      ram,
      storage,
      display,
      options: optionsJson,
    };
  });
}

/**
 * Normalizes RAM search criteria to avoid substring collision (e.g. 16GB matching 116GB).
 */
export function buildRamClauses(ramInput: number | number[]) {
  const ramList = Array.isArray(ramInput) ? ramInput : [ramInput];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const clauses: any[] = [];
  for (const r of ramList) {
    clauses.push(
      { ram: { startsWith: `${r}GB` } },
      { ram: { startsWith: `${r} GB` } },
      { ram: { contains: ` ${r}GB` } },
      { ram: { contains: ` ${r} GB` } },
      { ram: { equals: `${r}GB` } },
      { ram: { equals: `${r}` } }
    );
  }
  return clauses;
}

/**
 * Normalizes Storage search criteria (e.g. 1024GB matching 1TB, 1024GB, 1000GB).
 */
export function buildStorageClauses(storageInput: number | number[]) {
  const storageList = Array.isArray(storageInput) ? storageInput : [storageInput];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const clauses: any[] = [];
  for (const rawS of storageList) {
    const s = normalizeStorageBucket(rawS);
    if (s >= 1024) {
      const tb = s / 1024;
      clauses.push(
        { storage: { startsWith: `${tb}TB` } },
        { storage: { startsWith: `${tb} TB` } },
        { storage: { contains: ` ${tb}TB` } },
        { storage: { contains: ` ${tb} TB` } },
        { storage: { equals: `${tb}TB` } },
        { storage: { startsWith: `${s}GB` } },
        { storage: { startsWith: `${s} GB` } },
        { storage: { contains: ` ${s}GB` } },
        { storage: { contains: ` ${s} GB` } },
        { storage: { equals: `${s}GB` } }
      );
      if (s === 1024) {
        clauses.push(
          { storage: { startsWith: "1000GB" } },
          { storage: { startsWith: "1000 GB" } },
          { storage: { contains: " 1000GB" } },
          { storage: { contains: " 1000 GB" } },
          { storage: { equals: "1000GB" } }
        );
      }
    } else {
      clauses.push(
        { storage: { startsWith: `${s}GB` } },
        { storage: { startsWith: `${s} GB` } },
        { storage: { contains: ` ${s}GB` } },
        { storage: { contains: ` ${s} GB` } },
        { storage: { equals: `${s}GB` } },
        { storage: { equals: `${s}` } }
      );
    }
  }
  return clauses;
}

export interface ActiveFilterContext {
  cpu?: string[];
  gpu?: string[];
  minPrice?: number;
  maxPrice?: number;
  ram?: number[];
  storage?: number[];
  condition?: string[];
  connection?: string[];
  power?: string[];
}

/**
 * Normalizes D1 database product record into the standard HomepageProduct data contract.
 * When an active filter is provided, dynamically resolves the lowest priced variant that matches
 * the filter criteria so that card prices and specs remain 100% faithful to customer intent.
 */
export function mapD1ProductToHomepageProduct(
  row: ProductDbRow,
  activeFilter?: ActiveFilterContext,
  pricingContext?: PriceEvaluationContext | null,
  at: Date = new Date()
): HomepageProduct & { matchesFilter: boolean } {
  const published = row.studio?.published ? JSON.parse(row.studio.published) : null;
  const effectiveVariantPrice = (v: NonNullable<ProductDbRow["variants"]>[number]) =>
    calculateEffectivePrice(
      v.price,
      v.originalPrice ?? null,
      Boolean(row.isFlashSale),
      true,
      pricingContext,
      at,
      {
        productId: row.id,
        variantId: v.id,
        isVariant: true,
        variantOriginalPrice: v.originalPrice ?? null,
      }
    ).effectivePrice;

  const originalVariantCount = (row.variants?.length || 0) + (published?.variants?.length || 0);
  const enrichedVariants = enrichPublishedVariants(row.variants, published, row).sort(
    (a, b) => effectiveVariantPrice(a) - effectiveVariantPrice(b) || a.id.localeCompare(b.id)
  );
  row = { ...row, variants: enrichedVariants };

  // 1. Resolve primary image from ProductImage table (metadata for Cloudflare R2)
  let resolvedImage: string | null = null;

  if (row.productImages && row.productImages.length > 0) {
    // Priority order: 1) isPrimary = true, 2) lowest sortOrder
    const sortedImages = [...row.productImages].sort((a, b) => {
      if (a.isPrimary && !b.isPrimary) return -1;
      if (!a.isPrimary && b.isPrimary) return 1;
      return a.sortOrder - b.sortOrder;
    });

    const chosen = sortedImages[0];
    resolvedImage = getProductImageUrl(chosen?.r2Key, chosen?.url);
  }

  // Fallback to legacy Product.images JSON field only if no ProductImage relation found
  if (!resolvedImage && row.images) {
    try {
      const parsed = JSON.parse(row.images);
      const first = Array.isArray(parsed) ? parsed[0] : row.images;
      if (typeof first === "string" && (first.startsWith("http://") || first.startsWith("https://") || first.startsWith("/"))) {
        resolvedImage = first;
      }
    } catch {
      if (typeof row.images === "string" && (row.images.startsWith("http://") || row.images.startsWith("https://"))) {
        resolvedImage = row.images;
      }
    }
  }

  // 2. Resolve specs from normalized columns & published Studio specs
  const specsObj = parsePublishedSpecMap(published, row.specs);

  // Resolve matching variant based on active filter context (strict single-variant multi-attribute alignment)
  let chosenVariant = enrichedVariants.length > 0 ? enrichedVariants[0] : undefined;
  let matchesFilter = !originalVariantCount || enrichedVariants.length > 0;

  const checkSingleCandidate = (v: {
    price: number;
    cpu?: string | null;
    gpu?: string | null;
    ram?: string | null;
    storage?: string | null;
    condition?: string | null;
    options?: string | null;
  }) => {
    if (!activeFilter) return true;
    if (activeFilter.cpu?.length && !matchesCpuFilter(v.cpu, row.cpuSeries, activeFilter.cpu)) return false;
    if (activeFilter.gpu?.length && !matchesGpuFilter(v.gpu, row.gpuSeries, activeFilter.gpu)) return false;
    if (activeFilter.minPrice !== undefined && v.price < activeFilter.minPrice) return false;
    if (activeFilter.maxPrice !== undefined && v.price > activeFilter.maxPrice) return false;
    if (activeFilter.ram?.length && !matchesRamBucket(v.ram, activeFilter.ram)) return false;
    if (activeFilter.storage?.length && !matchesStorageBucket(v.storage, activeFilter.storage)) return false;
    if (activeFilter.condition?.length) {
      const vCond = extractVariantCondition(v, null, published?.condition || row.condition || "NEW");
      if (!activeFilter.condition.includes(vCond)) return false;
    }
    if (activeFilter.connection?.length) {
      const opts = v.options || row.specs || "";
      const matchesConn = activeFilter.connection.some((conn) => opts.includes(conn));
      if (!matchesConn) return false;
    }
    if (activeFilter.power?.length) {
      const opts = v.options || row.specs || "";
      const matchesPow = activeFilter.power.some((pow) => opts.includes(pow));
      if (!matchesPow) return false;
    }
    return true;
  };

  if (activeFilter) {
    if (enrichedVariants.length > 0) {
      const matched = enrichedVariants.find((v) =>
        checkSingleCandidate({
          ...v,
          price: effectiveVariantPrice(v),
        })
      );
      if (matched) {
        chosenVariant = matched;
      } else {
        matchesFilter = false;
      }
    } else if (originalVariantCount === 0) {
      const baseEffPrice = calculateEffectivePrice(
        normalizeVnd(row.price),
        row.originalPrice !== null && row.originalPrice !== undefined ? normalizeVnd(row.originalPrice) : null,
        Boolean(row.isFlashSale),
        true,
        pricingContext,
        at,
        { productId: row.id, isVariant: false }
      ).effectivePrice;
      matchesFilter = checkSingleCandidate({
        price: baseEffPrice,
        cpu: specsObj.CPU || specsObj.cpu || row.cpu,
        gpu: specsObj.GPU || specsObj.gpu || specsObj.VGA || row.gpu,
        ram: specsObj.RAM || specsObj.ram || row.ram,
        storage: specsObj.SSD || specsObj["Ổ cứng"] || specsObj.ssd || specsObj.Storage || row.storage,
        condition: published?.condition || row.condition || "NEW",
        options: row.specs,
      });
    } else {
      matchesFilter = false;
    }
  }

  const cpu = chosenVariant?.cpu || specsObj.CPU || specsObj.cpu || row.cpu || "";
  const ram = chosenVariant?.ram || specsObj.RAM || specsObj.ram || row.ram || "";
  const ssd = chosenVariant?.storage || specsObj.SSD || specsObj["Ổ cứng"] || specsObj.ssd || specsObj.Storage || row.storage || "";
  const gpu = chosenVariant?.gpu || specsObj.GPU || specsObj.gpu || specsObj.VGA || row.gpu || "";
  const display = chosenVariant?.display || specsObj["Màn hình"] || specsObj.display || specsObj.Screen || row.display || "";
  const effectiveCondition = chosenVariant
    ? extractVariantCondition(chosenVariant, null, published?.condition || row.condition || "NEW")
    : (published?.condition || row.condition || "NEW");

  // 3. Integer money values (VND integer number faithful to chosen variant)
  const isVariant = Boolean(chosenVariant);
  const rawPrice = chosenVariant ? normalizeVnd(chosenVariant.price) : normalizeVnd(row.price);
  const rawOriginalPrice = isVariant
    ? (chosenVariant?.originalPrice !== null && chosenVariant?.originalPrice !== undefined ? normalizeVnd(chosenVariant.originalPrice) : null)
    : (row.originalPrice !== null && row.originalPrice !== undefined ? normalizeVnd(row.originalPrice) : null);

  const resolved = calculateEffectivePrice(
    rawPrice,
    rawOriginalPrice,
    Boolean(row.isFlashSale),
    true,
    pricingContext,
    at,
    {
      productId: row.id,
      variantId: chosenVariant?.id,
      isVariant,
      variantOriginalPrice: rawOriginalPrice,
    }
  );

  // 4. Normalized brand and category relations
  const brandName = row.brandRel?.name || row.brand || undefined;
  const categoryName = row.category?.name || undefined;
  const categorySlug = row.category?.slug || undefined;

  return {
    id: row.id,
    matchesFilter,
    template: published?.template,
    href: productHref({ slug: row.slug, template: published?.template, kind: /phu-kien|linh-kien|chuot|ban-phim/.test(categorySlug || '') ? 'ACCESSORY' : 'LAPTOP' }),
    availability: published?.availability === 'CONTACT' ? 'CONTACT' : originalVariantCount && !enrichedVariants.length ? 'UNAVAILABLE' : published?.availability || 'AVAILABLE',
    slug: row.slug,
    sku: chosenVariant?.sku,
    variantId: chosenVariant?.id,
    name: row.name,
    brand: brandName,
    category: categoryName,
    categorySlug,
    model: row.model || undefined,
    series: row.series || undefined,
    condition: effectiveCondition,
    rawPrice,
    rawOriginalPrice,
    price: resolved.effectivePrice,
    originalPrice: resolved.compareAtPrice,
    oldPrice: resolved.compareAtPrice,
    discount: resolved.discountPercent ? `-${resolved.discountPercent}%` : undefined,
    isFlashSale: Boolean(row.isFlashSale),
    isOnSale: resolved.isOnSale,
    saleCampaignId: resolved.campaign?.id,
    stock: typeof chosenVariant?.stock === "number" ? chosenVariant.stock : (typeof published?.stock === "number" ? published.stock : (typeof row.stock === "number" ? row.stock : 0)),
    warranty: formatShortWarrantyBadge(
      published?.warrantyType,
      published?.warrantyMonths,
      row.warranty || published?.warranties?.find((w: { recommended?: boolean }) => w.recommended)?.name || published?.warranties?.[0]?.name || null,
      effectiveCondition
    ),
    primaryImage: resolvedImage,
    image: resolvedImage,
    specs: {
      cpu,
      ram,
      ssd,
      gpu,
      display,
    },
  };
}

const defaultInclude = {
  studio: {select:{published:true}},
  category: {
    select: { id: true, name: true, slug: true },
  },
  brandRel: {
    select: { id: true, name: true, slug: true },
  },
  productImages: {
    orderBy: [
      { isPrimary: "desc" as const },
      { sortOrder: "asc" as const },
    ],
  },
  variants: {
    where: { status: { in: ["ACTIVE", "active"] } },
    select: { id: true, sku: true, name: true, price: true, originalPrice: true, stock: true, cpu: true, display: true, ram: true, storage: true, gpu: true, options: true },
    orderBy: { price: "asc" as const },
  },
};

function isPrismaClient(val: unknown): val is PrismaClient {
  return Boolean(val && typeof val === "object" && typeof (val as PrismaClient).product?.findMany === "function");
}

function resolveClientAndPricing(
  clientOrContext?: PrismaClient | PriceEvaluationContext | null,
  contextOrAt?: PriceEvaluationContext | Date | null,
  maybeAt?: Date
): {
  client: PrismaClient;
  pricingContext?: PriceEvaluationContext | null;
  at: Date;
} {
  if (isPrismaClient(clientOrContext)) {
    return {
      client: clientOrContext,
      pricingContext: (contextOrAt instanceof Date ? undefined : contextOrAt) as PriceEvaluationContext | null | undefined,
      at: (contextOrAt instanceof Date ? contextOrAt : (maybeAt instanceof Date ? maybeAt : new Date())),
    };
  }

  return {
    client: prisma,
    pricingContext: (clientOrContext as PriceEvaluationContext | null | undefined),
    at: (contextOrAt instanceof Date ? contextOrAt : (maybeAt instanceof Date ? maybeAt : new Date())),
  };
}

/**
 * Fetches featured products directly from D1.
 */
export async function getFeaturedProducts(
  limit = 10,
  clientOrContext?: PrismaClient | PriceEvaluationContext | null,
  contextOrAt?: PriceEvaluationContext | Date | null,
  maybeAt: Date = new Date()
): Promise<HomepageProduct[]> {
  const { client, pricingContext, at } = resolveClientAndPricing(clientOrContext, contextOrAt, maybeAt);
  try {
    const context = pricingContext ?? (await getStorefrontPricingContext(undefined, at));
    const rows = await client.product.findMany({
      where: {
        status: { in: ["ACTIVE", "active"] },
        deletedAt: null, NOT: { studio: { is: { published: null } } },
        isFeatured: true,
      },
      include: defaultInclude,
      orderBy: { createdAt: "desc" },
      take: limit,
    });
    return rows.map((r) => mapD1ProductToHomepageProduct(r as unknown as ProductDbRow, undefined, context, at));
  } catch (error) {
    console.error("[CatalogService] Failed to query featured products from D1:", error);
    throw error;
  }
}

/**
 * Fetches new arrival products directly from D1.
 */
export async function getNewArrivals(
  limit = 10,
  clientOrContext?: PrismaClient | PriceEvaluationContext | null,
  contextOrAt?: PriceEvaluationContext | Date | null,
  maybeAt: Date = new Date()
): Promise<HomepageProduct[]> {
  const { client, pricingContext, at } = resolveClientAndPricing(clientOrContext, contextOrAt, maybeAt);
  try {
    const [context, categories] = await Promise.all([
      pricingContext ?? getStorefrontPricingContext(undefined, at),
      client.category.findMany({ select: { id: true, slug: true, parentId: true } }),
    ]);
    const accessories = getAccessoryCategoryIds(categories);
    const rows = await client.product.findMany({
      where: {
        status: { in: ["ACTIVE", "active"] },
        deletedAt: null, NOT: { studio: { is: { published: null } } },
        isNewArrival: true,
        categoryId: { notIn: accessories },
      },
      include: defaultInclude,
      orderBy: { createdAt: "desc" },
      take: limit,
    });
    return rows
      .map((r) => mapD1ProductToHomepageProduct(r as unknown as ProductDbRow, undefined, context, at))
      .filter((p) => p.template !== "ACCESSORY" && !p.href?.startsWith("/phu-kien/"));
  } catch (error) {
    console.error("[CatalogService] Failed to query new arrivals from D1:", error);
    throw error;
  }
}

/**
 * Fetches flash sale products directly from D1.
 */
export async function getFlashSaleProducts(
  limit = 10,
  clientOrContext?: PrismaClient | PriceEvaluationContext | null,
  contextOrAt?: PriceEvaluationContext | Date | null,
  maybeAt: Date = new Date()
): Promise<HomepageProduct[]> {
  const { client, pricingContext, at } = resolveClientAndPricing(clientOrContext, contextOrAt, maybeAt);
  try {
    const context = pricingContext ?? (await getStorefrontPricingContext(undefined, at));
    const rows = await client.product.findMany({
      where: {
        status: { in: ["ACTIVE", "active"] },
        deletedAt: null, NOT: { studio: { is: { published: null } } },
        isFlashSale: true,
      },
      include: defaultInclude,
      orderBy: { createdAt: "desc" },
      take: limit,
    });
    return rows.map((r) => mapD1ProductToHomepageProduct(r as unknown as ProductDbRow, undefined, context, at));
  } catch (error) {
    console.error("[CatalogService] Failed to query flash sale products from D1:", error);
    throw error;
  }
}

/**
 * Fetches products in a specific category by category slug directly from D1.
 */
export async function getCategoryProducts(
  categorySlug: string,
  limit = 10,
  clientOrContext?: PrismaClient | PriceEvaluationContext | null,
  contextOrAt?: PriceEvaluationContext | Date | null,
  maybeAt: Date = new Date()
): Promise<HomepageProduct[]> {
  const { client, pricingContext, at } = resolveClientAndPricing(clientOrContext, contextOrAt, maybeAt);
  try {
    const context = pricingContext ?? (await getStorefrontPricingContext(undefined, at));
    const categories = await getActiveCategories(client);
    const category = categories.find(c => c.slug === categorySlug);
    if (!category) return [];
    const implicitCond =
      category.slug === "laptop-moi"
        ? ["NEW"]
        : ["laptop-cu", "laptop-likenew"].includes(category.slug)
          ? ["LIKE_NEW", "USED", "REFURBISHED", "LIQUIDATION"]
          : undefined;
    const rows = implicitCond
      ? await catalogBatches((skip, take) =>
          client.product.findMany({
            where: {
              status: { in: ["ACTIVE", "active"] },
              deletedAt: null,
              NOT: { studio: { is: { published: null } } },
              ...categoryProductScope(category, categories),
            },
            include: defaultInclude,
            orderBy: [{ createdAt: "desc" }, { id: "asc" }],
            skip,
            take,
          })
        )
      : await client.product.findMany({
          where: {
            status: { in: ["ACTIVE", "active"] },
            deletedAt: null,
            NOT: { studio: { is: { published: null } } },
            ...categoryProductScope(category, categories),
          },
          include: defaultInclude,
          orderBy: { createdAt: "desc" },
          take: limit,
        });
    return rows
      .map((r) =>
        mapD1ProductToHomepageProduct(
          r as unknown as ProductDbRow,
          implicitCond ? { condition: implicitCond } : undefined,
          context,
          at
        )
      )
      .filter((p) => p.matchesFilter)
      .slice(0, limit);
  } catch (error) {
    console.error(`[CatalogService] Failed to query products for category '${categorySlug}' from D1:`, error);
    throw error;
  }
}

/**
 * Fetches like-new and certified used laptop products directly from D1.
 */
export async function getLikeNewProducts(
  limit = 10,
  clientOrContext?: PrismaClient | PriceEvaluationContext | null,
  contextOrAt?: PriceEvaluationContext | Date | null,
  maybeAt: Date = new Date()
): Promise<HomepageProduct[]> {
  const { client, pricingContext, at } = resolveClientAndPricing(clientOrContext, contextOrAt, maybeAt);
  try {
    const [context, categories] = await Promise.all([
      pricingContext ?? getStorefrontPricingContext(undefined, at),
      client.category.findMany({ select: { id: true, slug: true, parentId: true } }),
    ]);
    const accessories = getAccessoryCategoryIds(categories);
    const usedConds = ["LIKE_NEW", "USED", "REFURBISHED", "LIQUIDATION"];
    const rows = await catalogBatches((skip, take) =>
      client.product.findMany({
        where: {
          status: { in: ["ACTIVE", "active"] },
          deletedAt: null,
          NOT: { studio: { is: { published: null } } },
          categoryId: { notIn: accessories },
          OR: [
            { condition: { in: usedConds } },
            {
              variants: {
                some: {
                  status: { in: ["ACTIVE", "active"] },
                  OR: usedConds.map((c) => ({ options: { contains: `"condition":"${c}"` } })),
                },
              },
            },
          ],
        },
        include: defaultInclude,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip,
        take,
      })
    );
    return rows
      .map((r) => mapD1ProductToHomepageProduct(r as unknown as ProductDbRow, { condition: usedConds }, context, at))
      .filter((p) => p.matchesFilter && p.template !== "ACCESSORY" && !p.href?.startsWith("/phu-kien/"))
      .slice(0, limit);
  } catch (error) {
    console.error("[CatalogService] Failed to query like-new products from D1:", error);
    throw error;
  }
}

/**
 * Fetches best-selling products directly from D1.
 */
export async function getBestSellingProducts(
  limit = 10,
  clientOrContext?: PrismaClient | PriceEvaluationContext | null,
  contextOrAt?: PriceEvaluationContext | Date | null,
  maybeAt: Date = new Date()
): Promise<HomepageProduct[]> {
  const { client, pricingContext, at } = resolveClientAndPricing(clientOrContext, contextOrAt, maybeAt);
  try {
    const context = pricingContext ?? (await getStorefrontPricingContext(undefined, at));
    const rows = await client.product.findMany({
      where: {
        status: { in: ["ACTIVE", "active"] },
        deletedAt: null, NOT: { studio: { is: { published: null } } },
        isBestSeller: true,
      },
      include: defaultInclude,
      orderBy: { createdAt: "desc" },
      take: limit,
    });
    return rows.map((r) => mapD1ProductToHomepageProduct(r as unknown as ProductDbRow, undefined, context, at));
  } catch (error) {
    console.error("[CatalogService] Failed to query best-selling products from D1:", error);
    throw error;
  }
}

/**
 * Parallel optimized retrieval for all Homepage sections to avoid waterfall requests.
 */
export async function getHomepageCatalog(
  clientOrContext?: PrismaClient | PriceEvaluationContext | null,
  contextOrAt?: PriceEvaluationContext | Date | null,
  maybeAt: Date = new Date()
): Promise<HomepageCatalogData> {
  const { client, pricingContext, at } = resolveClientAndPricing(clientOrContext, contextOrAt, maybeAt);
  try {
    const context = pricingContext ?? (await getStorefrontPricingContext(undefined, at));
    const [
      featured,
      newArrivals,
      gaming,
      ultrabook,
      workstation,
      bestSelling,
      likeNew,
      accessories,
    ] = await Promise.all([
      getFeaturedProducts(10, client, context, at),
      getNewArrivals(10, client, context, at),
      getCategoryProducts("laptop-gaming", 10, client, context, at),
      getCategoryProducts("laptop-van-phong", 10, client, context, at),
      getCategoryProducts("laptop-workstation", 10, client, context, at),
      getBestSellingProducts(10, client, context, at),
      getLikeNewProducts(10, client, context, at),
      getCategoryProducts("phu-kien", 10, client, context, at),
    ]);

    return {
      featured,
      newArrivals,
      gaming,
      ultrabook,
      workstation,
      bestSelling,
      likeNew,
      accessories,
    };
  } catch (error) {
    console.error("[CatalogService] Failed to retrieve homepage catalog from D1:", error);
    throw error;
  }
}

/**
 * Fetches all active categories ordered by sortOrder.
 */
export async function getActiveCategories(client: PrismaClient = prisma): Promise<CategorySummary[]> {
  try {
    const rows = await client.category.findMany({
      where: { status: "ACTIVE" },
      orderBy: { sortOrder: "asc" },
      include: {
        _count: {
          select: {
            products: {
              where: { status: { in: ["ACTIVE", "active"] } },
            },
          },
        },
      },
    });

    return rows.map((cat) => ({
      id: cat.id,
      name: cat.name,
      slug: cat.slug,
      description: cat.description,
      image: cat.image,
      parentId: cat.parentId,
      sortOrder: cat.sortOrder,
      productCount: cat._count.products,
      href: categoryHref(cat, rows),
    }));
  } catch (error) {
    console.error("[CatalogService] Failed to query active categories from D1:", error);
    throw error;
  }
}

/**
 * Fetches single category by slug with product count.
 */
export async function getCategoryBySlug(slug: string, client: PrismaClient = prisma): Promise<CategorySummary | null> {
  try {
    const cat = await client.category.findFirst({
      where: { slug, status: "ACTIVE" },
      include: {
        _count: {
          select: {
            products: {
              where: { status: { in: ["ACTIVE", "active"] } },
            },
          },
        },
      },
    });

    if (!cat) return null;

    return {
      id: cat.id,
      name: cat.name,
      slug: cat.slug,
      description: cat.description,
      image: cat.image,
      parentId: cat.parentId,
      sortOrder: cat.sortOrder,
      productCount: cat._count.products,
    };
  } catch (error) {
    console.error(`[CatalogService] Failed to query category by slug '${slug}' from D1:`, error);
    throw error;
  }
}

/**
 * Fetches all active brands ordered alphabetically with product count.
 */
export async function getActiveBrands(client: PrismaClient = prisma): Promise<BrandSummary[]> {
  try {
    const rows = await client.brand.findMany({
      where: { status: "ACTIVE" },
      orderBy: { name: "asc" },
      include: {
        _count: {
          select: {
            products: {
              where: { status: { in: ["ACTIVE", "active"] } },
            },
          },
        },
      },
    });

    return rows.map((brand) => ({
      id: brand.id,
      name: brand.name,
      slug: brand.slug,
      logo: brand.logo,
      description: brand.description,
      productCount: brand._count.products,
    }));
  } catch (error) {
    console.error("[CatalogService] Failed to query active brands from D1:", error);
    throw error;
  }
}

const conditionDisplayLabels: Record<string, string> = {
  NEW: "Mới 100%",
  LIKE_NEW: "Like New (99%)",
  USED: "Đã qua sử dụng",
  REFURBISHED: "Refurbished",
  LIQUIDATION: "Hàng thanh lý",
};

/**
 * Executes server-side filtering, sorting, pagination, and facet aggregation for Category listings.
 * 100% Cloudflare D1 native without JavaScript array mock fallback.
 */
export async function getCategoryFilteredProducts(
  options: CategoryFilterOptions,
  client: PrismaClient = prisma,
  pricingContext?: PriceEvaluationContext | null,
  at: Date = new Date()
): Promise<CategoryFilteredResult> {
  try {
    const context = pricingContext ?? (await getStorefrontPricingContext(undefined, at));
    // 1. Resolve category if slug is provided
    let category: CategorySummary | null = null;
    const effectiveSlug = options.categorySlug || (options as { slug?: string }).slug;
    if (effectiveSlug) {
      category = await getCategoryBySlug(effectiveSlug, client);
      if (!category) {
        return {
          category: null,
          products: [],
          totalCount: 0,
          page: options.page || 1,
          pageSize: options.limit || 12,
          totalPages: 0,
          facets: {
            brands: [],
            conditions: [],
            cpuSeries: [],
            gpuSeries: [],
            ramOptions: [],
            storageOptions: [],
            priceRange: { min: 0, max: 0 },
          },
        };
      }
    }

    // 2. Build parameterized Prisma where clause for D1
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const where: any = {
      deletedAt: null, NOT: { studio: { is: { published: null } } },
      status: { in: ["ACTIVE", "active"] },
    };

    if (category) {
      const categories = await getActiveCategories(client);
      category.href = categoryHref(category, categories);
      Object.assign(where, categoryProductScope(category,categories));
    }

    const categoryWhere = structuredClone(where);

    // Brand filter
    const brandList = options.brand
      ? (Array.isArray(options.brand) ? options.brand : [options.brand]).filter(Boolean)
      : [];
    if (brandList.length > 0) {
      const brandClauses = [
        { brandRel: { slug: { in: brandList } } },
        { brand: { in: brandList } },
      ];
      if (where.OR) {
        where.AND = [
          ...(where.AND || []),
          { OR: brandClauses },
        ];
      } else {
        where.OR = brandClauses;
      }
    }

    // Condition filter (stable codes: NEW, LIKE_NEW, USED, ...)
    const conditionList = options.condition
      ? (Array.isArray(options.condition) ? options.condition : [options.condition]).filter(Boolean)
      : [];

    // Accessory Subtype Filter (for linh-kien or general accessory taxonomy)
    const rawType = options.accessoryType || options.type;
    const typeList = rawType
      ? (Array.isArray(rawType) ? rawType : [rawType]).filter(Boolean)
      : [];

    if (typeList.length > 0) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const typeClauses: any[] = [];
      for (const tSlug of typeList) {
        const typeItem = getAccessoryTypeBySlug(tSlug);
        if (typeItem) {
          typeClauses.push({ tags: { contains: typeItem.slug } });
          typeClauses.push({ series: { contains: typeItem.slug } });
          typeClauses.push({ model: { contains: typeItem.slug } });
          for (const kw of typeItem.keywords) {
            typeClauses.push({ name: { contains: kw } });
            typeClauses.push({ slug: { contains: kw } });
          }
        } else {
          typeClauses.push({ tags: { contains: tSlug } });
          typeClauses.push({ series: { contains: tSlug } });
          typeClauses.push({ name: { contains: tSlug } });
          typeClauses.push({ slug: { contains: tSlug } });
        }
      }

      if (typeClauses.length > 0) {
        if (where.OR) {
          where.AND = [...(where.AND || []), { OR: typeClauses }];
        } else {
          where.OR = typeClauses;
        }
      }
    }

    // Specs, variant & price atomic matching
    const ramList = options.ram
      ? (Array.isArray(options.ram) ? options.ram : [options.ram]).map(Number).filter((n) => !isNaN(n))
      : [];
    const storageList = options.storage
      ? (Array.isArray(options.storage) ? options.storage : [options.storage]).map(Number).filter((n) => !isNaN(n))
      : [];
    const cpuList = options.cpu
      ? (Array.isArray(options.cpu) ? options.cpu : [options.cpu]).filter(Boolean)
      : [];
    const gpuList = options.gpu
      ? (Array.isArray(options.gpu) ? options.gpu : [options.gpu]).filter(Boolean)
      : [];
    const connectionList = options.connection
      ? (Array.isArray(options.connection) ? options.connection : [options.connection]).filter(Boolean)
      : [];
    const powerList = options.power
      ? (Array.isArray(options.power) ? options.power : [options.power]).filter(Boolean)
      : [];

    const hasPriceFilter = options.minPrice !== undefined || options.maxPrice !== undefined;

    // 3. Sorting configuration with stable secondary tie-breaker
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let orderBy: any = [{ createdAt: "desc" }, { id: "asc" }];
    if (options.sort === "price-asc") {
      orderBy = [{ price: "asc" }, { id: "asc" }];
    } else if (options.sort === "price-desc") {
      orderBy = [{ price: "desc" }, { id: "asc" }];
    } else if (options.sort === "featured") {
      orderBy = [{ isFeatured: "desc" }, { createdAt: "desc" }, { id: "asc" }];
    } else if (options.sort === "best-selling") {
      orderBy = [{ isBestSeller: "desc" }, { createdAt: "desc" }, { id: "asc" }];
    }

    // 4. Pagination
    const page = Math.max(1, Number(options.page) || 1);
    const pageSize = Math.max(1, Math.min(50, Number(options.limit) || 12));
    const skip = (page - 1) * pageSize;

    // 5. Parallel D1 retrieval for count, paged rows, and category facets.
    // When `where` and `categoryWhere` are identical (no extra brand/type filter), fetch once instead of twice!
    const sameCategoryPool = JSON.stringify(where) === JSON.stringify(categoryWhere);
    const rowsPromise = catalogBatches((skip, take) =>
      client.product.findMany({
        where,
        include: defaultInclude,
        orderBy,
        skip,
        take,
      }),
    );
    const [rows, facetPool] = sameCategoryPool
      ? await rowsPromise.then((r) => [r, r] as const)
      : await Promise.all([
          rowsPromise,
          catalogBatches((skip, take) =>
            client.product.findMany({
              skip,
              take,
              orderBy: { id: "asc" },
              where: categoryWhere,
              select: {
                id: true,
                name: true,
                slug: true,
                tags: true,
                series: true,
                brand: true,
                brandRel: { select: { id: true, name: true, slug: true } },
                condition: true,
                cpu: true,
                cpuSeries: true,
                gpu: true,
                gpuSeries: true,
                ram: true,
                ramGb: true,
                storage: true,
                storageGb: true,
                display: true,
                price: true,
                originalPrice: true,
                isFlashSale: true,
                specs: true,
                studio: { select: { published: true } },
                variants: {
                  where: { status: { in: ["ACTIVE", "active"] } },
                  select: {
                    id: true,
                    sku: true,
                    name: true,
                    price: true,
                    originalPrice: true,
                    stock: true,
                    cpu: true,
                    gpu: true,
                    ram: true,
                    storage: true,
                    display: true,
                    options: true,
                  },
                },
              },
            }),
          ),
        ]);

    const implicitCategoryConds =
      category?.slug === "laptop-moi"
        ? ["NEW"]
        : category?.slug && ["laptop-cu", "laptop-likenew"].includes(category.slug)
          ? ["LIKE_NEW", "USED", "REFURBISHED", "LIQUIDATION"]
          : [];

    // 6. Aggregate facet options from the category's active published catalog
    const brandMap = new Map<string, { id: string; name: string; slug: string; count: number }>();
    const conditionMap = new Map<string, number>();
    const cpuMap = new Map<string, number>();
    const gpuMap = new Map<string, number>();
    const ramMap = new Map<number, number>();
    const storageMap = new Map<number, number>();
    const connectionMap = new Map<string, number>();
    const powerMap = new Map<string, number>();
    let minPrice = Infinity;
    let maxPrice = 0;

    for (const p of facetPool) {
      const published = p.studio?.published ? JSON.parse(p.studio.published) : null;
      const specMap = parsePublishedSpecMap(published, p.specs);
      const originalVarCount = (p.variants?.length || 0) + (published?.variants?.length || 0);
      let activeVariants = enrichPublishedVariants(p.variants, published, p);
      if (implicitCategoryConds.length > 0 && activeVariants.length > 0) {
        activeVariants = activeVariants.filter((v) => implicitCategoryConds.includes(v.condition));
      }
      if (originalVarCount > 0 && activeVariants.length === 0) continue;
      if (
        originalVarCount === 0 &&
        implicitCategoryConds.length > 0 &&
        !implicitCategoryConds.includes(published?.condition || p.condition || "NEW")
      ) {
        continue;
      }

      const mappedCard = mapD1ProductToHomepageProduct(
        p as unknown as ProductDbRow,
        implicitCategoryConds.length > 0 ? { condition: implicitCategoryConds } : undefined,
        context,
        at
      );
      if (["AVAILABLE", "PREORDER"].includes(mappedCard.availability || "") && mappedCard.price > 0) {
        if (mappedCard.price < minPrice) minPrice = mappedCard.price;
        if (mappedCard.price > maxPrice) maxPrice = mappedCard.price;
      }

      if (p.brandRel) {
        const existing = brandMap.get(p.brandRel.slug) || {
          id: p.brandRel.id,
          name: p.brandRel.name,
          slug: p.brandRel.slug,
          count: 0,
        };
        existing.count++;
        brandMap.set(p.brandRel.slug, existing);
      } else if (p.brand) {
        const slug = p.brand.toLowerCase();
        const existing = brandMap.get(slug) || { id: slug, name: p.brand, slug, count: 0 };
        existing.count++;
        brandMap.set(slug, existing);
      }

      // Count each facet value at most ONCE per product across its active published variants
      const prodConds = new Set<string>();
      const prodCpus = new Set<string>();
      const prodGpus = new Set<string>();
      const prodRams = new Set<number>();
      const prodStorages = new Set<number>();

      if (activeVariants.length > 0) {
        for (const v of activeVariants) {
          if (v.condition) prodConds.add(v.condition);
          const cSer = deriveCpuSeries(v.cpu) ?? (!v.cpu ? p.cpuSeries : null);
          if (cSer) prodCpus.add(cSer);
          const gSer = deriveGpuSeries(v.gpu) ?? (!v.gpu ? p.gpuSeries : null);
          if (gSer) prodGpus.add(gSer);
          const rGb = parseRamGb(v.ram);
          if (rGb) prodRams.add(rGb);
          const sGb = parseStorageGb(v.storage);
          if (sGb) prodStorages.add(sGb);
        }
      } else {
        const baseCond = published?.condition || p.condition;
        if (baseCond) prodConds.add(baseCond);
        const baseCpuStr = specMap.CPU || specMap.cpu || p.cpu;
        const cSer = deriveCpuSeries(baseCpuStr) ?? (!baseCpuStr ? p.cpuSeries : null);
        if (cSer) prodCpus.add(cSer);
        const baseGpuStr = specMap.GPU || specMap.gpu || specMap.VGA || p.gpu;
        const gSer = deriveGpuSeries(baseGpuStr) ?? (!baseGpuStr ? p.gpuSeries : null);
        if (gSer) prodGpus.add(gSer);
        const baseRamStr = specMap.RAM || specMap.ram || p.ram;
        const rGb = parseRamGb(baseRamStr) ?? (!baseRamStr ? p.ramGb : null);
        if (rGb) prodRams.add(rGb);
        const baseStorageStr = specMap.SSD || specMap["Ổ cứng"] || specMap.ssd || specMap.Storage || p.storage;
        const sGb = parseStorageGb(baseStorageStr) ?? (!baseStorageStr ? p.storageGb : null);
        if (sGb) prodStorages.add( normalizeStorageBucket(sGb) );
      }

      for (const c of prodConds) conditionMap.set(c, (conditionMap.get(c) || 0) + 1);
      for (const c of prodCpus) cpuMap.set(c, (cpuMap.get(c) || 0) + 1);
      for (const g of prodGpus) gpuMap.set(g, (gpuMap.get(g) || 0) + 1);
      for (const r of prodRams) ramMap.set(r, (ramMap.get(r) || 0) + 1);
      for (const s of prodStorages) storageMap.set(s, (storageMap.get(s) || 0) + 1);

      // Extract specs JSON & variant options for accessory options (once per product)
      const connSet = new Set<string>();
      const pwrSet = new Set<string>();
      const specConn = specMap["Chuẩn kết nối"] || specMap["Kết nối"] || specMap.connection || specMap.Connection;
      if (specConn) connSet.add(specConn);
      const specPower = specMap["Công suất"] || specMap["Tổng công suất"] || specMap["Chuẩn sạc"] || specMap.power || specMap.Power;
      if (specPower) pwrSet.add(specPower);

      for (const v of activeVariants) {
        if (v.options) {
          try {
            const vOpts = JSON.parse(v.options);
            const vConn = vOpts.connection || vOpts.Connection || vOpts["Chuẩn kết nối"] || vOpts["Kết nối"];
            if (vConn) connSet.add(vConn);
            const vPwr = vOpts.power || vOpts.Power || vOpts["Công suất"];
            if (vPwr) pwrSet.add(vPwr);
          } catch {}
        }
      }
      for (const conn of connSet) connectionMap.set(conn, (connectionMap.get(conn) || 0) + 1);
      for (const pwr of pwrSet) powerMap.set(pwr, (powerMap.get(pwr) || 0) + 1);
    }

    const accessoryTypeMap = new Map<string, number>();
    if (category?.slug === "linh-kien") {
      for (const p of facetPool) {
        for (const typeItem of ACCESSORY_TYPES) {
          const matchSlug =
            (p.tags && p.tags.includes(typeItem.slug)) ||
            (p.series && p.series.toLowerCase().includes(typeItem.slug.toLowerCase())) ||
            typeItem.keywords.some(
              (kw) =>
                (p.name && p.name.toLowerCase().includes(kw.toLowerCase())) ||
                (p.slug && p.slug.toLowerCase().includes(kw.toLowerCase()))
            );
          if (matchSlug) {
            accessoryTypeMap.set(typeItem.slug, (accessoryTypeMap.get(typeItem.slug) || 0) + 1);
          }
        }
      }
    }

    const accessoryTypeFacets: FacetOption[] =
      category?.slug === "linh-kien"
        ? ACCESSORY_TYPES.map((t) => ({
            value: t.slug,
            label: t.name,
            count: accessoryTypeMap.get(t.slug) || 0,
          }))
        : [];

    const brandFacets: FacetOption[] = Array.from(brandMap.values())
      .map((b) => ({ value: b.slug, label: b.name, count: b.count }))
      .sort((a, b) => a.label.localeCompare(b.label));

    const conditionFacets: FacetOption[] = Array.from(conditionMap.entries())
      .map(([code, count]) => ({
        value: code,
        label: conditionDisplayLabels[code] || code,
        count,
      }))
      .sort((a, b) => b.count - a.count);

    const connectionFacets: FacetOption[] = Array.from(connectionMap.entries())
      .map(([value, count]) => ({ value, label: value, count }))
      .sort((a, b) => b.count - a.count);

    const powerFacets: FacetOption[] = Array.from(powerMap.entries())
      .map(([value, count]) => ({ value, label: value, count }))
      .sort((a, b) => b.count - a.count);

    const cpuFacets: FacetOption[] = Array.from(cpuMap.entries())
      .map(([value, count]) => ({ value, label: value, count }))
      .sort((a, b) => b.count - a.count);

    const gpuFacets: FacetOption[] = Array.from(gpuMap.entries())
      .map(([value, count]) => ({ value, label: value, count }))
      .sort((a, b) => b.count - a.count);

    const ramFacets: FacetOption<number>[] = Array.from(ramMap.entries())
      .map(([value, count]) => ({ value, label: `${value}GB`, count }))
      .sort((a, b) => a.value - b.value);

    const storageFacets: FacetOption<number>[] = Array.from(storageMap.entries())
      .map(([value, count]) => ({
        value,
        label: value >= 1024 ? `${value / 1024}TB` : `${value}GB`,
        count,
      }))
      .sort((a, b) => a.value - b.value);

    const effectiveConditionFilter =
      conditionList.length > 0 ? conditionList : implicitCategoryConds;

    const activeFilter: ActiveFilterContext = {
      cpu: cpuList,
      gpu: gpuList,
      minPrice: options.minPrice,
      maxPrice: options.maxPrice,
      ram: ramList,
      storage: storageList,
      condition: effectiveConditionFilter,
      connection: connectionList,
      power: powerList,
    };

    const products = rows.map(r=>mapD1ProductToHomepageProduct(r as unknown as ProductDbRow,activeFilter,context,at)).filter(p=>
      p.matchesFilter && (!hasPriceFilter || (['AVAILABLE','PREORDER'].includes(p.availability || '') && p.price>0 &&
      (options.minPrice===undefined || p.price>=options.minPrice) && (options.maxPrice===undefined || p.price<=options.maxPrice))));
    if(options.sort==='price-asc' || options.sort==='price-desc') products.sort((a,b)=>
      Number(!['AVAILABLE','PREORDER'].includes(a.availability || ''))-Number(!['AVAILABLE','PREORDER'].includes(b.availability || '')) ||
      (options.sort==='price-asc'?a.price-b.price:b.price-a.price) || a.id.localeCompare(b.id));
    const totalCount=products.length;
    return {
      category,
      products: products.slice(skip,skip+pageSize),
      totalCount,
      page,
      pageSize,
      totalPages: Math.ceil(totalCount / pageSize),
      facets: {
        brands: brandFacets,
        conditions: conditionFacets,
        accessoryTypes: accessoryTypeFacets,
        connections: connectionFacets,
        powers: powerFacets,
        cpuSeries: cpuFacets,
        gpuSeries: gpuFacets,
        ramOptions: ramFacets,
        storageOptions: storageFacets,
        priceRange: {
          min: minPrice === Infinity ? 0 : minPrice,
          max: maxPrice,
        },
      },
    };
  } catch (error) {
    console.error("[CatalogService] Failed to execute getCategoryFilteredProducts on D1:", error);
    throw error;
  }
}

/**
 * Fetches full product details from Cloudflare D1 for the Product Detail Page (PDP).
 * Supports lookup by slug or legacy ID with backward compatibility.
 * Resolves selected variant dynamically by SKU or variantId.
 * Only returns ACTIVE products (returns null for non-existent, DRAFT or ARCHIVED products).
 */
export async function getProductDetail(
  identifier: string,
  selectedVariantParam?: string,
  client: PrismaClient = prisma
): Promise<ProductDetailData | null> {
  if (!identifier || !identifier.trim()) return null;

  try {
    const product = await client.product.findFirst({
      where: {
        deletedAt: null, NOT: { studio: { is: { published: null } } },
        OR: [{ slug: identifier }, { id: identifier }],
        status: { in: ["ACTIVE", "active"] },
      },
      include: {
        studio: {
          select: { published: true },
        },
        category: {
          select: { id: true, name: true, slug: true },
        },
        brandRel: {
          select: { id: true, name: true, slug: true },
        },
        variants: {
          where: { status: { in: ["ACTIVE", "active"] } },
          orderBy: { price: "asc" },
        },
        productImages: {
          orderBy: [
            { isPrimary: "desc" },
            { sortOrder: "asc" },
          ],
        },
      },
    });

    if (!product) return null;

    const published = product.studio?.published ? JSON.parse(product.studio.published) : null;
    const enrichedVariants = enrichPublishedVariants(product.variants, published, product);

    // 1. Resolve selected variant if any
    let activeVariant = enrichedVariants.find(
      (v) => v.id === selectedVariantParam || v.sku === selectedVariantParam
    );
    if (selectedVariantParam && !activeVariant) return null;
    if (!activeVariant && enrichedVariants.length > 0) {
      activeVariant = enrichedVariants[0];
    }

    // 2. Resolve pricing & stock according to selected variant vs base product
    const basePrice = Math.round(Number(published?.price ?? product.price) || 0);
    const baseOriginalPrice = (published?.originalPrice ?? product.originalPrice)
      ? Math.round(Number(published?.originalPrice ?? product.originalPrice))
      : null;
    const baseStock = typeof product.stock === "number" ? product.stock : 0;

    const activePrice = activeVariant ? Math.round(Number(activeVariant.price) || 0) : basePrice;
    const activeOriginalPrice = activeVariant
      ? (activeVariant.originalPrice ? Math.round(Number(activeVariant.originalPrice)) : null)
      : baseOriginalPrice;

    const activeDiscount =
      activeOriginalPrice && activeOriginalPrice > activePrice
        ? `-${Math.round((1 - activePrice / activeOriginalPrice) * 100)}%`
        : undefined;

    const activeStock = activeVariant
      ? (typeof activeVariant.stock === "number" ? activeVariant.stock : 0)
      : baseStock;

    // 3. Resolve specifications
    const parsedSpecs = parsePublishedSpecMap(published, product.specs);

    const baseCpu = parsedSpecs.CPU || parsedSpecs.cpu || product.cpu || "";
    const baseGpu = parsedSpecs.GPU || parsedSpecs.gpu || parsedSpecs.VGA || product.gpu || "";
    const baseRam = parsedSpecs.RAM || parsedSpecs.ram || product.ram || "";
    const baseStorage = parsedSpecs.SSD || parsedSpecs["Ổ cứng"] || parsedSpecs.ssd || parsedSpecs.Storage || product.storage || "";
    const baseDisplay = parsedSpecs["Màn hình"] || parsedSpecs.display || parsedSpecs.Screen || product.display || "";

    const activeCpu = activeVariant?.cpu || baseCpu;
    const activeGpu = activeVariant?.gpu || baseGpu;
    const activeRam = activeVariant?.ram || baseRam;
    const activeStorage = activeVariant?.storage || baseStorage;
    const activeDisplay = activeVariant?.display || baseDisplay;
    const activeCondition = activeVariant
      ? extractVariantCondition(activeVariant, null, published?.condition || product.condition || "NEW")
      : (published?.condition || product.condition || "NEW");
    const activeCpuSeries = deriveCpuSeries(activeCpu) ?? (!activeCpu ? product.cpuSeries : null);
    const activeGpuSeries = deriveGpuSeries(activeGpu) ?? (!activeGpu ? product.gpuSeries : null);

    // Build structured full specifications table
    const fullSpecs: ProductDetailSpecGroup[] = [];

    const cpuItems: ProductDetailSpecItem[] = [];
    if (activeCpu) cpuItems.push({ label: "Model CPU", value: activeCpu });
    if (activeCpuSeries) cpuItems.push({ label: "Dòng CPU", value: activeCpuSeries });
    if (parsedSpecs["Số nhân"] || parsedSpecs.cores) cpuItems.push({ label: "Số nhân / luồng", value: parsedSpecs["Số nhân"] || parsedSpecs.cores });
    if (parsedSpecs["Tốc độ tối đa"] || parsedSpecs.speed) cpuItems.push({ label: "Xung nhịp tối đa", value: parsedSpecs["Tốc độ tối đa"] || parsedSpecs.speed });
    if (cpuItems.length > 0) fullSpecs.push({ group: "Bộ xử lý (CPU)", items: cpuItems });

    const memItems: ProductDetailSpecItem[] = [];
    if (activeRam) memItems.push({ label: "Dung lượng RAM", value: activeRam });
    if (parsedSpecs["Loại RAM"] || parsedSpecs.ramType) memItems.push({ label: "Chuẩn RAM", value: parsedSpecs["Loại RAM"] || parsedSpecs.ramType });
    if (parsedSpecs["Số khe RAM"] || parsedSpecs.ramSlots) memItems.push({ label: "Khả năng nâng cấp RAM", value: parsedSpecs["Số khe RAM"] || parsedSpecs.ramSlots });
    if (activeStorage) memItems.push({ label: "Ổ cứng", value: activeStorage });
    if (parsedSpecs["Nâng cấp ổ cứng"] || parsedSpecs.storageSlots) memItems.push({ label: "Khe cắm ổ cứng", value: parsedSpecs["Nâng cấp ổ cứng"] || parsedSpecs.storageSlots });
    if (memItems.length > 0) fullSpecs.push({ group: "Bộ nhớ & Lưu trữ", items: memItems });

    const gpuItems: ProductDetailSpecItem[] = [];
    if (activeGpu) gpuItems.push({ label: "Card đồ họa (GPU)", value: activeGpu });
    if (activeGpuSeries) gpuItems.push({ label: "Dòng GPU", value: activeGpuSeries });
    if (parsedSpecs.vram || parsedSpecs["VRAM"]) gpuItems.push({ label: "Bộ nhớ đồ họa (VRAM)", value: parsedSpecs.vram || parsedSpecs["VRAM"] });
    if (gpuItems.length > 0) fullSpecs.push({ group: "Đồ họa & Màn hình", items: gpuItems });

    const displayItems: ProductDetailSpecItem[] = [];
    if (activeDisplay) displayItems.push({ label: "Thông số màn hình", value: activeDisplay });
    if (product.screenSize) displayItems.push({ label: "Kích thước màn hình", value: `${product.screenSize} inch` });
    if (product.refreshRate) displayItems.push({ label: "Tần số quét", value: `${product.refreshRate} Hz` });
    if (parsedSpecs["Độ phủ màu"] || parsedSpecs.colorGamut) displayItems.push({ label: "Độ phủ màu", value: parsedSpecs["Độ phủ màu"] || parsedSpecs.colorGamut });
    if (parsedSpecs["Độ sáng"] || parsedSpecs.brightness) displayItems.push({ label: "Độ sáng", value: parsedSpecs["Độ sáng"] || parsedSpecs.brightness });
    if (displayItems.length > 0) fullSpecs.push({ group: "Màn hình hiển thị", items: displayItems });

    const physicalItems: ProductDetailSpecItem[] = [];
    if (parsedSpecs.weight || parsedSpecs["Khối lượng"] || parsedSpecs["Trọng lượng"]) {
      physicalItems.push({ label: "Trọng lượng", value: parsedSpecs.weight || parsedSpecs["Khối lượng"] || parsedSpecs["Trọng lượng"] });
    }
    if (parsedSpecs.dimensions || parsedSpecs["Kích thước"]) {
      physicalItems.push({ label: "Kích thước (Dài x Rộng x Dày)", value: parsedSpecs.dimensions || parsedSpecs["Kích thước"] });
    }
    if (parsedSpecs.battery || parsedSpecs["Pin"]) {
      physicalItems.push({ label: "Dung lượng pin", value: parsedSpecs.battery || parsedSpecs["Pin"] });
    }
    if (parsedSpecs.material || parsedSpecs["Chất liệu"]) {
      physicalItems.push({ label: "Chất liệu vỏ", value: parsedSpecs.material || parsedSpecs["Chất liệu"] });
    }
    if (physicalItems.length > 0) fullSpecs.push({ group: "Thiết kế & Pin", items: physicalItems });

    const generalItems: ProductDetailSpecItem[] = [];
    const resolvedBrandName = (product.brandRel?.name || published?.brand || product.brand || "").trim();
    if (resolvedBrandName) {
      generalItems.push({ label: "Thương hiệu", value: resolvedBrandName });
    }
    if (product.series?.trim()) generalItems.push({ label: "Dòng sản phẩm", value: product.series.trim() });
    if (product.model?.trim()) generalItems.push({ label: "Model / Mã máy", value: product.model.trim() });
    if (activeVariant?.sku?.trim()) generalItems.push({ label: "SKU phiên bản", value: activeVariant.sku.trim() });
    generalItems.push({ label: "Tình trạng máy", value: conditionDisplayLabels[activeCondition] || activeCondition });
    const resolvedDetailWarranty = formatShortWarrantyBadge(
      published?.warrantyType,
      published?.warrantyMonths,
      product.warranty || published?.warranties?.find((w: { recommended?: boolean }) => w.recommended)?.name || published?.warranties?.[0]?.name || null,
      activeCondition
    );
    if (resolvedDetailWarranty) generalItems.push({ label: "Chế độ bảo hành", value: resolvedDetailWarranty });
    if (product.origin?.trim()) generalItems.push({ label: "Xuất xứ", value: product.origin.trim() });
    if (parsedSpecs.os || parsedSpecs["HĐH"] || parsedSpecs["Hệ điều hành"]) {
      generalItems.push({ label: "Hệ điều hành", value: parsedSpecs.os || parsedSpecs["HĐH"] || parsedSpecs["Hệ điều hành"] });
    }
    if (generalItems.length > 0) {
      fullSpecs.push({ group: "Thông tin chung & Bảo hành", items: generalItems });
    }

    // 4. Resolve Images from ProductImage (metadata for Cloudflare R2)
    const images: ProductDetailImage[] = [];
    if (product.productImages && product.productImages.length > 0) {
      for (const img of product.productImages) {
        const publicUrl = getProductImageUrl(img.r2Key, img.url);
        if (publicUrl) {
          images.push({
            id: img.id,
            r2Key: img.r2Key,
            url: publicUrl,
            isPrimary: img.isPrimary,
            sortOrder: img.sortOrder,
            alt: img.alt || product.name,
            variantId: img.variantId,
          });
        }
      }
    }

    // Fallback to legacy Product.images JSON only if no ProductImage
    if (images.length === 0 && product.images) {
      try {
        const parsed = JSON.parse(product.images);
        const arr = Array.isArray(parsed) ? parsed : [product.images];
        arr.forEach((uri: string, idx: number) => {
          if (typeof uri === "string" && uri.trim()) {
            images.push({
              id: `legacy-${idx}`,
              r2Key: "",
              url: uri.trim(),
              isPrimary: idx === 0,
              sortOrder: idx + 1,
              alt: `${product.name} hình ${idx + 1}`,
            });
          }
        });
      } catch {}
    }

    // Determine primary image
    let primaryImageUrl: string | null = null;
    if (activeVariant?.image) {
      primaryImageUrl = activeVariant.image.startsWith("http") || activeVariant.image.startsWith("/")
        ? activeVariant.image
        : getPublicMediaUrl(activeVariant.image);
    } else {
      const primaryImg = images.find((i) => i.isPrimary) || images[0];
      primaryImageUrl = primaryImg ? primaryImg.url : null;
    }

    // 5. Map Variants
    const variants: ProductDetailVariant[] = enrichedVariants.map((v) => {
      let opts: Record<string, string> = {};
      if (v.options) {
        try {
          const p = JSON.parse(v.options);
          if (typeof p === "object" && p !== null) opts = p;
        } catch {}
      }
      return {
        id: v.id,
        sku: v.sku,
        name: v.name,
        price: Math.round(Number(v.price) || 0),
        originalPrice: v.originalPrice ? Math.round(Number(v.originalPrice)) : null,
        stock: typeof v.stock === "number" ? v.stock : 0,
        cpu: v.cpu,
        gpu: v.gpu,
        ram: v.ram,
        storage: v.storage,
        display: v.display,
        image: v.image ? getPublicMediaUrl(v.image) : null,
        options: opts,
      };
    });

    const canonicalSlug = product.canonicalSlug || product.slug || product.id;

    return {
      id: product.id,
      slug: product.slug,
      canonicalSlug,
      name: published?.name || product.name,
      brand: product.brandRel?.name || published?.brand || product.brand || null,
      brandSlug: product.brandRel?.slug || null,
      brandId: product.brandId || null,
      category: product.category?.name || null,
      categorySlug: product.category?.slug || null,
      categoryId: product.categoryId,
      model: product.model || null,
      series: product.series || null,
      warranty: resolvedDetailWarranty,
      condition: activeCondition,
      conditionLabel: conditionDisplayLabels[activeCondition] || activeCondition,
      origin: product.origin || null,

      basePrice,
      baseOriginalPrice,
      baseStock,

      selectedVariantId: activeVariant?.id || null,
      selectedSku: activeVariant?.sku || null,
      selectedVariantName: activeVariant?.name || null,
      price: activePrice,
      originalPrice: activeOriginalPrice,
      discount: activeDiscount,
      isFlashSale: Boolean(published?.isFlashSale ?? product.isFlashSale),
      stock: activeStock,

      specs: {
        cpu: activeCpu,
        gpu: activeGpu,
        ram: activeRam,
        ssd: activeStorage,
        display: activeDisplay,
        screenSize: product.screenSize,
        refreshRate: product.refreshRate,
      },
      fullSpecs,

      description: published?.description || product.description,
      shortDescription: product.shortDescription || null,
      contentHtml: published?.contentHtml || product.contentHtml || null,

      images,
      primaryImageUrl,

      variants,

      seoTitle: published?.seoTitle || product.seoTitle || null,
      seoDescription: published?.seoDescription || product.seoDescription || null,
    };
  } catch (error) {
    console.error("[CatalogService] Failed to getProductDetail on D1:", error);
    throw error;
  }
}

/**
/**
 * Fetches related products from D1.
 * Prioritizes manually curated relatedProductIds (preserving manual order, public only).
 * Falls back to category/brand if manual items are fewer than limit.
 */
export async function getRelatedProducts(
  productId: string,
  categoryId?: string | null,
  brandId?: string | null,
  limit = 4,
  manualIdsOrClient: string[] | PrismaClient = [],
  clientParam: PrismaClient = prisma,
  pricingContext?: PriceEvaluationContext | null,
  at: Date = new Date()
): Promise<HomepageProduct[]> {
  try {
    const context = pricingContext ?? (await getStorefrontPricingContext(undefined, at));
    const isArrayManual = Array.isArray(manualIdsOrClient);
    const manualIds = isArrayManual ? manualIdsOrClient : [];
    const client = isArrayManual ? clientParam : (manualIdsOrClient as PrismaClient);

    const validManualIds = [...new Set((manualIds || []).filter((id) => id && id !== productId))].slice(0, limit);
    let resolvedManual: HomepageProduct[] = [];

    if (validManualIds.length > 0) {
      const manualRows = await client.product.findMany({
        where: {
          id: { in: validManualIds },
          status: { in: ["ACTIVE", "active"] },
          deletedAt: null, NOT: { studio: { is: { published: null } } },
        },
        include: defaultInclude,
      });

      const manualMap = new Map(
        manualRows.map((r) => [r.id, mapD1ProductToHomepageProduct(r as unknown as ProductDbRow, undefined, context, at)])
      );

      resolvedManual = validManualIds
        .map((id) => manualMap.get(id))
        .filter((item): item is NonNullable<typeof item> => Boolean(item));
    }

    if (resolvedManual.length >= limit) {
      return resolvedManual.slice(0, limit);
    }

    // Top up with category/brand fallbacks if needed
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const orConditions: any[] = [];
    if (categoryId) orConditions.push({ categoryId });
    if (brandId) orConditions.push({ brandId });

    if (orConditions.length === 0) return resolvedManual;

    const excludedIds = [productId, ...resolvedManual.map((m) => m.id)];
    const fallbackRows = await client.product.findMany({
      where: {
        id: { notIn: excludedIds },
        status: { in: ["ACTIVE", "active"] },
        deletedAt: null, NOT: { studio: { is: { published: null } } },
        OR: orConditions,
      },
      include: defaultInclude,
      orderBy: [
        { isFeatured: "desc" },
        { createdAt: "desc" },
      ],
      take: limit - resolvedManual.length,
    });

    const fallbackProducts = fallbackRows.map((r) =>
      mapD1ProductToHomepageProduct(r as unknown as ProductDbRow, undefined, context, at)
    );

    return [...resolvedManual, ...fallbackProducts];
  } catch (error) {
    console.error("[CatalogService] Failed to getRelatedProducts on D1:", error);
    throw error;
  }
}

/**
 * Resolves a list of product IDs into HomepageProduct DTOs preserving the original order,
 * strictly filtering out non-published, archived, or deleted products.
 */
export async function resolveProductsByIds(
  productIds: string[],
  client: PrismaClient = prisma,
  pricingContext?: PriceEvaluationContext | null,
  at: Date = new Date()
): Promise<HomepageProduct[]> {
  const context = pricingContext ?? (await getStorefrontPricingContext(undefined, at));
  const uniqueIds = [...new Set((productIds || []).filter(Boolean))];
  if (uniqueIds.length === 0) return [];

  const map = new Map<string,HomepageProduct>();
  for(let offset=0;offset<uniqueIds.length;offset+=80) {
    const rows=await client.product.findMany({
      where:{id:{in:uniqueIds.slice(offset,offset+80)},status:{in:['ACTIVE','active']},deletedAt:null,NOT:{studio:{is:{published:null}}}},
      include:defaultInclude,
    });
    for(const row of rows) map.set(row.id,mapD1ProductToHomepageProduct(row as unknown as ProductDbRow,undefined,context,at));
  }

  return uniqueIds
    .map((id) => map.get(id))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));
}

/**
 * Resolves products by rule criteria (category, brand, productType, tag, availability, sort, limit).
 * Always published-only and stable ordering.
 */
const D1_SAFE_IN_PARAMS = 80;

export async function resolveProductsByCriteria(
  criteria: {
    productType?: "all" | "laptop" | "accessory";
    categoryId?: string | null;
    brandId?: string | null;
    condition?: "all" | "NEW" | "LIKE_NEW" | "USED" | "ON_SALE";
    tag?: "all" | "isFeatured" | "isNewArrival" | "isBestSeller";
    availability?: "all" | "AVAILABLE" | "PREORDER" | "CONTACT";
    sort?: "newest" | "price-asc" | "price-desc" | "name-asc" | "best-selling";
    limit?: number;
  },
  client: PrismaClient = prisma,
  pricingContext?: PriceEvaluationContext | null,
  at: Date = new Date(),
  preloaded?: {
    categories?: CategorySummary[];
    studios?: Array<{ productId: string; published: string | null }>;
  }
): Promise<HomepageProduct[]> {
  const context = pricingContext ?? (await getStorefrontPricingContext(undefined, at));
  let availabilityFilter: ((id: string) => boolean) | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const where: any = {
    status: { in: ["ACTIVE", "active"] },
    deletedAt: null, NOT: { studio: { is: { published: null } } },
  };

  if (criteria.productType === 'accessory' || criteria.productType === 'laptop' || criteria.categoryId) {
    const categories = preloaded?.categories ?? (await getActiveCategories(client));
    const accessories = getAccessoryCategoryIds(categories);
    where.AND = [];
    if (criteria.productType === 'accessory') where.AND.push({categoryId:{in:accessories}});
    if (criteria.productType === 'laptop') where.AND.push({categoryId:{notIn:accessories}});
    if (criteria.categoryId) {
      const category = categories.find(c=>c.id===criteria.categoryId);
      where.AND.push(category ? categoryProductScope(category,categories) : {categoryId:criteria.categoryId});
    }
  }

  if (criteria.brandId) {
    where.brandId = criteria.brandId;
  }

  if (criteria.condition && criteria.condition !== "all") {
    if (criteria.condition === "NEW") {
      where.condition = "NEW";
    } else if (criteria.condition === "LIKE_NEW") {
      where.condition = { in: ["LIKE_NEW", "USED"] };
    } else if (criteria.condition === "USED") {
      where.condition = "USED";
    }
  }

  if (criteria.tag === "isFeatured") {
    where.isFeatured = true;
  } else if (criteria.tag === "isNewArrival") {
    where.isNewArrival = true;
  } else if (criteria.tag === "isBestSeller") {
    where.isBestSeller = true;
  }

  if (criteria.availability && criteria.availability !== "all") {
    const studios = preloaded?.studios ?? (await client.productStudio.findMany({ select: { productId: true, published: true } }));
    const matching = studios.filter(s => {
      try {
        if (!s.published) return false;
        const parsed = JSON.parse(s.published);
        const avail = parsed.availability === 'IN_STOCK' ? 'AVAILABLE' : parsed.availability;
        return avail === criteria.availability;
      } catch {
        return false;
      }
    }).map(s => s.productId);
    // D1 caps bound parameters at 100 per query: use the smaller of the matching / excluded id sets.
    const matchingSet = new Set(matching);
    const excluded = studios.filter(s => !matchingSet.has(s.productId)).map(s => s.productId);
    const legacyAvailable = criteria.availability === "AVAILABLE";
    if (matching.length <= D1_SAFE_IN_PARAMS || excluded.length > D1_SAFE_IN_PARAMS) {
      // Legacy products without Studio use the existing AVAILABLE contract, never stock.
      if (matching.length <= D1_SAFE_IN_PARAMS) {
        where.OR = [{ id: { in: matching } }, ...(legacyAvailable ? [{ studio: { is: null } }] : [])];
      } else {
        const studioIds = new Set(studios.map(s => s.productId));
        availabilityFilter = (id: string) => matchingSet.has(id) || (legacyAvailable && !studioIds.has(id));
        if (!legacyAvailable) where.studio = { isNot: null };
      }
    } else {
      where.AND = [...(where.AND ?? []), { id: { notIn: excluded } }];
      if (!legacyAvailable) where.studio = { isNot: null };
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let orderBy: any = { createdAt: "desc" };
  if (criteria.sort === "price-asc") {
    orderBy = { price: "asc" };
  } else if (criteria.sort === "price-desc") {
    orderBy = { price: "desc" };
  } else if (criteria.sort === "name-asc") {
    orderBy = { name: "asc" };
  } else if (criteria.sort === "best-selling") {
    orderBy = [{ isBestSeller: "desc" }, { createdAt: "desc" }];
  } else {
    orderBy = { createdAt: "desc" };
  }

  const limit = Math.min(48, Math.max(1, criteria.limit || 12));

  let rows;
  const fetchTarget = criteria.condition === "ON_SALE" ? Math.min(120, limit * 4) : limit;
  if (availabilityFilter) {
    // Both id sets are too large for one D1 query: page through candidates and filter in memory.
    const keep = availabilityFilter;
    rows = [];
    for (let skip = 0; rows.length < fetchTarget; skip += 60) {
      const batch = await client.product.findMany({ where, include: defaultInclude, orderBy, skip, take: 60 });
      rows.push(...batch.filter((r) => keep(r.id)));
      if (batch.length < 60) break;
    }
    rows = rows.slice(0, fetchTarget);
  } else {
    rows = await client.product.findMany({
      where,
      include: defaultInclude,
      orderBy,
      take: fetchTarget,
    });
  }

  const mapped = rows.map((r) => mapD1ProductToHomepageProduct(r as unknown as ProductDbRow, undefined, context, at));
  if (criteria.condition === "ON_SALE") {
    return mapped.filter((p) => p.isFlashSale || (p.price > 0 && (p.originalPrice ?? 0) > p.price)).slice(0, limit);
  }
  return mapped.slice(0, limit);
}


