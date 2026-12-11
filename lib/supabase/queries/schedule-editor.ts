import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { getGenerationSource } from '@/lib/supabase/queries/generation';
import {
  mapSourceToSchedulerInput,
  parseRunStats,
  type StoredRunSummary,
} from '@/lib/generation/mapper';
import {
  applyEntryLocks,
  placementsFromEntries,
  summarizeValidation,
  type EditorValidationSummary,
  type ScheduleEditorEntry,
} from '@/lib/schedule/editor';
import { setMappedInput } from '@/lib/generation/mapped-input-cache';
import { examDateIso } from '@/lib/schedule/views';
import { validateSchedule, type SchedulerInput, type SessionKind } from '@/lib/scheduler';
import type { Database, Schedule } from '@/types/database';
import type { Locale } from '@/i18n/routing';

type SessionRow = Database['public']['Tables']['sessions']['Row'];

export interface EditorSessionInfo {
  id: string;
  courseCode: string;
  courseName: string;
  kind: SessionKind;
  durationPeriods: number;
  doctorId: string | null;
  doctorName: string;
  groupIds: string[];
  groupsLabel: string;
  expectedStudents: number | null;
}

export interface EditorRoomInfo {
  id: string;
  code: string;
  name: string;
  type: string;
  capacity: number;
  buildingName: string;
  active: boolean;
}

export interface ScheduleEditorData {
  schedule: Schedule;
  entries: ScheduleEditorEntry[];
  unscheduled: Array<{ sessionId: string; label: string; reasons: string[] }>;
  sessions: EditorSessionInfo[];
  rooms: EditorRoomInfo[];
  /** id -> localized label maps for the Explain Why panel. */
  doctorLabels: Record<string, string>;
  groupLabels: Record<string, string>;
  input: SchedulerInput;
  validation: EditorValidationSummary;
  run: StoredRunSummary;
  days: number[];
  dayLabels: Record<number, string>;
  periodsPerDay: number;
  periodLabels: string[];
  versions: Schedule[];
}

export type ScheduleEditorResult =
  { status: 'ok'; data: ScheduleEditorData } | { status: 'not_found' } | { status: 'error' };

export interface EditorLabels {
  weekdayName: (day: number) => string;
  periodLabel: (period: number) => string;
}

function localizedName(
  locale: Locale,
  name: string | null | undefined,
  nameAr: string | null | undefined,
): string {
  if (locale === 'ar' && nameAr) return nameAr;
  return name ?? '';
}

export async function getScheduleEntries(
  organizationId: string,
  scheduleId: string,
): Promise<{ status: 'ok'; entries: ScheduleEditorEntry[] } | { status: 'error' }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('schedule_entries')
    .select('session_id, day, period, room_id, locked')
    .eq('organization_id', organizationId)
    .eq('schedule_id', scheduleId)
    .order('day', { ascending: true })
    .order('period', { ascending: true })
    .limit(5000);
  if (error) return { status: 'error' };
  return {
    status: 'ok',
    entries: (data ?? []).map((row) => ({
      sessionId: row.session_id,
      day: row.day,
      period: row.period,
      roomId: row.room_id,
      locked: row.locked,
    })),
  };
}

export interface ScheduleVersionSummary {
  versions: Schedule[];
  schedule: Schedule;
}

export async function getScheduleVersions(
  organizationId: string,
  scheduleId: string,
): Promise<
  { status: 'ok'; data: ScheduleVersionSummary } | { status: 'not_found' } | { status: 'error' }
> {
  const supabase = await createClient();
  const { data: schedule, error } = await supabase
    .from('schedules')
    .select('*')
    .eq('organization_id', organizationId)
    .eq('id', scheduleId)
    .maybeSingle();
  if (error) return { status: 'error' };
  if (!schedule) return { status: 'not_found' };

  const { data: versions, error: versionsError } = await supabase
    .from('schedules')
    .select('*')
    .eq('organization_id', organizationId)
    .eq('name', schedule.name)
    .eq('mode', schedule.mode)
    .order('version', { ascending: false })
    .limit(100);
  if (versionsError) return { status: 'error' };

  return {
    status: 'ok',
    data: { schedule: schedule as Schedule, versions: (versions ?? []) as Schedule[] },
  };
}

export async function getScheduleSnapshots(
  organizationId: string,
  scheduleIds: readonly string[],
): Promise<
  | {
      status: 'ok';
      schedules: Schedule[];
      entries: Record<string, ScheduleEditorEntry[]>;
    }
  | { status: 'error' }
> {
  const supabase = await createClient();
  const { data: schedules, error } = await supabase
    .from('schedules')
    .select('*')
    .eq('organization_id', organizationId)
    .in('id', [...scheduleIds]);
  if (error) return { status: 'error' };

  const entries: Record<string, ScheduleEditorEntry[]> = {};
  await Promise.all(
    scheduleIds.map(async (id) => {
      const result = await getScheduleEntries(organizationId, id);
      if (result.status === 'error') throw new Error('entries_failed');
      entries[id] = result.entries;
    }),
  ).catch(() => null);
  if (Object.keys(entries).length !== scheduleIds.length) return { status: 'error' };

  return { status: 'ok', schedules: (schedules ?? []) as Schedule[], entries };
}

export async function getScheduleEditorData(
  organizationId: string,
  scheduleId: string,
  locale: Locale,
  labels: EditorLabels,
): Promise<ScheduleEditorResult> {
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

  const [source, entryResult, runResult, versionsResult] = await Promise.all([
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
    supabase
      .from('schedules')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('name', schedule.name)
      .eq('mode', schedule.mode)
      .order('version', { ascending: false })
      .limit(100),
  ]);

  if (
    source.status === 'error' ||
    entryResult.status === 'error' ||
    runResult.error ||
    versionsResult.error
  ) {
    return { status: 'error' };
  }

  const mapped = mapSourceToSchedulerInput(source.source, { mode: schedule.mode });
  // Prime the shared mapped-input cache so the first editor save reuses
  // this mapping instead of reloading every source table.
  setMappedInput(organizationId, schedule.mode, mapped.input);
  const entries = entryResult.entries;
  const input = applyEntryLocks(mapped.input, entries);
  const validation = summarizeValidation(validateSchedule(input, placementsFromEntries(entries)));
  const run = parseRunStats(
    (runResult.data?.stats ?? null) as
      Database['public']['Tables']['scheduler_runs']['Row']['stats'] | null,
  );

  const sessionRows = new Map<string, SessionRow>(
    source.source.sessions.map((row) => [row.id, row]),
  );
  const courseById = new Map(source.source.courses.map((course) => [course.id, course]));
  const doctorById = new Map(source.source.doctors.map((doctor) => [doctor.id, doctor]));
  const groupById = new Map(source.source.groups.map((group) => [group.id, group]));
  const groupsBySession = new Map<string, string[]>();
  for (const link of source.source.sessionGroups) {
    const list = groupsBySession.get(link.session_id) ?? [];
    list.push(link.group_id);
    groupsBySession.set(link.session_id, list);
  }

  const sessions: EditorSessionInfo[] = mapped.input.sessions.flatMap((session) => {
    const row = sessionRows.get(session.id);
    if (!row) return [];
    const course = courseById.get(row.course_id);
    const doctor = row.doctor_id ? doctorById.get(row.doctor_id) : undefined;
    const groupLabel = (groupsBySession.get(session.id) ?? [])
      .map((groupId) => groupById.get(groupId))
      .filter((group): group is NonNullable<typeof group> => Boolean(group))
      .map((group) => `${group.code} · ${localizedName(locale, group.name, group.name_ar)}`)
      .join(', ');
    return [
      {
        id: session.id,
        courseCode: course?.code ?? '',
        courseName: course ? localizedName(locale, course.name, course.name_ar) : row.course_id,
        kind: row.kind,
        durationPeriods: row.duration_periods,
        doctorId: row.doctor_id,
        doctorName: doctor ? localizedName(locale, doctor.full_name, doctor.full_name_ar) : '',
        groupIds: [...session.groupIds],
        groupsLabel: groupLabel,
        expectedStudents: session.expectedStudents ?? null,
      },
    ];
  });

  const buildingName = new Map(
    source.source.buildings.map((building) => [
      building.id,
      localizedName(locale, building.name, building.name_ar),
    ]),
  );
  const rooms: EditorRoomInfo[] = source.source.rooms
    .map((room) => ({
      id: room.id,
      code: room.code,
      name: localizedName(locale, room.name, room.name_ar),
      type: room.type,
      capacity: room.capacity,
      buildingName: room.building_id ? (buildingName.get(room.building_id) ?? '') : '',
      active: room.active,
    }))
    .sort((a, b) => a.code.localeCompare(b.code));

  const sessionInfoById = new Map(sessions.map((session) => [session.id, session]));
  const unscheduled = run.unscheduled.map((entry) => {
    const info = sessionInfoById.get(entry.sessionId);
    return {
      sessionId: entry.sessionId,
      label: info ? `${info.courseCode} · ${info.courseName}` : entry.sessionId,
      reasons: entry.reasons,
    };
  });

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

  const doctorLabels: Record<string, string> = {};
  for (const doctor of source.source.doctors) {
    doctorLabels[doctor.id] =
      localizedName(locale, doctor.full_name, doctor.full_name_ar) || doctor.id;
  }
  const groupLabels: Record<string, string> = {};
  for (const group of source.source.groups) {
    const name = localizedName(locale, group.name, group.name_ar);
    groupLabels[group.id] = [group.code, name].filter(Boolean).join(' · ') || group.id;
  }

  return {
    status: 'ok',
    data: {
      schedule,
      entries,
      unscheduled,
      sessions,
      rooms,
      doctorLabels,
      groupLabels,
      input,
      validation,
      run,
      days: mapped.days,
      dayLabels,
      periodsPerDay: mapped.periodsPerDay,
      periodLabels,
      versions: (versionsResult.data ?? []) as Schedule[],
    },
  };
}
