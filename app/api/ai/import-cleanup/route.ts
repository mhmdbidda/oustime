import { importCleanupAction } from '@/lib/actions/ai';
import { postAiRoute } from '@/app/api/ai/shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST { entity, mapping, rows, locale } -> accept/reject cleanup suggestions. */
export async function POST(request: Request) {
  return postAiRoute(request, (body) => importCleanupAction(body), {
    maxBytes: 8 * 1024 * 1024,
  });
}
