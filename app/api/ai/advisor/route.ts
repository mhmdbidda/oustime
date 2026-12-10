import { advisorSuggestionsAction } from '@/lib/actions/ai';
import { postAiRoute } from '@/app/api/ai/shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST { scheduleId, sessionId, locale } -> engine-validated fixes for an unscheduled session. */
export async function POST(request: Request) {
  return postAiRoute(request, (body) => advisorSuggestionsAction(body));
}
