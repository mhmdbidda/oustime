/**
 * Maps Supabase rows to the deterministic engine's `SchedulerInput` and maps
 * engine results back to persistable schedule rows.
 *
 * This module is pure: it takes plain row objects (typed from the generated
 * `Database` types) and returns plain engine types. It never imports the
 * Supabase client, React, or any server-only code, so it runs identically in
 * unit tests, in the browser (for result trimming), and on the server.
 *
 * Constraint-row conventions (`constraints` table, also used for
 * `doctor_preferences` rows with scope forced to `doctor`):
 * - `constraint_type` (or doctor preference `preference_type`) is one of the
 *   engine kinds: `doctor_unavailable`, `room_unavailable`,
 *   `max_sessions_per_day`, `max_hours_per_day`, `max_consecutive_periods`,
 *   `preferred_days`, `avoid_late_slots`, `exam_max_per_day`,
 *   `exam_min_gap_slots`. Hyphens are normalized to underscores.
 * - `scope` is `doctor` | `group` | `student` (the `scope` column wins,
 *   then `params.scope`). The target id comes from params keys
 *   `scopeId`/`scope_id`/`targetId`, or the type-specific key
 *   (`doctorId`, `doctor_id`, `groupId`, `group_id`, `studentId`,
 *   `student_id`, `roomId`, `room_id`).
 * - Numeric params accept camelCase or snake_case (`maxSessions` /
 *   `max_sessions`, `maxHours`, `maxConsecutive`, `periodAfter`,
 *   `maxExams`, `minGapSlots`, `days`, `day`, `periodStart`, `periodEnd`).
 * Unknown types and missing/invalid params are skipped with a warning
 * instead of failing the whole mapping.
 *
 * Exam-mode decisions (documented in README):
 * - Days are offsets `0..n` from `exam_config.start_date` (inclusive).
 * - A session `fixed_day` is treated as a day offset in exam mode.
 * - `specific_date` unavailability converts to the matching offset;
 *   weekday-only unavailability expands to every matching offset.
 * - `min_gap_minutes` converts to empty slots using the configured period
 *   length as the slot-duration proxy: `ceil(min_gap / periodLength)`
 *   (0 when the gap is 0).
 * - Timetable mode ignores date-only unavailability (the weekly grid has
 *   no dates) and reports it as a warning.
 *
 * Student ids: direct course enrollments, plus students assigned to a
 * session group who are enrolled in the course (directly or via their
 * group). When a course has no enrollment rows at all, all students of the
 * session groups are used, since attendance is defined by `session_groups`.
 * Only anonymized ids ever reach the engine input.
 */
import type { Database, Json } from '@/types/database';
import type {
  ConstraintNature,
  RoomType,
  ScheduleResult,
  SchedulerConstraint,
  SchedulerInput,
  SchedulerMode,
  SessionKind,
  UnavailabilityBlock,
  UnscheduledReasonCode,
} from '@/lib/scheduler/types';

type Tables = Database['public']['Tables'];
type Row<T extends keyof Tables> = Tables[T]['Row'];

export type DbSession = Row<'sessions'>;
export type DbSessionGroup = Row<'session_groups'>;
export type DbDoctor = Row<'doctors'>;
export type DbRoom = Row<'rooms'>;
export type DbBuilding = Row<'buildings'>;
export type DbGroup = Row<'student_groups'>;
export type DbStudent = Row<'students'>;
export type DbCourse = Row<'courses'>;
export type DbEnrollment = Row<'enrollments'>;
export type DbDoctorUnavailability = Row<'doctor_unavailability'>;
export type DbRoomUnavailability = Row<'room_unavailability'>;
export type DbConstraint = Row<'constraints'>;
export type DbDoctorPreference = Row<'doctor_preferences'>;
export type DbTimeConfig = Row<'time_config'>;
export type DbExamConfig = Row<'exam_config'>;

export interface GenerationSourceRows {
  sessions: readonly DbSession[];
  sessionGroups: readonly DbSessionGroup[];
  doctors: readonly DbDoctor[];
  rooms: readonly DbRoom[];
  buildings: readonly DbBuilding[];
  groups: readonly DbGroup[];
  students: readonly DbStudent[];
  courses: readonly DbCourse[];
  enrollments: readonly DbEnrollment[];
  doctorUnavailability: readonly DbDoctorUnavailability[];
  roomUnavailability: readonly DbRoomUnavailability[];
  constraints: readonly DbConstraint[];
  doctorPreferences: readonly DbDoctorPreference[];
  timeConfig: DbTimeConfig | null;
  examConfig: DbExamConfig | null;
}

export type MapperWarningCode =
  | 'unsupportedConstraint'
  | 'invalidConstraint'
  | 'specificDateIgnored'
  | 'examConfigInvalid';

export interface MapperWarning {
  code: MapperWarningCode;
  /** Constraint/preference id when the warning is tied to one row. */
  id?: string;
}

export interface SessionLabel {
  sessionId: string;
  courseId: string;
  courseCode: string;
  courseName: string;
  courseNameAr: string | null;
  doctorId: string | null;
  doctorName: string | null;
  doctorNameAr: string | null;
  groupIds: string[];
  groupCodes: string[];
  kind: SessionKind;
}

export interface MapperResult {
  input: SchedulerInput;
  warnings: MapperWarning[];
  sessionLabels: SessionLabel[];
  days: number[];
  periodsPerDay: number;
  periodLengthMinutes: number;
  examStartDate: string | null;
}

export interface MapperOptions {
  mode: SchedulerMode;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_EXAM_DAYS = 365;

function parseIsoDate(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return time;
}

function diffDays(fromMs: number, toMs: number): number {
  return Math.round((toMs - fromMs) / DAY_MS);
}

function toRecord(value: Json): Record<string, Json | undefined> {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, Json | undefined>;
  }
  return {};
}

function paramString(params: Record<string, Json | undefined>, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = params[key];
    if (typeof value === 'string' && value.trim().length > 0) return value.trim();
  }
  return null;
}

function paramNumber(params: Record<string, Json | undefined>, keys: readonly string[]): number | null {
  for (const key of keys) {
    const value = params[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() !== '') {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

function paramIntList(params: Record<string, Json | undefined>, keys: readonly string[]): number[] | null {
  for (const key of keys) {
    const value = params[key];
    if (Array.isArray(value)) {
      const out: number[] = [];
      for (const entry of value) {
        const num = typeof entry === 'number' ? entry : typeof entry === 'string' ? Number(entry) : NaN;
        if (Number.isInteger(num)) out.push(num);
      }
      return out;
    }
  }
  return null;
}

function clampInt(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(value)));
}

interface GridShape {
  days: number[];
  periodsPerDay: number;
  periodLengthMinutes: number;
  examStartMs: number | null;
  examStartDate: string | null;
  examMaxPerDay?: number;
  examMinGapSlots?: number;
}

function resolveGrid(
  rows: GenerationSourceRows,
  mode: SchedulerMode,
  warnings: MapperWarning[],
): GridShape {
  const timeConfig = rows.timeConfig;
  const timeDays = (timeConfig?.days ?? []).filter(
    (day) => Number.isInteger(day) && day >= 0 && day <= 6,
  );
  const timePeriods = clampInt(timeConfig?.periods_per_day ?? 6, 1, 14, 6);
  const timePeriodLength = clampInt(timeConfig?.period_length_minutes ?? 50, 20, 180, 50);

  if (mode === 'timetable') {
    return {
      days: timeDays.length > 0 ? [...new Set(timeDays)] : [0, 1, 2, 3, 4],
      periodsPerDay: timePeriods,
      periodLengthMinutes: timePeriodLength,
      examStartMs: null,
      examStartDate: null,
    };
  }

  const exam = rows.examConfig;
  const startMs = exam ? parseIsoDate(exam.start_date) : null;
  const endMs = exam ? parseIsoDate(exam.end_date) : null;
  if (!exam || startMs === null || endMs === null || endMs < startMs || diffDays(startMs, endMs) > MAX_EXAM_DAYS) {
    warnings.push({ code: 'examConfigInvalid' });
    return {
      days: Array.from({ length: 14 }, (_, index) => index),
      periodsPerDay: 2,
      periodLengthMinutes: timePeriodLength,
      examStartMs: null,
      examStartDate: null,
      examMaxPerDay: 2,
      examMinGapSlots: 1,
    };
  }

  const span = diffDays(startMs, endMs);
  const periodLength = timePeriodLength;
  const minGapSlots =
    exam.min_gap_minutes <= 0 ? 0 : Math.ceil(exam.min_gap_minutes / Math.max(1, periodLength));
  return {
    days: Array.from({ length: span + 1 }, (_, index) => index),
    periodsPerDay: clampInt(exam.slots_per_day, 1, 8, 2),
    periodLengthMinutes: periodLength,
    examStartMs: startMs,
    examStartDate: exam.start_date,
    examMaxPerDay: clampInt(exam.max_exams_per_day, 1, 8, 2),
    examMinGapSlots: minGapSlots,
  };
}

interface UnavailabilitySourceRow {
  id: string;
  ownerId: string;
  weekday: number | null;
  specificDate: string | null;
  periodStart: number | null;
  periodEnd: number | null;
}

function mapUnavailability(
  source: readonly UnavailabilitySourceRow[],
  mode: SchedulerMode,
  grid: GridShape,
  warnings: MapperWarning[],
): UnavailabilityBlock[] {
  const blocks: UnavailabilityBlock[] = [];
  const daySet = new Set(grid.days);
  for (const row of source) {
    const periodRange =
      row.periodStart !== null && row.periodEnd !== null
        ? { periodStart: row.periodStart, periodEnd: row.periodEnd }
        : {};
    if (mode === 'timetable') {
      if (row.weekday === null) {
        warnings.push({ code: 'specificDateIgnored', id: row.id });
        continue;
      }
      if (!daySet.has(row.weekday)) continue;
      blocks.push({ ownerId: row.ownerId, day: row.weekday, ...periodRange });
      continue;
    }
    // Exam mode: days are offsets from the exam start date.
    if (grid.examStartMs === null) continue;
    if (row.specificDate !== null) {
      const dateMs = parseIsoDate(row.specificDate);
      if (dateMs === null) continue;
      const offset = diffDays(grid.examStartMs, dateMs);
      if (offset < 0 || !daySet.has(offset)) continue;
      blocks.push({ ownerId: row.ownerId, day: offset, ...periodRange });
      continue;
    }
    if (row.weekday !== null) {
      for (const offset of grid.days) {
        const weekday = new Date(grid.examStartMs + offset * DAY_MS).getUTCDay();
        if (weekday === row.weekday) {
          blocks.push({ ownerId: row.ownerId, day: offset, ...periodRange });
        }
      }
    }
  }
  return blocks;
}

type ScopeKind = 'doctor' | 'group' | 'student';

const ROOM_TYPES: readonly RoomType[] = ['hall', 'lab', 'seminar', 'online'];
const SESSION_KINDS: readonly SessionKind[] = ['lecture', 'lab', 'section', 'exam'];

function normalizeConstraintType(value: string): string {
  return value.trim().toLowerCase().replace(/-/g, '_');
}

interface RoomTypeRule {
  id: string;
  roomType: RoomType;
  scope: 'organization' | 'kind' | 'course' | 'session';
  target: string | null;
  priority: number;
}

/**
 * `room_type_required` constraints are not part of the engine's constraint
 * union: they translate to `SchedulerSessionInput.requiredRoomType` for the
 * matching sessions (organization-wide, per session kind, per course, or
 * per session). The most specific matching rule wins; equal specificity is
 * resolved in favour of the later row. Documented in README.
 */
function resolveRoomTypeRules(
  source: GenerationSourceRows,
  warnings: MapperWarning[],
): RoomTypeRule[] {
  const courseIds = new Set(source.courses.map((course) => course.id));
  const sessionIds = new Set(source.sessions.map((session) => session.id));
  const rules: RoomTypeRule[] = [];

  for (const row of source.constraints) {
    if (!row.active) continue;
    const type = normalizeConstraintType(row.constraint_type);
    if (type !== 'room_type_required' && type !== 'required_room_type') continue;

    const params = toRecord(row.params);
    const rawRoomType = paramString(params, ['roomType', 'room_type', 'requiredRoomType']);
    const roomType = ROOM_TYPES.find((candidate) => candidate === rawRoomType);
    if (!roomType) {
      warnings.push({ code: 'invalidConstraint', id: row.id });
      continue;
    }

    const rawScope = (paramString(params, ['scope']) ?? row.scope ?? 'organization').toLowerCase();
    if (rawScope === 'organization' || rawScope === 'all' || rawScope === '') {
      rules.push({ id: row.id, roomType, scope: 'organization', target: null, priority: 0 });
      continue;
    }

    if (rawScope === 'kind' || rawScope === 'session_kind' || rawScope === 'kind_scope') {
      const rawKind = paramString(params, ['kind', 'sessionKind', 'session_kind']);
      const kind = SESSION_KINDS.find((candidate) => candidate === rawKind);
      if (!kind) {
        warnings.push({ code: 'invalidConstraint', id: row.id });
        continue;
      }
      rules.push({ id: row.id, roomType, scope: 'kind', target: kind, priority: 1 });
      continue;
    }

    if (rawScope === 'course') {
      const courseId = paramString(params, ['courseId', 'course_id', 'scopeId', 'scope_id', 'targetId']);
      if (!courseId || !courseIds.has(courseId)) {
        warnings.push({ code: 'invalidConstraint', id: row.id });
        continue;
      }
      rules.push({ id: row.id, roomType, scope: 'course', target: courseId, priority: 2 });
      continue;
    }

    if (rawScope === 'session') {
      const sessionId = paramString(params, ['sessionId', 'session_id', 'scopeId', 'scope_id', 'targetId']);
      if (!sessionId || !sessionIds.has(sessionId)) {
        warnings.push({ code: 'invalidConstraint', id: row.id });
        continue;
      }
      rules.push({ id: row.id, roomType, scope: 'session', target: sessionId, priority: 3 });
      continue;
    }

    warnings.push({ code: 'invalidConstraint', id: row.id });
  }

  return rules;
}

function resolveRequiredRoomType(
  base: RoomType | null,
  session: DbSession,
  rules: readonly RoomTypeRule[],
): RoomType | null {
  let required = base;
  let bestPriority = -1;
  for (const rule of rules) {
    const matches =
      rule.scope === 'organization' ||
      (rule.scope === 'kind' && rule.target === session.kind) ||
      (rule.scope === 'course' && rule.target === session.course_id) ||
      (rule.scope === 'session' && rule.target === session.id);
    if (matches && rule.priority >= bestPriority) {
      required = rule.roomType;
      bestPriority = rule.priority;
    }
  }
  return required;
}

interface ConstraintLike {
  id: string;
  type: string;
  scope: string;
  nature: ConstraintNature;
  weight: number;
  params: Record<string, Json | undefined>;
}

interface ScopeIds {
  doctors: Set<string>;
  groups: Set<string>;
  students: Set<string>;
  rooms: Set<string>;
}

function resolveScopeId(
  like: ConstraintLike,
  params: Record<string, Json | undefined>,
  fallbackScope: ScopeKind | null,
): { scope: ScopeKind; scopeId: string } | null {
  const rawScope = (paramString(params, ['scope']) ?? like.scope ?? '').toLowerCase();
  const scope: ScopeKind =
    rawScope === 'group' || rawScope === 'student' || rawScope === 'doctor'
      ? rawScope
      : (fallbackScope ?? 'doctor');
  const keysByScope: Record<ScopeKind, readonly string[]> = {
    doctor: ['doctorId', 'doctor_id', 'scopeId', 'scope_id', 'targetId'],
    group: ['groupId', 'group_id', 'scopeId', 'scope_id', 'targetId'],
    student: ['studentId', 'student_id', 'scopeId', 'scope_id', 'targetId'],
  };
  const scopeId = paramString(params, [...keysByScope[scope], 'id']);
  return scopeId ? { scope, scopeId } : null;
}

function scopeExists(scope: ScopeKind, scopeId: string, ids: ScopeIds): boolean {
  if (scope === 'doctor') return ids.doctors.has(scopeId);
  if (scope === 'group') return ids.groups.has(scopeId);
  return ids.students.has(scopeId);
}

function convertConstraint(
  like: ConstraintLike,
  ids: ScopeIds,
  warnings: MapperWarning[],
): SchedulerConstraint | null {
  const type = normalizeConstraintType(like.type);
  const params = like.params;
  const nature = like.nature;
  const weight = Number.isFinite(like.weight) ? like.weight : 1;
  const invalid = (): null => {
    warnings.push({ code: 'invalidConstraint', id: like.id });
    return null;
  };

  switch (type) {
    case 'doctor_unavailable':
    case 'doctor_unavailability': {
      if (nature !== 'hard') {
        warnings.push({ code: 'unsupportedConstraint', id: like.id });
        return null;
      }
      const doctorId = paramString(params, ['doctorId', 'doctor_id', 'scopeId', 'scope_id']);
      const day = paramNumber(params, ['day', 'weekday']);
      if (!doctorId || day === null || !ids.doctors.has(doctorId)) return invalid();
      const start = paramNumber(params, ['periodStart', 'period_start']);
      const end = paramNumber(params, ['periodEnd', 'period_end']);
      return {
        id: like.id,
        kind: 'doctor_unavailable',
        nature: 'hard',
        weight,
        doctorId,
        day: Math.trunc(day),
        ...(start !== null && end !== null ? { periodStart: Math.trunc(start), periodEnd: Math.trunc(end) } : {}),
      };
    }
    case 'room_unavailable':
    case 'room_unavailability': {
      if (nature !== 'hard') {
        warnings.push({ code: 'unsupportedConstraint', id: like.id });
        return null;
      }
      const roomId = paramString(params, ['roomId', 'room_id', 'scopeId', 'scope_id']);
      const day = paramNumber(params, ['day', 'weekday']);
      if (!roomId || day === null || !ids.rooms.has(roomId)) return invalid();
      const start = paramNumber(params, ['periodStart', 'period_start']);
      const end = paramNumber(params, ['periodEnd', 'period_end']);
      return {
        id: like.id,
        kind: 'room_unavailable',
        nature: 'hard',
        weight,
        roomId,
        day: Math.trunc(day),
        ...(start !== null && end !== null ? { periodStart: Math.trunc(start), periodEnd: Math.trunc(end) } : {}),
      };
    }
    case 'max_sessions_per_day': {
      const resolved = resolveScopeId(like, params, null);
      const maxSessions = paramNumber(params, ['maxSessions', 'max_sessions', 'max']);
      if (!resolved || maxSessions === null || resolved.scope === 'student') return invalid();
      if (!scopeExists(resolved.scope, resolved.scopeId, ids)) return invalid();
      return {
        id: like.id,
        kind: 'max_sessions_per_day',
        nature,
        weight,
        scope: resolved.scope,
        scopeId: resolved.scopeId,
        maxSessions: Math.trunc(maxSessions),
      };
    }
    case 'max_hours_per_day': {
      const doctorId = paramString(params, ['doctorId', 'doctor_id', 'scopeId', 'scope_id']);
      const maxHours = paramNumber(params, ['maxHours', 'max_hours', 'max']);
      if (!doctorId || maxHours === null || !ids.doctors.has(doctorId)) return invalid();
      return { id: like.id, kind: 'max_hours_per_day', nature, weight, doctorId, maxHours };
    }
    case 'max_consecutive_periods':
    case 'max_consecutive': {
      const resolved = resolveScopeId(like, params, null);
      const maxConsecutive = paramNumber(params, ['maxConsecutive', 'max_consecutive', 'max']);
      if (!resolved || maxConsecutive === null || resolved.scope === 'student') return invalid();
      if (!scopeExists(resolved.scope, resolved.scopeId, ids)) return invalid();
      return {
        id: like.id,
        kind: 'max_consecutive_periods',
        nature,
        weight,
        scope: resolved.scope,
        scopeId: resolved.scopeId,
        maxConsecutive: Math.trunc(maxConsecutive),
      };
    }
    case 'preferred_days': {
      const resolved = resolveScopeId(like, params, 'doctor');
      const days = paramIntList(params, ['days']);
      if (!resolved || !days || days.length === 0) return invalid();
      if (!scopeExists(resolved.scope, resolved.scopeId, ids)) return invalid();
      return {
        id: like.id,
        kind: 'preferred_days',
        nature,
        weight,
        scope: resolved.scope,
        scopeId: resolved.scopeId,
        days: [...new Set(days.filter((day) => day >= 0 && day <= 366))],
      };
    }
    case 'avoid_late_slots':
    case 'no_late_slots': {
      const resolved = resolveScopeId(like, params, 'doctor');
      const periodAfter = paramNumber(params, ['periodAfter', 'period_after', 'afterPeriod']);
      if (!resolved || periodAfter === null) return invalid();
      if (!scopeExists(resolved.scope, resolved.scopeId, ids)) return invalid();
      return {
        id: like.id,
        kind: 'avoid_late_slots',
        nature,
        weight,
        scope: resolved.scope,
        scopeId: resolved.scopeId,
        periodAfter: Math.trunc(periodAfter),
      };
    }
    case 'exam_max_per_day': {
      const resolved = resolveScopeId(like, params, 'group');
      const maxExams = paramNumber(params, ['maxExams', 'max_exams', 'max']);
      if (!resolved || maxExams === null || resolved.scope === 'doctor') return invalid();
      if (!scopeExists(resolved.scope, resolved.scopeId, ids)) return invalid();
      return {
        id: like.id,
        kind: 'exam_max_per_day',
        nature,
        weight,
        scope: resolved.scope,
        scopeId: resolved.scopeId,
        maxExams: Math.trunc(maxExams),
      };
    }
    case 'exam_min_gap_slots': {
      const resolved = resolveScopeId(like, params, 'group');
      const minGapSlots = paramNumber(params, ['minGapSlots', 'min_gap_slots', 'minGap']);
      if (!resolved || minGapSlots === null || resolved.scope === 'doctor') return invalid();
      if (!scopeExists(resolved.scope, resolved.scopeId, ids)) return invalid();
      return {
        id: like.id,
        kind: 'exam_min_gap_slots',
        nature,
        weight,
        scope: resolved.scope,
        scopeId: resolved.scopeId,
        minGapSlots: Math.trunc(minGapSlots),
      };
    }
    default:
      warnings.push({ code: 'unsupportedConstraint', id: like.id });
      return null;
  }
}

/**
 * Map a full organization source bundle to engine input for one mode.
 * Sessions of the other mode's kind are excluded (timetable excludes
 * `exam` sessions; exam mode includes only `exam` sessions).
 */
export function mapSourceToSchedulerInput(
  source: GenerationSourceRows,
  options: MapperOptions,
): MapperResult {
  const warnings: MapperWarning[] = [];
  const grid = resolveGrid(source, options.mode, warnings);

  const coursesById = new Map(source.courses.map((course) => [course.id, course]));
  const doctorsById = new Map(source.doctors.map((doctor) => [doctor.id, doctor]));
  const groupsById = new Map(source.groups.map((group) => [group.id, group]));

  const sessionGroupsBySession = new Map<string, string[]>();
  for (const link of source.sessionGroups) {
    const list = sessionGroupsBySession.get(link.session_id) ?? [];
    if (!list.includes(link.group_id)) list.push(link.group_id);
    sessionGroupsBySession.set(link.session_id, list);
  }

  const studentsByGroup = new Map<string, string[]>();
  for (const student of source.students) {
    if (!student.group_id) continue;
    const list = studentsByGroup.get(student.group_id) ?? [];
    list.push(student.id);
    studentsByGroup.set(student.group_id, list);
  }

  const enrolledStudentsByCourse = new Map<string, Set<string>>();
  const enrolledGroupsByCourse = new Map<string, Set<string>>();
  for (const enrollment of source.enrollments) {
    if (enrollment.student_id) {
      const set = enrolledStudentsByCourse.get(enrollment.course_id) ?? new Set<string>();
      set.add(enrollment.student_id);
      enrolledStudentsByCourse.set(enrollment.course_id, set);
    }
    if (enrollment.group_id) {
      const set = enrolledGroupsByCourse.get(enrollment.course_id) ?? new Set<string>();
      set.add(enrollment.group_id);
      enrolledGroupsByCourse.set(enrollment.course_id, set);
    }
  }

  const includedSessions = source.sessions.filter((session) =>
    options.mode === 'exam' ? session.kind === 'exam' : session.kind !== 'exam',
  );

  const roomTypeRules = resolveRoomTypeRules(source, warnings);
  const sessionLabels: SessionLabel[] = [];
  const sessions = includedSessions.map((session) => {
    const groupIds = sessionGroupsBySession.get(session.id) ?? [];
    const course = coursesById.get(session.course_id);
    const doctor = session.doctor_id ? doctorsById.get(session.doctor_id) : undefined;

    const studentSet = new Set<string>();
    const directStudents = enrolledStudentsByCourse.get(session.course_id);
    if (directStudents) for (const id of directStudents) studentSet.add(id);
    const enrolledGroups = enrolledGroupsByCourse.get(session.course_id);
    const hasAnyEnrollment = Boolean(directStudents?.size || enrolledGroups?.size);
    for (const groupId of groupIds) {
      const groupEnrolled = enrolledGroups?.has(groupId) ?? false;
      if (groupEnrolled || !hasAnyEnrollment) {
        for (const studentId of studentsByGroup.get(groupId) ?? []) studentSet.add(studentId);
      }
    }

    const groupSizeSum = groupIds.reduce(
      (sum, groupId) => sum + (groupsById.get(groupId)?.size ?? 0),
      0,
    );
    const expectedStudents =
      session.expected_students ??
      (groupSizeSum > 0 ? groupSizeSum : studentSet.size > 0 ? studentSet.size : null);

    const hasFixed = session.fixed_day !== null && session.fixed_period !== null;
    const fixedSlot = hasFixed
      ? { day: session.fixed_day as number, period: session.fixed_period as number }
      : null;
    const lockedSlot =
      session.locked && fixedSlot ? { ...fixedSlot, roomId: null as string | null } : null;

    sessionLabels.push({
      sessionId: session.id,
      courseId: session.course_id,
      courseCode: course?.code ?? '',
      courseName: course?.name ?? '',
      courseNameAr: course?.name_ar ?? null,
      doctorId: session.doctor_id,
      doctorName: doctor?.full_name ?? null,
      doctorNameAr: doctor?.full_name_ar ?? null,
      groupIds: [...groupIds],
      groupCodes: groupIds.map((groupId) => groupsById.get(groupId)?.code ?? groupId),
      kind: session.kind,
    });

    return {
      id: session.id,
      courseId: session.course_id,
      doctorId: session.doctor_id,
      groupIds,
      studentIds: [...studentSet],
      kind: session.kind,
      durationPeriods: session.duration_periods,
      expectedStudents,
      requiredRoomType: resolveRequiredRoomType(
        session.required_room_type ?? (course?.requires_lab ? ('lab' as RoomType) : null),
        session,
        roomTypeRules,
      ),
      fixedSlot,
      lockedSlot,
      locked: session.locked || lockedSlot !== null,
    };
  });

  const doctorUnavailability = mapUnavailability(
    source.doctorUnavailability.map((row) => ({
      id: row.id,
      ownerId: row.doctor_id,
      weekday: row.weekday,
      specificDate: row.specific_date,
      periodStart: row.period_start,
      periodEnd: row.period_end,
    })),
    options.mode,
    grid,
    warnings,
  );
  const roomUnavailability = mapUnavailability(
    source.roomUnavailability.map((row) => ({
      id: row.id,
      ownerId: row.room_id,
      weekday: row.weekday,
      specificDate: row.specific_date,
      periodStart: row.period_start,
      periodEnd: row.period_end,
    })),
    options.mode,
    grid,
    warnings,
  );

  const scopeIds: ScopeIds = {
    doctors: new Set(source.doctors.map((doctor) => doctor.id)),
    groups: new Set(source.groups.map((group) => group.id)),
    students: new Set(source.students.map((student) => student.id)),
    rooms: new Set(source.rooms.map((room) => room.id)),
  };

  const constraints: SchedulerConstraint[] = [];
  for (const row of source.constraints) {
    if (!row.active) continue;
    const normalizedType = normalizeConstraintType(row.constraint_type);
    if (normalizedType === 'room_type_required' || normalizedType === 'required_room_type') {
      continue; // applied to sessions above
    }
    const converted = convertConstraint(
      {
        id: row.id,
        type: row.constraint_type,
        scope: row.scope,
        nature: row.nature,
        weight: Number(row.weight),
        params: toRecord(row.params),
      },
      scopeIds,
      warnings,
    );
    if (converted) constraints.push(converted);
  }
  for (const row of source.doctorPreferences) {
    const params = toRecord(row.params);
    if (!('doctorId' in params) && !('doctor_id' in params)) params['doctorId'] = row.doctor_id;
    const converted = convertConstraint(
      {
        id: row.id,
        type: row.preference_type,
        scope: 'doctor',
        nature: 'soft',
        weight: Number(row.weight),
        params,
      },
      scopeIds,
      warnings,
    );
    if (converted) constraints.push(converted);
  }

  const input: SchedulerInput = {
    mode: options.mode,
    days: grid.days,
    periodsPerDay: grid.periodsPerDay,
    periodLengthMinutes: grid.periodLengthMinutes,
    ...(options.mode === 'exam'
      ? {
          examConfig: {
            maxExamsPerDay: grid.examMaxPerDay ?? 2,
            minGapSlots: grid.examMinGapSlots ?? 1,
          },
        }
      : {}),
    sessions,
    doctors: source.doctors
      .filter((doctor) => doctor.active)
      .map((doctor) => ({
        id: doctor.id,
        maxHoursPerDay: Number(doctor.max_hours_per_day),
        maxSessionsPerDay: doctor.max_sessions_per_day,
        preferredDays: (doctor.preferred_days ?? []).filter(
          (day) => Number.isInteger(day) && day >= 0 && day <= 6,
        ),
      })),
    groups: source.groups.map((group) => ({ id: group.id, size: group.size })),
    rooms: source.rooms.map((room) => ({
      id: room.id,
      capacity: room.capacity,
      type: room.type,
      buildingId: room.building_id,
      active: room.active,
    })),
    buildings: source.buildings.map((building) => ({
      id: building.id,
      latitude: building.latitude,
      longitude: building.longitude,
    })),
    doctorUnavailability,
    roomUnavailability,
    constraints,
  };

  // Deduplicate repeated warnings (e.g. many date-only blocks).
  const seen = new Set<string>();
  const dedupedWarnings = warnings.filter((warning) => {
    const key = `${warning.code}:${warning.id ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return {
    input,
    warnings: dedupedWarnings,
    sessionLabels,
    days: grid.days,
    periodsPerDay: grid.periodsPerDay,
    periodLengthMinutes: grid.periodLengthMinutes,
    examStartDate: grid.examStartDate,
  };
}

// ---------------------------------------------------------------------------
// Engine result -> persistable rows
// ---------------------------------------------------------------------------

export interface PersistablePlacement {
  sessionId: string;
  day: number;
  period: number;
  roomId: string | null;
}

export interface PersistableUnscheduled {
  sessionId: string;
  reasons: UnscheduledReasonCode[];
  attemptedSlot: { day: number; period: number } | null;
}

export interface PersistableViolation {
  id: string;
  constraintId?: string;
  kind: string;
  nature: ConstraintNature;
  weight: number;
  penalty: number;
  code: string;
  params: Record<string, string | number>;
  sessionIds: string[];
}

export interface PersistableGenerationResult {
  mode: SchedulerMode;
  seed: number;
  score: number;
  stats: ScheduleResult['stats'];
  placements: PersistablePlacement[];
  unscheduled: PersistableUnscheduled[];
  violations: PersistableViolation[];
}

/** Trim a full engine result to what is persisted (no explanations). */
export function toPersistableResult(result: ScheduleResult): PersistableGenerationResult {
  return {
    mode: result.mode,
    seed: result.seed,
    score: result.score,
    stats: result.stats,
    placements: result.placements.map((placement) => ({
      sessionId: placement.sessionId,
      day: placement.slot.day,
      period: placement.slot.period,
      roomId: placement.roomId,
    })),
    unscheduled: result.unscheduled.map((entry) => ({
      sessionId: entry.sessionId,
      reasons: [...entry.reasons],
      attemptedSlot: entry.attemptedSlot
        ? { day: entry.attemptedSlot.day, period: entry.attemptedSlot.period }
        : null,
    })),
    violations: result.violations.map((violation) => ({
      id: violation.id,
      ...(violation.constraintId ? { constraintId: violation.constraintId } : {}),
      kind: violation.kind,
      nature: violation.nature,
      weight: violation.weight,
      penalty: violation.penalty,
      code: violation.code,
      params: { ...violation.params },
      sessionIds: [...violation.sessionIds],
    })),
  };
}

export interface ScheduleEntryInsertRow {
  organization_id: string;
  schedule_id: string;
  session_id: string;
  day: number;
  period: number;
  room_id: string | null;
}

/**
 * One entry row per scheduled session at its start slot (the table has a
 * unique `(schedule_id, session_id)` key). Multi-period durations are
 * recovered from the session row when views are built.
 */
export function entryRowsFromResult(
  result: PersistableGenerationResult,
  organizationId: string,
  scheduleId: string,
): ScheduleEntryInsertRow[] {
  return result.placements.map((placement) => ({
    organization_id: organizationId,
    schedule_id: scheduleId,
    session_id: placement.sessionId,
    day: placement.day,
    period: placement.period,
    room_id: placement.roomId,
  }));
}

export interface RunStatsJson {
  mode: SchedulerMode;
  seed: number;
  score: number;
  stats: ScheduleResult['stats'];
  scheduledCount: number;
  unscheduledCount: number;
  hardViolationCount: number;
  unscheduled: PersistableUnscheduled[];
  violations: PersistableViolation[];
}

/** Build the `scheduler_runs.stats` JSON payload (explanations excluded). */
export function runStatsFromResult(result: PersistableGenerationResult): RunStatsJson {
  return {
    mode: result.mode,
    seed: result.seed,
    score: result.score,
    stats: result.stats,
    scheduledCount: result.placements.length,
    unscheduledCount: result.unscheduled.length,
    hardViolationCount: result.violations.filter((violation) => violation.nature === 'hard').length,
    unscheduled: result.unscheduled,
    violations: result.violations,
  };
}

export interface StoredUnscheduled {
  sessionId: string;
  reasons: string[];
  attemptedSlot: { day: number; period: number } | null;
}

export interface StoredRunSummary {
  score: number | null;
  scheduledCount: number | null;
  unscheduledCount: number | null;
  hardViolationCount: number | null;
  requestedAlgorithm: string | null;
  resolvedAlgorithm: string | null;
  seed: number | null;
  runtimeMs: number | null;
  unscheduled: StoredUnscheduled[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** Defensively read `scheduler_runs.stats` back for schedule views. */
export function parseRunStats(stats: Json | null | undefined): StoredRunSummary {
  const empty: StoredRunSummary = {
    score: null,
    scheduledCount: null,
    unscheduledCount: null,
    hardViolationCount: null,
    requestedAlgorithm: null,
    resolvedAlgorithm: null,
    seed: null,
    runtimeMs: null,
    unscheduled: [],
  };
  if (!isRecord(stats)) return empty;
  const innerStats = isRecord(stats['stats']) ? stats['stats'] : {};
  const rawUnscheduled = Array.isArray(stats['unscheduled']) ? stats['unscheduled'] : [];
  const unscheduled: StoredUnscheduled[] = rawUnscheduled.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const sessionId = stringOrNull(entry['sessionId']);
    if (!sessionId) return [];
    const reasons = Array.isArray(entry['reasons'])
      ? entry['reasons'].filter((reason): reason is string => typeof reason === 'string')
      : [];
    const attempted = isRecord(entry['attemptedSlot']) ? entry['attemptedSlot'] : null;
    const attemptedDay = attempted ? numberOrNull(attempted['day']) : null;
    const attemptedPeriod = attempted ? numberOrNull(attempted['period']) : null;
    return [
      {
        sessionId,
        reasons,
        attemptedSlot:
          attemptedDay !== null && attemptedPeriod !== null
            ? { day: attemptedDay, period: attemptedPeriod }
            : null,
      },
    ];
  });
  return {
    score: numberOrNull(stats['score']),
    scheduledCount: numberOrNull(stats['scheduledCount']),
    unscheduledCount: numberOrNull(stats['unscheduledCount']) ?? (unscheduled.length > 0 ? unscheduled.length : null),
    hardViolationCount: numberOrNull(stats['hardViolationCount']),
    requestedAlgorithm: stringOrNull(innerStats['requestedAlgorithm']),
    resolvedAlgorithm: stringOrNull(innerStats['algorithm']),
    seed: numberOrNull(innerStats['seed']) ?? numberOrNull(stats['seed']),
    runtimeMs: numberOrNull(innerStats['runtimeMs']),
    unscheduled,
  };
}
