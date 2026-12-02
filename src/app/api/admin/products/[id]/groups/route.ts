import { withAdminContext } from '@/server/admin-request-context';
import { mediaAdmin } from '@/server/media-http';
import {
  getProductGroupMembership,
  setProductGroupMembership,
} from '@/server/services/product-config-group.service';

type RouteContext = { params: Promise<{ id: string }> };

async function GETHandler(request: Request, { params }: RouteContext) {
  const { id } = await params;
  return mediaAdmin(request, false, env => getProductGroupMembership(env.DB, id));
}

async function PUTHandler(request: Request, { params }: RouteContext) {
  const { id } = await params;
  return mediaAdmin(request, true, async env => setProductGroupMembership(env, id, await request.json()));
}

export const GET = withAdminContext(GETHandler);
export const PUT = withAdminContext(PUTHandler);
