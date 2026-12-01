/**
 * Lightweight edge cache for public (storefront) reads.
 *
 * - Keys carry the build id, so cached data/HTML can never outlive the deploy that produced it
 *   (cached HTML references hashed chunk file names).
 * - Keys also carry a "CMS version" stored in Workers KV (`citilap:cms-version`). Any successful
 *   admin mutation bumps it (see `bumpCmsVersion`, called from the Worker), which invalidates every
 *   cached entry at once across datacenters.
 * - Actual JSON payloads are cached in isolate memory + Cloudflare Cache API (`caches.default`)
 *   rather than Workers KV to avoid costly KV read/write operations at scale.
 * - Every failure falls back to the loader: caching must never break a page.
 */

declare const __BUILD_ID__: string;

export const BUILD_ID: string = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';

export interface KvLike {
  get(key: string, options: { type: 'json'; cacheTtl?: number }): Promise<unknown>;
  get(key: string, options?: { type?: 'text'; cacheTtl?: number }): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

const VERSION_KEY = 'citilap:cms-version';
const MIN_CACHE_TTL_SECONDS = 60;
const EDGE_VERSION_TTL_SECONDS = 60;
const MEM_VERSION_TTL_MS = 60_000;
const MIN_MEM_DATA_TTL_MS = 15_000;
const MAX_MEM_DATA_TTL_MS = 300_000;
const MEM_DATA_MAX_ENTRIES = 256;

let memVersion: { value: string; expiresAt: number } | null = null;
const memData = new Map<string, { value: unknown; expiresAt: number }>();

function getEdgeCache(): Cache | null {
  return (globalThis.caches as CacheStorage & { default?: Cache } | undefined)?.default ?? null;
}

function edgeCacheRequest(namespace: string, key: string): Request {
  return new Request(`https://cache.citilap.internal/${namespace}/${encodeURIComponent(key)}`);
}

export async function getCacheKv(): Promise<KvLike | null> {
  try {
    const { env } = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ 'cloudflare:workers');
    return ((env as unknown as { VINEXT_KV_CACHE?: KvLike }).VINEXT_KV_CACHE) ?? null;
  } catch {
    return null; // Node dev / tests: no bindings, no cache.
  }
}

export async function cmsVersion(kv?: KvLike | null): Promise<string> {
  const now = Date.now();
  if (memVersion && memVersion.expiresAt > now) {
    return memVersion.value;
  }
  const edgeCache = getEdgeCache();
  if (edgeCache) {
    try {
      const cached = await edgeCache.match(edgeCacheRequest('meta', VERSION_KEY));
      if (cached) {
        const ver = (await cached.text()) || '0';
        memVersion = { value: ver, expiresAt: now + MEM_VERSION_TTL_MS };
        return ver;
      }
    } catch { /* fall through to KV */ }
  }
  if (!kv) return memVersion?.value ?? '0';
  try {
    const ver = (await kv.get(VERSION_KEY, { type: 'text', cacheTtl: EDGE_VERSION_TTL_SECONDS })) ?? '0';
    memVersion = { value: ver, expiresAt: now + MEM_VERSION_TTL_MS };
    if (edgeCache) {
      await runInBackground(
        edgeCache.put(
          edgeCacheRequest('meta', VERSION_KEY),
          new Response(ver, {
            headers: {
              'content-type': 'text/plain; charset=utf-8',
              'cache-control': `public, max-age=${EDGE_VERSION_TTL_SECONDS}`,
            },
          }),
        ),
      );
    }
    return ver;
  } catch {
    return memVersion?.value ?? '0';
  }
}

export async function bumpCmsVersion(kv?: KvLike | null): Promise<void> {
  const next = Date.now().toString(36);
  memVersion = { value: next, expiresAt: Date.now() + MEM_VERSION_TTL_MS };
  memData.clear();
  const edgeCache = getEdgeCache();
  if (edgeCache) {
    await edgeCache.delete(edgeCacheRequest('meta', VERSION_KEY)).catch(() => undefined);
  }
  if (kv) {
    await kv.put(VERSION_KEY, next);
  }
}

function rememberInMemory(key: string, value: unknown, ttlSeconds: number, now = Date.now()) {
  if (memData.size >= MEM_DATA_MAX_ENTRIES) {
    const oldest = memData.keys().next().value;
    if (oldest) memData.delete(oldest);
  }
  const ttlMs = Math.min(MAX_MEM_DATA_TTL_MS, Math.max(MIN_MEM_DATA_TTL_MS, ttlSeconds * 1000));
  memData.set(key, { value, expiresAt: now + ttlMs });
}

/** Keep background cache writes alive after the response without making the render wait for them. */
async function runInBackground(task: Promise<unknown>): Promise<void> {
  const guarded = task.catch(() => undefined);
  try {
    const mod = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ 'cloudflare:workers')) as {
      waitUntil?: (promise: Promise<unknown>) => void;
    };
    if (typeof mod.waitUntil === 'function') {
      mod.waitUntil(guarded);
      return;
    }
  } catch { /* not running in Workers */ }
  void guarded;
}

/** Cache a JSON-serialisable loader result (including `null`) for `ttlSeconds` in isolate memory + Cloudflare Cache API. */
export async function cachedJson<T>(
  name: string,
  ttlSeconds: number,
  loader: () => Promise<T>,
  isFresh?: (value: T) => boolean,
): Promise<T> {
  const kv = await getCacheKv();
  const edgeCache = getEdgeCache();
  if (!kv && !edgeCache) return loader();
  const ver = await cmsVersion(kv);
  const key = `citilap:${BUILD_ID}:${ver}:${name}`;
  const memHit = memData.get(key);
  if (memHit && memHit.expiresAt > Date.now()) {
    const candidate = memHit.value as T;
    if (!isFresh || isFresh(candidate)) {
      return candidate;
    }
  }
  // Note: no cross-request promise sharing here; Workers ties I/O to the request that started it
  // and aborted prefetches would leave other waiters hanging. React `cache()` dedupes per request.
  if (edgeCache) {
    try {
      const cached = await edgeCache.match(edgeCacheRequest('json', key));
      if (cached) {
        const hit = (await cached.json()) as { v: T } | null;
        if (hit && 'v' in hit && (!isFresh || isFresh(hit.v))) {
          rememberInMemory(key, hit.v, ttlSeconds);
          return hit.v;
        }
      }
    } catch { /* fall through to loader */ }
  }
  const value = await loader();
  rememberInMemory(key, value, ttlSeconds);
  if (edgeCache) {
    const effectiveTtl = Math.max(MIN_CACHE_TTL_SECONDS, ttlSeconds);
    // Cache writes are best effort and must not delay the response.
    await runInBackground(
      edgeCache.put(
        edgeCacheRequest('json', key),
        new Response(JSON.stringify({ v: value ?? null }), {
          headers: {
            'content-type': 'application/json',
            'cache-control': `public, max-age=${effectiveTtl}`,
          },
        }),
      ),
    );
  }
  return value;
}

