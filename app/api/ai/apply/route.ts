import { applyAiSuggestionAction } from '@/lib/actions/ai';
import { postAiRoute } from '@/app/api/ai/shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST validated placement changes -> applies only after `validateSchedule` passes on the server. */
export async function POST(request: Request) {
  return postAiRoute(request, (body) => applyAiSuggestionAction(body));
}
