import { parseConstraintTextAction } from '@/lib/actions/ai';
import { postAiRoute } from '@/app/api/ai/shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST natural-language rule text -> validated constraint proposals (nothing saved). */
export async function POST(request: Request) {
  return postAiRoute(request, (body) => parseConstraintTextAction(body));
}
