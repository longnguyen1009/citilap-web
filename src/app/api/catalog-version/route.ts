import { getCachedCatalogState } from '@/server/services/storefront-cms.service';

export async function GET() {
  try {
    const state = await getCachedCatalogState();
    return Response.json(state, {
      headers: {
        'Cache-Control': 'public, max-age=15, s-maxage=30, stale-while-revalidate=60',
      },
    });
  } catch {
    return Response.json({ error: 'Catalog unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
