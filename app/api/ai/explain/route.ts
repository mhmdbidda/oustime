import { explainNarrativeAction } from '@/lib/actions/ai';
import { postAiRoute } from '@/app/api/ai/shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST { scheduleId, sessionId, locale } -> plain-language explanation of the engine decision. */
export async function POST(request: Request) {
  return postAiRoute(request, (body) => explainNarrativeAction(body));
}
