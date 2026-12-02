import { withAdminContext } from '@/server/admin-request-context';
import { mediaAdmin } from '@/server/media-http';
import {
  deleteConfigGroup,
  getConfigGroupDetail,
  updateConfigGroup,
} from '@/server/services/product-config-group.service';

type RouteContext = { params: Promise<{ id: string }> };

async function GETHandler(request: Request, { params }: RouteContext) {
  const { id } = await params;
  return mediaAdmin(request, false, env => getConfigGroupDetail(env.DB, id));
}

async function PUTHandler(request: Request, { params }: RouteContext) {
  const { id } = await params;
  return mediaAdmin(request, true, async env => updateConfigGroup(env, id, await request.json()));
}

async function DELETEHandler(request: Request, { params }: RouteContext) {
  const { id } = await params;
  return mediaAdmin(request, true, env => deleteConfigGroup(env, id));
}

export const GET = withAdminContext(GETHandler);
export const PUT = withAdminContext(PUTHandler);
export const DELETE = withAdminContext(DELETEHandler);
