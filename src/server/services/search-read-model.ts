import type { D1Database } from '@cloudflare/workers-types';
import type { SearchFilterOptions, SearchResult } from './search.service';
import { cachedJson } from '../cache/kv-cache';

const SEARCH_CACHE_TTL_SECONDS = 120;

/**
 * Serves paginated search/category results using isolate memory + Cloudflare Cache API (`cachedJson`)
 * instead of materializing/evicting rows in D1 `SearchResultSet`/`SearchResultItem`.
 * Relying solely on `cachedJson` avoids double-buffering full catalog results in Worker RAM
 * and guarantees instant invalidation on `bumpCmsVersion()`.
 */
export async function readSearchPage(
  _db: D1Database,
  options: SearchFilterOptions,
  _at: Date,
  compute: () => Promise<SearchResult>,
): Promise<SearchResult> {
  const { page: requestedPage, limit, ...filters } = options;
  const page = Math.max(1, Math.floor(Number(requestedPage) || 1));
  const pageSize = Math.min(48, Math.max(1, Math.floor(Number(limit) || 12)));
  const offset = (page - 1) * pageSize;

  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(['search-v10', filters])),
  );
  const key = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');

  const fullResult = await cachedJson<SearchResult>(
    `search-page:${key}`,
    SEARCH_CACHE_TTL_SECONDS,
    compute,
  );

  return {
    ...fullResult,
    page,
    pageSize,
    totalPages: Math.ceil(fullResult.totalCount / pageSize),
    products: fullResult.products.slice(offset, offset + pageSize),
  };
}
