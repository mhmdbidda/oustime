import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { getDataLookups } from '@/lib/supabase/queries/data';
import type { DataLookups } from '@/lib/data/options';
import {
  parseRunStats,
  type GenerationSourceRows,
  type StoredRunSummary,
} from '@/lib/generation/mapper';
import type {
  FocusOption,
  ScheduleViewEntry,
  ScheduleViewKind,
} from '@/lib/schedule/views';
import { examDateIso } from '@/lib/schedule/views';
import type { Database, Schedule } from '@/types/database';
import type { Locale } from '@/i18n/routing';
import type { SessionKind } from '@/lib/scheduler/types';

type SupabaseClient = Awaited<ReturnType<typeof createClient>>;

const PAGE_SIZE = 1000;

interface PageOutcome {
  rows: Record<string, unknown>[];
  error: boolean;
}

/**
 * Fetch every row of a table for an organization in stable order,
 * paging past Supabase's default 1000-row limit so very large inputs
 * reach the engine complete.
 */
async function fetchAllRows(
  supabase: SupabaseClient,
  table: string,
  organizationId: string,
  orderColumn: string,
  extraFilter?: { column: string; values: string[] },
): Promise<PageOutcome> {
  const rows: Record<string, unknown>[] = [];
  let from = 0;
  for (;;) {
    let builder = supabase
      .from(table as never)
      .select('*')
      .eq('organization_id', organizationId)
      .order(orderColumn, { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (extraFilter) {
      builder = builder.in(extraFilter.column, extraFilter.values);
    }
    const { data, error } = await builder;
    if (error) return { rows: [], error: true };
    const page = (data ?? []) as unknown as Record<string, unknown>[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }
  return { rows, error: false };
}

function asRows<T>(rows: readonly Record<string, unknown>[]): readonly T[] {
  return rows as unknown as T[];
}

export type GenerationSourceResult =
  | { status: 'ok'; source: GenerationSourceRows }
  | { status: 'error' };

export async function getGenerationSource(
  organizationId: string,
): Promise<GenerationSourceResult> {
  const supabase = await createClient();

  const [
    sessions,
    sessionGroups,
    doctors,
    rooms,
    buildings,
    groups,
    students,
    courses,
    enrollments,
    doctorUnavailability,
    roomUnavailability,
    constraints,
    doctorPreferences,
    timeConfigResult,
    examConfigResult,
  ] = await Promise.all([
    fetchAllRows(supabase, 'sessions', organizationId, 'created_at'),
    fetchAllRows(supabase, 'session_groups', organizationId, 'session_id'),
    fetchAllRows(supabase, 'doctors', organizationId, 'full_name'),
    fetchAllRows(supabase, 'rooms', organizationId, 'code'),
    fetchAllRows(supabase, 'buildings', organizationId, 'code'),
    fetchAllRows(supabase, 'student_groups', organizationId, 'code'),
    fetchAllRows(supabase, 'students', organizationId, 'student_number'),
    fetchAllRows(supabase, 'courses', organizationId, 'code'),
    fetchAllRows(supabase, 'enrollments', organizationId, 'created_at'),
    fetchAllRows(supabase, 'doctor_unavailability', organizationId, 'doctor_id'),
    fetchAllRows(supabase, 'room_unavailability', organizationId, 'room_id'),
    fetchAllRows(supabase, 'constraints', organizationId, 'created_at'),
    fetchAllRows(supabase, 'doctor_preferences', organizationId, 'doctor_id'),
    supabase
      .from('time_config')
      .select('*')
      .eq('organization_id', organizationId)
      .maybeSingle(),
    supabase
      .from('exam_config')
      .select('*')
      .eq('organization_id', organizationId)
      .maybeSingle(),
  ]);

  const outcomes = [
    sessions,
    sessionGroups,
    doctors,
    rooms,
    buildings,
    groups,
    students,
    courses,
    enrollments,
    doctorUnavailability,
    roomUnavailability,
    constraints,
    doctorPreferences,
  ];
  if (outcomes.some((outcome) => outcome.error) || timeConfigResult.error || examConfigResult.error) {
    return { status: 'error' };
  }

  return {
    status: 'ok',
    source: {
      sessions: asRows(sessions.rows),
      sessionGroups: asRows(sessionGroups.rows),
      doctors: asRows(doctors.rows),
      rooms: asRows(rooms.rows),
      buildings: asRows(buildings.rows),
      groups: asRows(groups.rows),
      students: asRows(students.rows),
      courses: asRows(courses.rows),
      enrollments: asRows(enrollments.rows),
      doctorUnavailability: asRows(doctorUnavailability.rows),
      roomUnavailability: asRows(roomUnavailability.rows),
      constraints: asRows(constraints.rows),
      doctorPreferences: asRows(doctorPreferences.rows),
      timeConfig: (timeConfigResult.data ?? null) as GenerationSourceRows['timeConfig'],
      examConfig: (examConfigResult.data ?? null) as GenerationSourceRows['examConfig'],
    },
  };
}

const scheduleColumns = '*' as const;

export async function listSchedules(
  organizationId: string,
): Promise<{ status: 'ok'; schedules: Schedule[] } | { status: 'error' }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('schedules')
    .select(scheduleColumns)
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) return { status: 'error' };
  return { status: 'ok', schedules: (data ?? []) as Schedule[] };
}

export interface ScheduleDetail {
  schedule: Schedule;
  entries: ScheduleViewEntry[];
  unscheduled: Array<{
    sessionId: string;
    label: string;
    kind: SessionKind | null;
    reasons: string[];
  }>;
  run: StoredRunSummary;
  runId: string | null;
  days: number[];
  dayLabels: Record<number, string>;
  periodsPerDay: number;
  periodLabels: string[];
  periodLengthMinutes: number;
  dayStartTime: string | null;
  examStartDate: string | null;
  focusOptions: Record<ScheduleViewKind, FocusOption[]>;
  lookups: DataLookups;
}

export type ScheduleDetailResult =
  | { status: 'ok'; detail: ScheduleDetail }
  | { status: 'not_found' }
  | { status: 'error' };

function localizedName(
  locale: Locale,
  name: string | null | undefined,
  nameAr: string | null | undefined,
): string {
  if (locale === 'ar' && nameAr) return nameAr;
  return name ?? '';
}

function formatMinutes(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60) % 24;
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function parseStartMinutes(dayStartTime: string | null): number {
  if (!dayStartTime) return 8 * 60;
  const match = /^(\d{1,2}):(\d{2})/.exec(dayStartTime);
  if (!match) return 8 * 60;
  return Number(match[1]) * 60 + Number(match[2]);
}

export async function getScheduleDetail(
  organizationId: string,
  scheduleId: string,
  locale: Locale,
  labels: {
    weekdayName: (day: number) => string;
    periodLabel: (period: number) => string;
    slotLabel: (period: number) => string;
  },
): Promise<ScheduleDetailResult> {
  const supabase = await createClient();

  const { data: scheduleData, error: scheduleError } = await supabase
    .from('schedules')
    .select(scheduleColumns)
    .eq('organization_id', organizationId)
    .eq('id', scheduleId)
    .maybeSingle();
  if (scheduleError) return { status: 'error' };
  if (!scheduleData) return { status: 'not_found' };
  const schedule = scheduleData as unknown as Schedule;

  const lookups = await getDataLookups(organizationId);

  const [entryOutcome, runResult, timeConfigResult, examConfigResult] = await Promise.all([
    fetchAllRows(supabase, 'schedule_entries', organizationId, 'day', {
      column: 'schedule_id',
      values: [scheduleId],
    }),
    supabase
      .from('scheduler_runs')
      .select('id, algorithm, seed, status, stats, score, started_at, finished_at')
      .eq('organization_id', organizationId)
      .eq('schedule_id', scheduleId)
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('time_config')
      .select('*')
      .eq('organization_id', organizationId)
      .maybeSingle(),
    supabase
      .from('exam_config')
      .select('*')
      .eq('organization_id', organizationId)
      .maybeSingle(),
  ]);

  if (entryOutcome.error || runResult.error || timeConfigResult.error || examConfigResult.error) {
    return { status: 'error' };
  }

  type EntryRow = Database['public']['Tables']['schedule_entries']['Row'];
  const entryRows = entryOutcome.rows as unknown as EntryRow[];
  const run = parseRunStats(
    (runResult.data?.stats ?? null) as Database['public']['Tables']['scheduler_runs']['Row']['stats'] | null,
  );

  const sessionIds = [
    ...new Set([
      ...entryRows.map((entry) => entry.session_id),
      ...run.unscheduled.map((entry) => entry.sessionId),
    ]),
  ];

  const sessionOutcome =
    sessionIds.length > 0
      ? await fetchAllRows(supabase, 'sessions', organizationId, 'created_at', {
          column: 'id',
          values: sessionIds,
        })
      : { rows: [], error: false };
  const sessionGroupOutcome =
    sessionIds.length > 0
      ? await fetchAllRows(supabase, 'session_groups', organizationId, 'session_id', {
          column: 'session_id',
          values: sessionIds,
        })
      : { rows: [], error: false };
  if (sessionOutcome.error || sessionGroupOutcome.error) return { status: 'error' };

  type SessionRow = Database['public']['Tables']['sessions']['Row'];
  type SessionGroupRow = Database['public']['Tables']['session_groups']['Row'];
  const sessionsById = new Map(
    (sessionOutcome.rows as unknown as SessionRow[]).map((session) => [session.id, session]),
  );
  const groupsBySession = new Map<string, string[]>();
  for (const link of sessionGroupOutcome.rows as unknown as SessionGroupRow[]) {
    const list = groupsBySession.get(link.session_id) ?? [];
    list.push(link.group_id);
    groupsBySession.set(link.session_id, list);
  }

  const roomById = new Map(lookups.rooms.map((room) => [room.id, room]));
  const buildingById = new Map(lookups.buildings.map((building) => [building.id, building]));
  const doctorById = new Map(lookups.doctors.map((doctor) => [doctor.id, doctor]));
  const groupById = new Map(lookups.groups.map((group) => [group.id, group]));
  const courseById = new Map(lookups.courses.map((course) => [course.id, course]));

  const roomRowsById = new Map<string, { building_id: string | null }>();
  if (entryRows.some((entry) => entry.room_id)) {
    const roomIds = [
      ...new Set(entryRows.flatMap((entry) => (entry.room_id ? [entry.room_id] : []))),
    ];
    const { data: roomRows, error: roomError } = await supabase
      .from('rooms')
      .select('id, building_id')
      .eq('organization_id', organizationId)
      .in('id', roomIds);
    if (roomError) return { status: 'error' };
    for (const room of roomRows ?? []) roomRowsById.set(room.id, room);
  }

  const entries: ScheduleViewEntry[] = entryRows.flatMap((entry) => {
    const session = sessionsById.get(entry.session_id);
    if (!session) return [];
    const course = courseById.get(session.course_id);
    const doctor = session.doctor_id ? doctorById.get(session.doctor_id) : undefined;
    const room = entry.room_id ? roomById.get(entry.room_id) : undefined;
    const buildingId = entry.room_id
      ? (roomRowsById.get(entry.room_id)?.building_id ?? room?.buildingId ?? null)
      : null;
    const building = buildingId ? buildingById.get(buildingId) : undefined;
    const groupIds = groupsBySession.get(session.id) ?? [];
    return [
      {
        sessionId: session.id,
        day: entry.day,
        period: entry.period,
        durationPeriods: session.duration_periods,
        kind: session.kind,
        courseCode: course?.code ?? '',
        courseName: course ? localizedName(locale, course.name, course.nameAr) : '',
        doctorId: session.doctor_id,
        doctorName: doctor ? localizedName(locale, doctor.name, doctor.nameAr) : '',
        roomId: entry.room_id,
        roomLabel: room ? `${room.code} · ${localizedName(locale, room.name, room.nameAr)}` : '',
        buildingId,
        buildingLabel: building ? localizedName(locale, building.name, building.nameAr) : '',
        groupIds,
        groupsLabel: groupIds
          .map((groupId) => groupById.get(groupId))
          .filter((group) => Boolean(group))
          .map((group) => {
            const item = group as NonNullable<typeof group>;
            return `${item.code} · ${localizedName(locale, item.name, item.nameAr)}`;
          })
          .join(', '),
      },
    ];
  });

  const unscheduled = run.unscheduled.map((entry) => {
    const session = sessionsById.get(entry.sessionId);
    const course = session ? courseById.get(session.course_id) : undefined;
    const label = course
      ? `${course.code} · ${localizedName(locale, course.name, course.nameAr)}`
      : entry.sessionId;
    return {
      sessionId: entry.sessionId,
      label,
      kind: session?.kind ?? null,
      reasons: entry.reasons,
    };
  });

  const timeConfig = (timeConfigResult.data ?? null) as GenerationSourceRows['timeConfig'];
  const examConfig = (examConfigResult.data ?? null) as GenerationSourceRows['examConfig'];
  const isExam = schedule.mode === 'exam';
  const periodLengthMinutes = timeConfig?.period_length_minutes ?? 50;
  const dayStartTime = timeConfig?.day_start_time ?? null;
  const examStartDate = examConfig?.start_date ?? null;

  let days: number[];
  let periodsPerDay: number;
  const dayLabels: Record<number, string> = {};
  if (isExam && examStartDate) {
    const span = Math.max(
      0,
      ...entryRows.map((entry) => entry.day),
      ...run.unscheduled.flatMap((entry) => (entry.attemptedSlot ? [entry.attemptedSlot.day] : [])),
    );
    // Inclusive range from the configured end date when available.
    let maxOffset = span;
    if (examConfig?.end_date) {
      const startIso = examStartDate;
      const endIso = examConfig.end_date;
      const startParts = startIso.split('-').map(Number);
      const endParts = endIso.split('-').map(Number);
      const startMs = Date.UTC(startParts[0] ?? 0, (startParts[1] ?? 1) - 1, startParts[2] ?? 1);
      const endMs = Date.UTC(endParts[0] ?? 0, (endParts[1] ?? 1) - 1, endParts[2] ?? 1);
      const diff = Math.round((endMs - startMs) / (24 * 60 * 60 * 1000));
      if (Number.isFinite(diff) && diff >= 0) maxOffset = Math.max(diff, span);
    }
    days = Array.from({ length: maxOffset + 1 }, (_, index) => index);
    periodsPerDay = examConfig?.slots_per_day ?? 2;
    for (const day of days) {
      const iso = examDateIso(examStartDate, day);
      dayLabels[day] = iso
        ? new Intl.DateTimeFormat(locale, { weekday: 'short', month: 'short', day: 'numeric' }).format(
            new Date(`${iso}T00:00:00Z`),
          )
        : String(day);
    }
  } else if (isExam) {
    const span = Math.max(0, ...entryRows.map((entry) => entry.day));
    days = Array.from({ length: span + 1 }, (_, index) => index);
    periodsPerDay = examConfig?.slots_per_day ?? 2;
    for (const day of days) dayLabels[day] = String(day);
  } else {
    days =
      timeConfig && timeConfig.days.length > 0
        ? [...new Set(timeConfig.days.filter((day) => day >= 0 && day <= 6))]
        : [0, 1, 2, 3, 4];
    periodsPerDay = timeConfig?.periods_per_day ?? 6;
    for (const day of days) dayLabels[day] = labels.weekdayName(day);
  }

  const startMinutes = parseStartMinutes(dayStartTime);
  const periodLabels = Array.from({ length: periodsPerDay }, (_, period) => {
    if (dayStartTime) {
      const from = formatMinutes(startMinutes + period * periodLengthMinutes);
      const to = formatMinutes(startMinutes + (period + 1) * periodLengthMinutes);
      return `${from}–${to}`;
    }
    return labels.slotLabel(period);
  });

  const toOption = (item: {
    id: string;
    code: string;
    name: string;
    nameAr: string | null;
  }): FocusOption => ({
    id: item.id,
    label: `${item.code} · ${localizedName(locale, item.name, item.nameAr)}`.trim(),
  });

  return {
    status: 'ok',
    detail: {
      schedule,
      entries,
      unscheduled,
      run,
      runId: runResult.data?.id ?? null,
      days,
      dayLabels,
      periodsPerDay,
      periodLabels,
      periodLengthMinutes,
      dayStartTime,
      examStartDate,
      focusOptions: {
        group: lookups.groups.map(toOption),
        doctor: lookups.doctors.map((doctor) => ({
          id: doctor.id,
          label: localizedName(locale, doctor.name, doctor.nameAr),
        })),
        room: lookups.rooms.map(toOption),
        building: lookups.buildings.map(toOption),
        exam: lookups.groups.map(toOption),
      },
      lookups,
    },
  };
}
