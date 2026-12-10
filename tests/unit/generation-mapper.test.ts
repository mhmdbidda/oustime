import { describe, expect, it } from 'vitest';
import {
  entryRowsFromResult,
  mapSourceToSchedulerInput,
  parseRunStats,
  runStatsFromResult,
  toPersistableResult,
  type DbBuilding,
  type DbConstraint,
  type DbCourse,
  type DbDoctor,
  type DbDoctorPreference,
  type DbDoctorUnavailability,
  type DbEnrollment,
  type DbExamConfig,
  type DbGroup,
  type DbRoom,
  type DbRoomUnavailability,
  type DbSession,
  type DbSessionGroup,
  type DbStudent,
  type DbTimeConfig,
  type GenerationSourceRows,
} from '@/lib/generation/mapper';
import { resolveSolveRoute } from '@/lib/generation/run-solve';
import { solveSchedule } from '@/lib/scheduler';
import type { Json } from '@/types/database';

const ORG = 'org-1';
const TS = '2026-01-01T00:00:00.000Z';

function course(partial: Partial<DbCourse> = {}): DbCourse {
  return {
    id: 'c1',
    organization_id: ORG,
    code: 'CS101',
    name: 'Algorithms',
    name_ar: 'الخوارزميات',
    type: 'lecture',
    hours: 3,
    level: 1,
    department: 'CS',
    requires_lab: false,
    created_at: TS,
    updated_at: TS,
    ...partial,
  };
}

function doctor(partial: Partial<DbDoctor> = {}): DbDoctor {
  return {
    id: 'd1',
    organization_id: ORG,
    full_name: 'Dr One',
    full_name_ar: 'د. واحد',
    email: 'one@uni.edu',
    phone: null,
    department: 'CS',
    max_hours_per_day: 6,
    max_sessions_per_day: 4,
    preferred_days: [0, 2],
    active: true,
    created_at: TS,
    updated_at: TS,
    ...partial,
  };
}

function group(partial: Partial<DbGroup> = {}): DbGroup {
  return {
    id: 'g1',
    organization_id: ORG,
    name: 'Level 1 A',
    name_ar: 'المستوى الأول أ',
    code: 'L1-A',
    level: 1,
    size: 30,
    department: 'CS',
    created_at: TS,
    updated_at: TS,
    ...partial,
  };
}

function room(partial: Partial<DbRoom> = {}): DbRoom {
  return {
    id: 'r1',
    organization_id: ORG,
    building_id: 'b1',
    name: 'Hall 1',
    name_ar: 'قاعة 1',
    code: 'H1',
    capacity: 80,
    type: 'hall',
    floor: 1,
    equipment: [],
    notes: null,
    active: true,
    created_at: TS,
    updated_at: TS,
    ...partial,
  };
}

function building(partial: Partial<DbBuilding> = {}): DbBuilding {
  return {
    id: 'b1',
    organization_id: ORG,
    name: 'Main',
    name_ar: 'الرئيسي',
    code: 'MAIN',
    campus: 'North',
    latitude: 30.0,
    longitude: 31.0,
    created_at: TS,
    updated_at: TS,
    ...partial,
  };
}

function session(partial: Partial<DbSession> = {}): DbSession {
  return {
    id: 's1',
    organization_id: ORG,
    course_id: 'c1',
    doctor_id: 'd1',
    kind: 'lecture',
    duration_periods: 1,
    locked: false,
    fixed_day: null,
    fixed_period: null,
    required_room_type: null,
    expected_students: null,
    notes: null,
    created_at: TS,
    updated_at: TS,
    ...partial,
  };
}

function student(partial: Partial<DbStudent> = {}): DbStudent {
  return {
    id: 'st1',
    organization_id: ORG,
    full_name: 'Student One',
    student_number: '1001',
    email: null,
    group_id: 'g1',
    created_at: TS,
    updated_at: TS,
    ...partial,
  };
}

function enrollment(partial: Partial<DbEnrollment> = {}): DbEnrollment {
  return {
    id: 'e1',
    organization_id: ORG,
    course_id: 'c1',
    student_id: null,
    group_id: 'g1',
    created_at: TS,
    ...partial,
  };
}

function timeConfig(partial: Partial<DbTimeConfig> = {}): DbTimeConfig {
  return {
    id: 'tc1',
    organization_id: ORG,
    days: [0, 1, 2, 3],
    periods_per_day: 6,
    period_length_minutes: 50,
    day_start_time: '08:00:00',
    breaks: [],
    created_at: TS,
    updated_at: TS,
    ...partial,
  };
}

function examConfig(partial: Partial<DbExamConfig> = {}): DbExamConfig {
  return {
    id: 'ec1',
    organization_id: ORG,
    start_date: '2026-09-07',
    end_date: '2026-09-20',
    slots_per_day: 2,
    min_gap_minutes: 60,
    max_exams_per_day: 2,
    created_at: TS,
    updated_at: TS,
    ...partial,
  };
}

function baseSource(partial: Partial<GenerationSourceRows> = {}): GenerationSourceRows {
  return {
    sessions: [session()],
    sessionGroups: [{ session_id: 's1', group_id: 'g1', organization_id: ORG } satisfies DbSessionGroup],
    doctors: [doctor()],
    rooms: [room()],
    buildings: [building()],
    groups: [group()],
    students: [student()],
    courses: [course()],
    enrollments: [],
    doctorUnavailability: [],
    roomUnavailability: [],
    constraints: [],
    doctorPreferences: [],
    timeConfig: timeConfig(),
    examConfig: examConfig(),
    ...partial,
  };
}

describe('solve routing', () => {
  it('uses the worker at or below the threshold and the server above it', () => {
    expect(resolveSolveRoute(500, true)).toBe('worker');
    expect(resolveSolveRoute(501, true)).toBe('server');
  });

  it('falls back to the server without workers', () => {
    expect(resolveSolveRoute(10, false)).toBe('server');
  });
});

describe('mapSourceToSchedulerInput (timetable)', () => {
  it('maps sessions, groups, students, rooms, and doctors', () => {
    const inactiveDoctor = doctor({ id: 'd2', full_name: 'Dr Two', active: false });
    const labCourse = course({ id: 'c2', code: 'CS102', requires_lab: true });
    const secondGroup = group({ id: 'g2', code: 'L1-B', size: 25, name_ar: null });
    const source = baseSource({
      courses: [course(), labCourse],
      doctors: [doctor(), inactiveDoctor],
      groups: [group(), secondGroup],
      students: [
        student({ id: 'st1', group_id: 'g1' }),
        student({ id: 'st2', group_id: 'g1', student_number: '1002' }),
        student({ id: 'st3', group_id: 'g2', student_number: '1003' }),
      ],
      enrollments: [
        enrollment({ id: 'e1', course_id: 'c1', group_id: 'g1', student_id: null }),
        enrollment({ id: 'e2', course_id: 'c1', group_id: null, student_id: 'st3' }),
      ],
      rooms: [room(), room({ id: 'r2', code: 'LAB-1', type: 'lab', active: false })],
      sessions: [
        session({ id: 's1', course_id: 'c1', locked: true, fixed_day: 1, fixed_period: 2 }),
        session({
          id: 's2',
          course_id: 'c2',
          doctor_id: 'd2',
          kind: 'lecture',
          fixed_day: 2,
          fixed_period: 0,
          required_room_type: 'seminar',
        }),
        session({ id: 's3', course_id: 'c1', kind: 'exam' }),
      ],
      sessionGroups: [
        { session_id: 's1', group_id: 'g1', organization_id: ORG },
        { session_id: 's2', group_id: 'g2', organization_id: ORG },
        { session_id: 's3', group_id: 'g1', organization_id: ORG },
      ],
    });

    const mapped = mapSourceToSchedulerInput(source, { mode: 'timetable' });
    expect(mapped.warnings).toEqual([]);
    expect(mapped.days).toEqual([0, 1, 2, 3]);
    expect(mapped.periodsPerDay).toBe(6);

    // Exam sessions are excluded from timetable mode.
    expect(mapped.input.sessions.map((entry) => entry.id)).toEqual(['s1', 's2']);

    const first = mapped.input.sessions[0];
    expect(first?.groupIds).toEqual(['g1']);
    // Group-enrolled members (st1, st2) plus the direct enrollment (st3).
    expect([...(first?.studentIds ?? [])].sort()).toEqual(['st1', 'st2', 'st3']);
    expect(first?.expectedStudents).toBe(30);
    expect(first?.locked).toBe(true);
    expect(first?.lockedSlot).toEqual({ day: 1, period: 2, roomId: null });
    expect(first?.fixedSlot).toEqual({ day: 1, period: 2 });

    const second = mapped.input.sessions[1];
    // No enrollments for c2: attendance falls back to the session group.
    expect(second?.studentIds).toEqual(['st3']);
    expect(second?.requiredRoomType).toBe('seminar');
    expect(second?.lockedSlot).toBeNull();
    expect(second?.doctorId).toBe('d2');

    // Inactive doctors are excluded from engine doctor inputs.
    expect(mapped.input.doctors?.map((entry) => entry.id)).toEqual(['d1']);
    expect(mapped.input.doctors?.[0]?.preferredDays).toEqual([0, 2]);
    // Rooms keep their active flag for the engine to filter.
    expect(mapped.input.rooms?.map((entry) => entry.active)).toEqual([true, false]);

    expect(mapped.sessionLabels).toHaveLength(2);
    expect(mapped.sessionLabels[0]?.courseCode).toBe('CS101');
  });

  it('implies a lab room from the course requires_lab flag', () => {
    const source = baseSource({
      courses: [course({ requires_lab: true })],
      sessions: [session({ kind: 'lecture' })],
    });
    const mapped = mapSourceToSchedulerInput(source, { mode: 'timetable' });
    expect(mapped.input.sessions[0]?.requiredRoomType).toBe('lab');
  });

  it('maps weekday unavailability and warns on date-only blocks', () => {
    const doctorBlock: DbDoctorUnavailability = {
      id: 'u1',
      organization_id: ORG,
      doctor_id: 'd1',
      weekday: 1,
      specific_date: null,
      period_start: 0,
      period_end: 1,
      reason: null,
      created_at: TS,
    };
    const dateOnly: DbRoomUnavailability = {
      id: 'u2',
      organization_id: ORG,
      room_id: 'r1',
      weekday: null,
      specific_date: '2026-09-10',
      period_start: null,
      period_end: null,
      reason: null,
      created_at: TS,
    };
    const mapped = mapSourceToSchedulerInput(
      baseSource({ doctorUnavailability: [doctorBlock], roomUnavailability: [dateOnly] }),
      { mode: 'timetable' },
    );
    expect(mapped.input.doctorUnavailability).toEqual([
      { ownerId: 'd1', day: 1, periodStart: 0, periodEnd: 1 },
    ]);
    expect(mapped.input.roomUnavailability).toEqual([]);
    expect(mapped.warnings).toContainEqual({ code: 'specificDateIgnored', id: 'u2' });
  });
});

describe('mapSourceToSchedulerInput (exam)', () => {
  it('builds offset days, converts the gap, and expands unavailability', () => {
    const doctorBlock = (partial: Partial<DbDoctorUnavailability>): DbDoctorUnavailability => ({
      id: 'u1',
      organization_id: ORG,
      doctor_id: 'd1',
      weekday: null,
      specific_date: null,
      period_start: null,
      period_end: null,
      reason: null,
      created_at: TS,
      ...partial,
    });
    const source = baseSource({
      sessions: [
        session({ id: 'sx1', kind: 'exam', fixed_day: 3, fixed_period: 1 }),
        session({ id: 'sx2', kind: 'lecture' }),
      ],
      sessionGroups: [
        { session_id: 'sx1', group_id: 'g1', organization_id: ORG },
        { session_id: 'sx2', group_id: 'g1', organization_id: ORG },
      ],
      doctorUnavailability: [
        doctorBlock({ id: 'u1', specific_date: '2026-09-10' }),
        doctorBlock({ id: 'u2', weekday: 1 }),
      ],
    });

    const mapped = mapSourceToSchedulerInput(source, { mode: 'exam' });
    expect(mapped.input.sessions.map((entry) => entry.id)).toEqual(['sx1']);
    expect(mapped.days).toHaveLength(14);
    expect(mapped.days[0]).toBe(0);
    expect(mapped.days[13]).toBe(13);
    expect(mapped.periodsPerDay).toBe(2);
    expect(mapped.input.examConfig).toEqual({ maxExamsPerDay: 2, minGapSlots: 2 });
    expect(mapped.examStartDate).toBe('2026-09-07');
    // fixed_day is an offset in exam mode.
    expect(mapped.input.sessions[0]?.fixedSlot).toEqual({ day: 3, period: 1 });

    const days = (mapped.input.doctorUnavailability ?? []).map((block) => block.day).sort((a, b) => a - b);
    // 2026-09-10 is offset 3; Mondays in range are offsets 0 and 7.
    expect(days).toEqual([0, 3, 7]);
  });

  it('falls back with a warning when the exam config is invalid', () => {
    const mapped = mapSourceToSchedulerInput(
      baseSource({
        examConfig: examConfig({ start_date: '2026-09-20', end_date: '2026-09-07' }),
        sessions: [session({ kind: 'exam' })],
      }),
      { mode: 'exam' },
    );
    expect(mapped.warnings).toContainEqual({ code: 'examConfigInvalid' });
    expect(mapped.days).toHaveLength(14);
  });
});

describe('constraint mapping', () => {
  function constraint(partial: Partial<DbConstraint>): DbConstraint {
    return {
      id: 'k1',
      organization_id: ORG,
      name: 'Rule',
      constraint_type: 'max_sessions_per_day',
      scope: 'doctor',
      nature: 'soft',
      weight: 2,
      params: {},
      active: true,
      created_at: TS,
      updated_at: TS,
      ...partial,
    };
  }

  it('converts supported constraint rows', () => {
    const source = baseSource({
      constraints: [
        constraint({
          id: 'k1',
          constraint_type: 'max_sessions_per_day',
          params: { doctorId: 'd1', maxSessions: 3 },
        }),
        constraint({
          id: 'k2',
          constraint_type: 'preferred_days',
          scope: 'group',
          nature: 'hard',
          params: { group_id: 'g1', days: [0, 2] },
        }),
        constraint({
          id: 'k3',
          constraint_type: 'max_hours_per_day',
          params: { doctor_id: 'd1', max_hours: 5 },
        }),
        constraint({
          id: 'k4',
          constraint_type: 'avoid_late_slots',
          scope: 'group',
          params: { groupId: 'g1', period_after: 4 },
        }),
        constraint({
          id: 'k5',
          constraint_type: 'exam_max_per_day',
          scope: 'group',
          params: { groupId: 'g1', maxExams: 1 },
        }),
        constraint({
          id: 'k6',
          constraint_type: 'exam_min_gap_slots',
          scope: 'group',
          params: { groupId: 'g1', minGapSlots: 2 },
        }),
        constraint({
          id: 'k7',
          constraint_type: 'doctor_unavailable',
          nature: 'hard',
          params: { doctorId: 'd1', day: 1, periodStart: 0, periodEnd: 2 },
        }),
      ],
    });
    const mapped = mapSourceToSchedulerInput(source, { mode: 'timetable' });
    expect(mapped.warnings).toEqual([]);
    expect(mapped.input.constraints).toHaveLength(7);
    expect(mapped.input.constraints?.[0]).toMatchObject({
      kind: 'max_sessions_per_day',
      scope: 'doctor',
      scopeId: 'd1',
      maxSessions: 3,
      weight: 2,
    });
    expect(mapped.input.constraints?.[1]).toMatchObject({ kind: 'preferred_days', nature: 'hard', days: [0, 2] });
    expect(mapped.input.constraints?.[6]).toMatchObject({ kind: 'doctor_unavailable', day: 1 });
  });

  it('skips unknown, invalid, soft doctor-unavailable, and inactive rows with warnings', () => {
    const source = baseSource({
      constraints: [
        constraint({ id: 'k1', constraint_type: 'teleport_students' }),
        constraint({ id: 'k2', params: { doctorId: 'd1' } }),
        constraint({
          id: 'k3',
          constraint_type: 'doctor_unavailable',
          nature: 'soft',
          params: { doctorId: 'd1', day: 1 },
        }),
        constraint({ id: 'k4', active: false, params: { doctorId: 'd1', maxSessions: 2 } }),
      ],
    });
    const mapped = mapSourceToSchedulerInput(source, { mode: 'timetable' });
    expect(mapped.input.constraints).toEqual([]);
    expect(mapped.warnings).toContainEqual({ code: 'unsupportedConstraint', id: 'k1' });
    expect(mapped.warnings).toContainEqual({ code: 'invalidConstraint', id: 'k2' });
    expect(mapped.warnings).toContainEqual({ code: 'unsupportedConstraint', id: 'k3' });
    expect(mapped.warnings.filter((warning) => warning.id === 'k4')).toHaveLength(0);
  });

  it('applies room_type_required rules to the most specific matching sessions', () => {
    const source = baseSource({
      courses: [course(), course({ id: 'c2', code: 'CS102' })],
      sessions: [
        session({ id: 's1', course_id: 'c1', required_room_type: null }),
        session({ id: 's2', course_id: 'c1', required_room_type: null }),
        session({ id: 's3', course_id: 'c2', required_room_type: null }),
      ],
      sessionGroups: [
        { session_id: 's1', group_id: 'g1', organization_id: ORG },
        { session_id: 's2', group_id: 'g1', organization_id: ORG },
        { session_id: 's3', group_id: 'g1', organization_id: ORG },
      ],
      constraints: [
        constraint({
          id: 'k1',
          constraint_type: 'room_type_required',
          scope: 'organization',
          nature: 'hard',
          params: { roomType: 'hall' },
        }),
        constraint({
          id: 'k2',
          constraint_type: 'room_type_required',
          scope: 'kind',
          nature: 'hard',
          params: { kind: 'lab', roomType: 'lab' },
        }),
        constraint({
          id: 'k3',
          constraint_type: 'room_type_required',
          scope: 'course',
          nature: 'hard',
          params: { courseId: 'c1', roomType: 'seminar' },
        }),
        constraint({
          id: 'k4',
          constraint_type: 'room_type_required',
          scope: 'session',
          nature: 'hard',
          params: { sessionId: 's2', roomType: 'online' },
        }),
      ],
    });

    const mapped = mapSourceToSchedulerInput(source, { mode: 'timetable' });
    expect(mapped.warnings).toEqual([]);
    expect(mapped.input.constraints).toEqual([]);
    expect(mapped.input.sessions.map((entry) => entry.requiredRoomType)).toEqual([
      'seminar',
      'online',
      'hall',
    ]);
  });

  it('warns on invalid room_type_required rules instead of failing', () => {
    const source = baseSource({
      constraints: [
        constraint({
          id: 'k1',
          constraint_type: 'room_type_required',
          scope: 'course',
          params: { courseId: 'missing', roomType: 'lab' },
        }),
        constraint({
          id: 'k2',
          constraint_type: 'room_type_required',
          scope: 'organization',
          params: { roomType: 'teleporter' },
        }),
      ],
    });
    const mapped = mapSourceToSchedulerInput(source, { mode: 'timetable' });
    expect(mapped.warnings).toEqual([
      { code: 'invalidConstraint', id: 'k1' },
      { code: 'invalidConstraint', id: 'k2' },
    ]);
  });

  it('maps doctor preferences as soft doctor-scoped constraints', () => {
    const preference: DbDoctorPreference = {
      id: 'p1',
      organization_id: ORG,
      doctor_id: 'd1',
      preference_type: 'preferred_days',
      params: { days: [1, 3] },
      weight: 1.5,
      created_at: TS,
    };
    const mapped = mapSourceToSchedulerInput(baseSource({ doctorPreferences: [preference] }), {
      mode: 'timetable',
    });
    expect(mapped.input.constraints).toEqual([
      { id: 'p1', kind: 'preferred_days', nature: 'soft', weight: 1.5, scope: 'doctor', scopeId: 'd1', days: [1, 3] },
    ]);
  });
});

describe('result mapping', () => {
  it('round-trips placements and unscheduled reasons through run stats', () => {
    const source = baseSource({
      sessions: [
        session({ id: 's1' }),
        session({ id: 's2', duration_periods: 99 }),
      ],
      sessionGroups: [
        { session_id: 's1', group_id: 'g1', organization_id: ORG },
        { session_id: 's2', group_id: 'g1', organization_id: ORG },
      ],
    });
    const mapped = mapSourceToSchedulerInput(source, { mode: 'timetable' });
    const result = solveSchedule(mapped.input, { algorithm: 'auto', optimize: false, seed: 7 });
    const persistable = toPersistableResult(result);

    expect(persistable.placements).toHaveLength(1);
    expect(persistable.unscheduled).toEqual([
      expect.objectContaining({ sessionId: 's2', reasons: expect.arrayContaining(['duration_exceeds_day']) }),
    ]);

    const rows = entryRowsFromResult(persistable, ORG, 'schedule-1');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      organization_id: ORG,
      schedule_id: 'schedule-1',
      session_id: 's1',
      room_id: persistable.placements[0]?.roomId ?? null,
    });

    const stats = runStatsFromResult(persistable);
    expect(stats.scheduledCount).toBe(1);
    expect(stats.unscheduledCount).toBe(1);
    expect(stats.hardViolationCount).toBe(0);

    const parsed = parseRunStats(stats as unknown as Json);
    expect(parsed.unscheduled).toHaveLength(1);
    expect(parsed.unscheduled[0]?.sessionId).toBe('s2');
    expect(parsed.unscheduled[0]?.reasons).toContain('duration_exceeds_day');
    expect(parsed.resolvedAlgorithm).toBe(result.stats.algorithm);
    expect(parsed.seed).toBe(7);
  });

  it('parses missing or malformed run stats safely', () => {
    expect(parseRunStats(null).unscheduled).toEqual([]);
    expect(parseRunStats(undefined).score).toBeNull();
    expect(parseRunStats({ unscheduled: 'nope' } as unknown as Json).unscheduled).toEqual([]);
    expect(
      parseRunStats({
        unscheduled: [{ sessionId: 's9', reasons: ['no_suitable_room', 3], attemptedSlot: { day: 1, period: 2 } }],
      } as unknown as Json).unscheduled,
    ).toEqual([{ sessionId: 's9', reasons: ['no_suitable_room'], attemptedSlot: { day: 1, period: 2 } }]);
  });
});
