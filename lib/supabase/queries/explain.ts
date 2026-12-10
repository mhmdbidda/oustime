import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { getGenerationSource } from '@/lib/supabase/queries/generation';
import { getDataLookups } from '@/lib/supabase/queries/data';
import { getScheduleEntries } from '@/lib/supabase/queries/schedule-editor';
import { mapSourceToSchedulerInput, parseRunStats } from '@/lib/generation/mapper';
import { applyEntryLocks, placementsFromEntries } from '@/lib/schedule/editor';
import { examDateIso } from '@/lib/schedule/views';
import type { PlacementInput, SchedulerInput } from '@/lib/scheduler/types';
import type { Database, Schedule } from '@/types/database';
import type { Locale } from '@/i18n/routing';

export interface ScheduleExplainLabels {
  weekdayName: (day: number) => string;
  periodLabel: (period: number) => string;
}

/**
 * Everything the Phase 6 explanation/graph tooling needs for one saved
 * schedule: the mapped engine input (with entry locks applied exactly
 * as the editor applies them), the stored placements, display labels,
 * and slot labels. Explanations themselves are recomputed on demand by
 * the caller — they are never stored.
 */
export interface ScheduleExplainContext {
  schedule: Schedule;
  input: SchedulerInput;
  placements: PlacementInput[];
  dayLabels: Record<number, string>;
  periodLabels: string[];
  sessionLabels: Record<string, string>;
  sessionShortLabels: Record<string, string>;
  roomLabels: Record<string, string>;
  doctorLabels: Record<string, string>;
  groupLabels: Record<string, string>;
  unscheduledReasonsBySession: Record<string, string[]>;
}

export type ScheduleExplainContextResult =
  { status: 'ok'; context: ScheduleExplainContext } | { status: 'not_found' } | { status: 'error' };

function localizedName(
  locale: Locale,
  name: string | null | undefined,
  nameAr: string | null | undefined,
): string {
  if (locale === 'ar' && nameAr) return nameAr;
  return name ?? '';
}

export async function getScheduleExplainContext(
  organizationId: string,
  scheduleId: string,
  locale: Locale,
  labels: ScheduleExplainLabels,
): Promise<ScheduleExplainContextResult> {
  const supabase = await createClient();
  const { data: scheduleData, error: scheduleError } = await supabase
    .from('schedules')
    .select('*')
    .eq('organization_id', organizationId)
    .eq('id', scheduleId)
    .maybeSingle();
  if (scheduleError) return { status: 'error' };
  if (!scheduleData) return { status: 'not_found' };
  const schedule = scheduleData as Schedule;

  const [source, entryResult, runResult, lookups] = await Promise.all([
    getGenerationSource(organizationId),
    getScheduleEntries(organizationId, scheduleId),
    supabase
      .from('scheduler_runs')
      .select('stats')
      .eq('organization_id', organizationId)
      .eq('schedule_id', scheduleId)
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    getDataLookups(organizationId),
  ]);

  if (source.status === 'error' || entryResult.status === 'error' || runResult.error) {
    return { status: 'error' };
  }

  const mapped = mapSourceToSchedulerInput(source.source, { mode: schedule.mode });
  const entries = entryResult.entries;
  const input = applyEntryLocks(mapped.input, entries);
  const placements = placementsFromEntries(entries);
  const run = parseRunStats(
    (runResult.data?.stats ?? null) as
      Database['public']['Tables']['scheduler_runs']['Row']['stats'] | null,
  );

  const courseById = new Map(lookups.courses.map((course) => [course.id, course]));
  const sessionRowById = new Map(source.source.sessions.map((row) => [row.id, row]));

  const sessionLabels: Record<string, string> = {};
  const sessionShortLabels: Record<string, string> = {};
  for (const session of mapped.input.sessions) {
    const row = sessionRowById.get(session.id);
    const course = row ? courseById.get(row.course_id) : undefined;
    const courseName = course
      ? localizedName(locale, course.name, course.nameAr)
      : localizedName(locale, row?.course_id ?? null, null);
    const code = course?.code ?? '';
    sessionLabels[session.id] = [code, courseName].filter(Boolean).join(' · ') || session.id;
    sessionShortLabels[session.id] = code || session.id;
  }

  const roomLabels: Record<string, string> = {};
  for (const room of lookups.rooms) {
    const name = localizedName(locale, room.name, room.nameAr);
    roomLabels[room.id] = [room.code, name].filter(Boolean).join(' · ') || room.id;
  }
  const doctorLabels: Record<string, string> = {};
  for (const doctor of lookups.doctors) {
    doctorLabels[doctor.id] = localizedName(locale, doctor.name, doctor.nameAr) || doctor.id;
  }
  const groupLabels: Record<string, string> = {};
  for (const group of lookups.groups) {
    const name = localizedName(locale, group.name, group.nameAr);
    groupLabels[group.id] = [group.code, name].filter(Boolean).join(' · ') || group.id;
  }

  const dayLabels: Record<number, string> = {};
  if (schedule.mode === 'exam' && mapped.examStartDate) {
    for (const day of mapped.days) {
      const iso = examDateIso(mapped.examStartDate, day);
      dayLabels[day] = iso
        ? new Intl.DateTimeFormat(locale, {
            weekday: 'short',
            month: 'short',
            day: 'numeric',
          }).format(new Date(`${iso}T00:00:00Z`))
        : String(day);
    }
  } else if (schedule.mode === 'exam') {
    for (const day of mapped.days) dayLabels[day] = String(day);
  } else {
    for (const day of mapped.days) dayLabels[day] = labels.weekdayName(day);
  }

  const periodLabels = Array.from({ length: mapped.periodsPerDay }, (_, period) =>
    labels.periodLabel(period),
  );

  const unscheduledReasonsBySession: Record<string, string[]> = {};
  for (const entry of run.unscheduled) {
    unscheduledReasonsBySession[entry.sessionId] = [...entry.reasons];
  }

  return {
    status: 'ok',
    context: {
      schedule,
      input,
      placements,
      dayLabels,
      periodLabels,
      sessionLabels,
      sessionShortLabels,
      roomLabels,
      doctorLabels,
      groupLabels,
      unscheduledReasonsBySession,
    },
  };
}
