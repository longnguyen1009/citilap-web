import { mediaEnvironment, mediaFailure } from '@/server/media-http';
import { publicStudio } from '@/server/services/product-studio.service';
export async function GET(_request: Request, context: { params: Promise<{ slug: string }> }) {
  try { const { slug } = await context.params; return Response.json({ success: true, data: await publicStudio((await mediaEnvironment()).DB, slug) }, { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=120, stale-while-revalidate=300' } }); }
  catch (error) { return mediaFailure(error); }
}
