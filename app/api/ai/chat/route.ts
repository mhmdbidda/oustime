import { chatAction } from '@/lib/actions/ai';
import { postAiRoute } from '@/app/api/ai/shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST { scheduleId, locale, messages } -> assistant reply with validated proposals. */
export async function POST(request: Request) {
  return postAiRoute(request, (body) => chatAction(body));
}
