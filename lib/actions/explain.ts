'use server';

import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { explainSessionPlacement } from '@/lib/scheduler';
import { getSessionContext } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { getScheduleExplainContext } from '@/lib/supabase/queries/explain';
import type { ExplainPanelData } from '@/lib/schedule/explain';
import { resolveLocale } from '@/lib/locale';

const explainSessionInputSchema = z.object({
  scheduleId: z.string().uuid(),
  sessionId: z.string().uuid(),
  locale: z.enum(['en', 'ar']).optional(),
});

export type ExplainSessionResult =
  { ok: true; data: ExplainPanelData } | { ok: false; code: string };

/**
 * Recompute the engine explanation for one placed (or unscheduled)
 * session of a saved schedule, on demand. Any organization member —
 * including viewers — may read explanations; nothing is written.
 */
export async function explainSessionAction(input: unknown): Promise<ExplainSessionResult> {
  const parsed = explainSessionInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalidInput' };
  if (!env.isSupabaseConfigured) return { ok: false, code: 'notConfigured' };

  const context = await getSessionContext();
  if (!context?.active) return { ok: false, code: 'notAuthenticated' };

  const locale = resolveLocale(parsed.data.locale ?? null);
  const tSchedules = await getTranslations({ locale, namespace: 'Schedules' });
  const tDays = await getTranslations({ locale, namespace: 'Days' });
  const weekdayKeys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
  const result = await getScheduleExplainContext(
    context.active.organization.id,
    parsed.data.scheduleId,
    locale,
    {
      weekdayName: (day) => tDays(weekdayKeys[day] ?? 'sun'),
      periodLabel: (period) => tSchedules('periodLabel', { period: period + 1 }),
    },
  );
  if (result.status === 'not_found') return { ok: false, code: 'notFound' };
  if (result.status === 'error') return { ok: false, code: 'generic' };

  const { context: explainContext } = result;
  const explained = explainSessionPlacement(
    explainContext.input,
    explainContext.placements,
    parsed.data.sessionId,
  );
  if (!explained) return { ok: false, code: 'notFound' };

  const dayLabels: Record<string, string> = {};
  for (const [day, label] of Object.entries(explainContext.dayLabels)) dayLabels[day] = label;

  return {
    ok: true,
    data: {
      sessionId: explained.sessionId,
      sessionLabel: explainContext.sessionLabels[explained.sessionId] ?? explained.sessionId,
      scheduled: explained.scheduled,
      chosenSlot: explained.chosenSlot,
      blockedSlots: explained.blockedSlots,
      conflictingNeighbors: explained.conflictingNeighbors,
      constraintHits: explained.constraintHits,
      alternatives: explained.alternatives,
      ...(explained.room ? { room: explained.room } : {}),
      unscheduledReasons: explained.scheduled
        ? []
        : (explainContext.unscheduledReasonsBySession[explained.sessionId] ?? []),
      dayLabels,
      periodLabels: explainContext.periodLabels,
      labels: {
        sessions: explainContext.sessionLabels,
        rooms: explainContext.roomLabels,
        doctors: explainContext.doctorLabels,
        groups: explainContext.groupLabels,
      },
    },
  };
}
