import { withAdminContext } from '@/server/admin-request-context';
import { mediaAdmin } from '@/server/media-http';
import {
  applySuggestedConfigGroups,
  createConfigGroup,
  listConfigGroups,
  listProductsForGrouping,
  suggestAutoConfigGroups,
} from '@/server/services/product-config-group.service';

async function GETHandler(request: Request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get('mode') || 'groups';
  const q = url.searchParams.get('q') || '';
  const brandId = url.searchParams.get('brandId') || '';

  if (mode === 'suggestions') {
    return mediaAdmin(request, false, env => suggestAutoConfigGroups(env.DB));
  }
  if (mode === 'products') {
    const onlyUngrouped = url.searchParams.get('onlyUngrouped') === '1';
    const limit = Number(url.searchParams.get('limit') || '80');
    return mediaAdmin(request, false, env =>
      listProductsForGrouping(env.DB, { q, brandId, onlyUngrouped, limit })
    );
  }
  return mediaAdmin(request, false, env => listConfigGroups(env.DB, { q, brandId }));
}

async function POSTHandler(request: Request) {
  return mediaAdmin(request, true, async env => {
    const body = await request.json();
    if (body && typeof body === 'object' && body.action === 'apply-suggestions') {
      return applySuggestedConfigGroups(env, body);
    }
    return createConfigGroup(env, body);
  });
}

export const GET = withAdminContext(GETHandler);
export const POST = withAdminContext(POSTHandler);
