import { BUILD_ID, bumpCmsVersion, cmsVersion, type KvLike } from './kv-cache';

/**
 * Edge HTML & RSC cache for anonymous visitors on public storefront pages.
 *
 * Uses L1 (isolate memory) and L2 (Cloudflare Cache API `caches.default`) plus CDN headers.
 * Intentionally does NOT read/write Workers KV for HTML/RSC payloads (only reads the lightweight
 * `cmsVersion` key once per minute per datacenter for global invalidation).
 * Fresh for 5 min, then served stale (stale-while-revalidate) for up to 30 min while a background render refreshes it.
 */
const CACHEABLE_EXACT_PATHS = new Set([
  '/',
  '/hot-sale',
  '/gioi-thieu',
  '/he-thong-cua-hang',
  '/lien-he',
  '/contact',
  '/cau-hoi-thuong-gap',
  '/huong-dan-mua-hang',
  '/dieu-khoan-mua-hang',
  '/chinh-sach-bao-hanh',
  '/chinh-sach-bao-mat',
  '/chinh-sach-doi-tra',
  '/chinh-sach-van-chuyen',
  '/news',
  '/khach-hang-chia-se',
  '/phan-loai',
  '/category',
  '/collection',
]);

const CACHEABLE_PREFIXES = [
  '/laptop/',
  '/phu-kien/',
  '/product/',
  '/san-pham/',
  '/brand/',
  '/category/',
  '/collection/',
  '/landing/',
  '/news/',
  '/khach-hang-chia-se/',
  '/chinh-sach/',
  '/phan-loai/',
];

const NON_CACHEABLE_SINGLE_SEGMENTS = new Set([
  '/admin',
  '/api',
  '/login',
  '/cart',
  '/checkout',
  '/profile',
  '/order-tracking',
  '/wishlist',
  '/so-sanh',
  '/search',
  '/chon-laptop',
]);

const FRESH_MS = 300_000;
const STORE_TTL_SECONDS = 1800;
const MEM_HTML_MAX_ENTRIES = 256;
const MAX_CACHEABLE_SEARCH_PARAMS = 2;

const CACHEABLE_SEARCH_PARAMS = new Set([
  'sku',
  'variant',
  'page',
  'category',
  'sort',
  'brand',
  'type',
  'gpu',
  'condition',
  'tag',
  'pricePreset',
]);

/** Admin / content mutations that invalidate the public cache. */
const MUTATION_PREFIXES = [
  '/api/admin/',
  '/api/products',
  '/api/categories',
  '/api/brands',
  '/api/catalog/',
  '/api/landing/',
  '/api/library/',
  '/api/media/',
  '/api/news/',
  '/api/settings',
  '/api/upload',
];

const MUTATION_EXACT_PATHS = new Set(['/api/news']);

/** Admin endpoints that never change public storefront output (do NOT wipe the entire storefront cache). */
const NON_PUBLIC_ADMIN_PREFIXES = [
  '/api/admin/notifications',
  '/api/admin/contacts',
  '/api/admin/users',
  '/api/admin/fetch-videos',
  '/api/admin/media/folders',
  '/api/admin/media/thumbnails',
  '/api/admin/orders',
  '/api/admin/audit',
  '/api/admin/analytics',
];

const PRESERVED_HEADER_NAMES = [
  'x-dns-prefetch-control',
  'x-content-type-options',
  'x-frame-options',
  'referrer-policy',
  'permissions-policy',
  'strict-transport-security',
  'content-security-policy',
  'link',
] as const;

interface HtmlEntry {
  html: string;
  at: number;
  contentType: string;
  headers?: Record<string, string>;
}

const memHtml = new Map<string, HtmlEntry>();

function isCacheablePathname(pathname: string): boolean {
  if (CACHEABLE_EXACT_PATHS.has(pathname)) return true;
  if (NON_CACHEABLE_SINGLE_SEGMENTS.has(pathname)) return false;
  if (CACHEABLE_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return true;
  // Single-segment catalog category slugs (e.g. /laptop-gaming, /macbook)
  if (/^\/[a-z0-9-]+$/.test(pathname)) return true;
  return false;
}

function hasOnlyCacheableSearchParams(url: URL, allowRscParam: boolean): boolean {
  if (!url.search) return true;
  let count = 0;
  for (const key of url.searchParams.keys()) {
    if (allowRscParam && key === '_rsc') continue;
    if (!CACHEABLE_SEARCH_PARAMS.has(key)) return false;
    count += 1;
    if (count > MAX_CACHEABLE_SEARCH_PARAMS) return false;
  }
  return true;
}

export function isCacheableHtmlRequest(request: Request, url: URL): boolean {
  if (request.method !== 'GET' || !hasOnlyCacheableSearchParams(url, false) || !isCacheablePathname(url.pathname)) {
    return false;
  }
  const headers = request.headers;
  const accept = headers.get('accept') || '';
  if (!accept.includes('text/html') || accept.includes('text/x-component')) return false;
  if (headers.get('rsc') || headers.get('next-router-prefetch') || headers.get('purpose') === 'prefetch') return false;
  if ((headers.get('cookie') || '').includes('admin_session')) return false;
  return true;
}

export function isCacheableRscRequest(request: Request, url: URL): boolean {
  if (request.method !== 'GET' || !hasOnlyCacheableSearchParams(url, true)) return false;
  const headers = request.headers;
  const isRsc = headers.get('rsc') === '1' || url.pathname.endsWith('.rsc');
  if (!isRsc) return false;
  if (headers.has('x-rsc-action') || headers.has('next-action')) return false;
  if (headers.has('x-vinext-interception-context') || headers.has('x-vinext-interception-id')) return false;
  if ((headers.get('cookie') || '').includes('admin_session')) return false;
  const cleanPathname = url.pathname.endsWith('.rsc') ? url.pathname.slice(0, -4) || '/' : url.pathname;
  return isCacheablePathname(cleanPathname);
}

export function invalidatesPublicCache(request: Request, response: Response): boolean {
  if (request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS' || !response.ok) return false;
  const path = new URL(request.url).pathname;
  if (path.endsWith('/preview')) return false;
  if (NON_PUBLIC_ADMIN_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) return false;
  if (MUTATION_EXACT_PATHS.has(path)) return true;
  return MUTATION_PREFIXES.some((prefix) => path.startsWith(prefix));
}

export async function invalidatePublicCache(kv: KvLike | undefined): Promise<void> {
  memHtml.clear();
  try { await bumpCmsVersion(kv); } catch (error) { console.error('[cache] version bump failed', error); }
}

function respond(entry: HtmlEntry, state: 'HIT' | 'STALE', isRsc = false): Response {
  const headers = new Headers(entry.headers);
  headers.set('content-type', entry.contentType);
  if (isRsc) {
    headers.set('cache-control', 'public, max-age=0, must-revalidate');
  } else {
    headers.set('cache-control', 'public, max-age=0, s-maxage=300, stale-while-revalidate=900');
    headers.set('cloudflare-cdn-cache-control', 'public, max-age=300, stale-while-revalidate=900');
  }
  headers.set('x-citilap-cache', state);
  headers.set('x-citilap-cache-age', String(Math.max(0, Math.round((Date.now() - entry.at) / 1000))));
  return new Response(entry.html, {
    status: 200,
    headers,
  });
}

function edgeCacheRequest(key: string): Request {
  return new Request(`https://cache.citilap.internal/${encodeURIComponent(key)}`);
}

async function store(key: string, response: Response, isRsc = false): Promise<void> {
  const contentType = response.headers.get('content-type') || '';
  if (response.status !== 200 || response.headers.has('set-cookie')) return;
  if (isRsc) {
    if (!contentType.includes('text/x-component') || response.headers.has('x-vinext-rsc-redirect')) return;
  } else if (!contentType.includes('text/html')) {
    return;
  }
  const preserved: Record<string, string> = {};
  if (isRsc) {
    for (const [name, val] of response.headers.entries()) {
      const lower = name.toLowerCase();
      if (lower.startsWith('x-vinext-') || lower.startsWith('x-nextjs-') || lower === 'vary') {
        preserved[name] = val;
      }
    }
  } else {
    for (const name of PRESERVED_HEADER_NAMES) {
      const val = response.headers.get(name);
      if (val) preserved[name] = val;
    }
  }
  const entry: HtmlEntry = { html: await response.text(), at: Date.now(), contentType, headers: preserved };
  if (memHtml.size >= MEM_HTML_MAX_ENTRIES) {
    const oldest = memHtml.keys().next().value;
    if (oldest) memHtml.delete(oldest);
  }
  memHtml.set(key, entry);
  const edgeCache = (globalThis.caches as CacheStorage & { default?: Cache } | undefined)?.default;
  if (edgeCache) {
    await edgeCache
      .put(
        edgeCacheRequest(key),
        new Response(JSON.stringify(entry), {
          headers: {
            'content-type': 'application/json',
            'cache-control': `public, max-age=${STORE_TTL_SECONDS}`,
          },
        }),
      )
      .catch(() => undefined);
  }
}

async function readCachedEntry(key: string): Promise<HtmlEntry | null> {
  const mem = memHtml.get(key);
  if (mem && Date.now() - mem.at <= STORE_TTL_SECONDS * 1000) {
    return mem;
  }
  const edgeCache = (globalThis.caches as CacheStorage & { default?: Cache } | undefined)?.default;
  if (edgeCache) {
    try {
      const hit = await edgeCache.match(edgeCacheRequest(key));
      if (hit) {
        const entry = (await hit.json()) as HtmlEntry | null;
        if (entry?.html) {
          memHtml.set(key, entry);
          return entry;
        }
      }
    } catch { /* treat as cache miss */ }
  }
  return null;
}

export async function serveCachedHtml(
  kv: KvLike | undefined,
  url: URL,
  ctx: { waitUntil(promise: Promise<unknown>): void },
  render: () => Promise<Response>,
): Promise<Response> {
  let key: string;
  try {
    key = `citilap:html:${BUILD_ID}:${await cmsVersion(kv)}:${url.pathname}${url.search}`;
    const entry = await readCachedEntry(key);
    if (entry?.html) {
      if (Date.now() - entry.at <= FRESH_MS) return respond(entry, 'HIT');
      ctx.waitUntil(render().then((fresh) => store(key, fresh, false)).catch(() => undefined));
      return respond(entry, 'STALE');
    }
  } catch (error) {
    console.error('[cache] html read failed', error);
    return render();
  }
  const response = await render();
  ctx.waitUntil(store(key, response.clone(), false).catch(() => undefined));
  const headers = new Headers(response.headers);
  headers.set('x-citilap-cache', 'MISS');
  const contentType = headers.get('content-type') || '';
  if (response.status === 200 && contentType.includes('text/html') && !headers.has('set-cookie')) {
    headers.set('cache-control', 'public, max-age=0, s-maxage=300, stale-while-revalidate=900');
    headers.set('cloudflare-cdn-cache-control', 'public, max-age=300, stale-while-revalidate=900');
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export async function serveCachedRsc(
  kv: KvLike | undefined,
  request: Request,
  url: URL,
  ctx: { waitUntil(promise: Promise<unknown>): void },
  render: (req: Request) => Promise<Response>,
): Promise<Response> {
  // Strip client-specific reuse manifest so the cached RSC payload is self-contained for all clients.
  const cleanHeaders = new Headers(request.headers);
  cleanHeaders.delete('x-vinext-client-reuse-manifest');
  const cleanRequest = new Request(request.url, { method: request.method, headers: cleanHeaders });

  let key: string;
  try {
    const cleanPathname = url.pathname.endsWith('.rsc') ? url.pathname.slice(0, -4) || '/' : url.pathname;
    const searchWithoutRsc = new URLSearchParams(url.searchParams);
    searchWithoutRsc.delete('_rsc');
    searchWithoutRsc.sort();
    const cacheSearch = searchWithoutRsc.size ? `?${searchWithoutRsc.toString()}` : '';
    const mode = cleanHeaders.get('x-vinext-rsc-render-mode') || 'nav';
    const prefetch = cleanHeaders.get('next-router-prefetch') || '0';
    const segPrefetch = cleanHeaders.get('next-router-segment-prefetch') || '0';
    const slots = cleanHeaders.get('x-vinext-mounted-slots') || '';
    key = `citilap:rsc:${BUILD_ID}:${await cmsVersion(kv)}:${cleanPathname}${cacheSearch}:${mode}:${prefetch}:${segPrefetch}:${slots}`;
    const entry = await readCachedEntry(key);
    if (entry?.html) {
      if (Date.now() - entry.at <= FRESH_MS) return respond(entry, 'HIT', true);
      ctx.waitUntil(render(cleanRequest.clone()).then((fresh) => store(key, fresh, true)).catch(() => undefined));
      return respond(entry, 'STALE', true);
    }
  } catch (error) {
    console.error('[cache] rsc read failed', error);
    return render(cleanRequest);
  }
  const response = await render(cleanRequest);
  ctx.waitUntil(store(key, response.clone(), true).catch(() => undefined));
  const headers = new Headers(response.headers);
  headers.set('x-citilap-cache', 'MISS');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

