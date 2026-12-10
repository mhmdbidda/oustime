import { createRng } from './rng';
import type {
  SchedulerConstraint,
  SchedulerInput,
  SchedulerMode,
  SessionKind,
  UnavailabilityBlock,
} from './types';

export interface SyntheticGenerationOptions {
  mode?: SchedulerMode;
  days?: readonly number[];
  periodsPerDay?: number;
  doctorCount?: number;
  groupCount?: number;
  roomCount?: number;
  courseCount?: number;
  seed?: number;
  /**
   * When `false`, the instance is slots-only: no rooms, buildings, or room
   * unavailability are returned (pure graph coloring). Defaults to `true`.
   * Combine with a smaller `groupCount`/`doctorCount` (and/or fewer
   * periods per day) to get a denser conflict graph.
   */
  includeRooms?: boolean;
}

function clampCount(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

/**
 * Deterministic synthetic university instances for benchmarks and
 * performance tests. The same seed always produces the same input.
 * Default timetable shape: weekdays 0..4, 8 periods/day; exam shape:
 * 10 days, 2 periods/day, one exam per session.
 */
export function generateSyntheticInput(
  sessionCount: number,
  options: SyntheticGenerationOptions = {},
): SchedulerInput {
  const seed = options.seed ?? 1;
  const rng = createRng(seed);
  const mode: SchedulerMode = options.mode ?? 'timetable';
  const days =
    options.days ?? (mode === 'exam' ? Array.from({ length: 10 }, (_, i) => i) : [0, 1, 2, 3, 4]);
  const periodsPerDay = options.periodsPerDay ?? (mode === 'exam' ? 2 : 8);

  const groupCount = options.groupCount ?? clampCount(sessionCount / 12, 5, 80);
  const doctorCount = options.doctorCount ?? clampCount(sessionCount / 12, 5, 80);
  const courseCount = options.courseCount ?? clampCount(sessionCount / 8, 8, 150);
  // Enough rooms (and enough lab rooms, with capacities that can hold the
  // generated cohorts) that nearly every session can be scheduled in the
  // normal with-rooms mode; room scarcity must not mask the slot algorithms.
  const roomCount = Math.max(0, options.roomCount ?? clampCount(sessionCount / 12, 12, 90));
  const buildingCount = clampCount(roomCount / 8, 2, 8);
  const includeRooms = options.includeRooms ?? true;

  const buildings = Array.from({ length: buildingCount }, (_, i) => ({
    id: `building-${i + 1}`,
    latitude: 30 + i * 0.0025 + rng.next() * 0.001,
    longitude: 31 + i * 0.003 + rng.next() * 0.001,
  }));

  const labCount =
    roomCount === 0 ? 0 : Math.min(roomCount, Math.max(1, Math.round(roomCount * 0.4)));
  const labIndices = new Set<number>();
  while (labIndices.size < labCount) labIndices.add(rng.int(roomCount));

  const rooms = Array.from({ length: roomCount }, (_, i) => {
    const isLab = labIndices.has(i);
    return {
      id: `room-${i + 1}`,
      capacity: isLab ? 40 + rng.int(61) : 40 + rng.int(91),
      type: (isLab ? 'lab' : rng.next() < 0.85 ? 'hall' : 'seminar') as 'hall' | 'lab' | 'seminar',
      buildingId: `building-${1 + rng.int(buildingCount)}`,
    };
  });

  const groups = Array.from({ length: groupCount }, (_, i) => ({
    id: `group-${i + 1}`,
    size: 18 + rng.int(33),
  }));

  const doctors = Array.from({ length: doctorCount }, (_, i) => ({
    id: `doctor-${i + 1}`,
    maxHoursPerDay: 6 + rng.int(3),
    maxSessionsPerDay: 4 + rng.int(3),
    preferredDays: rng.next() < 0.3 ? [rng.int(days.length)] : undefined,
  }));

  const studentsByGroup = groups.map((group, groupIndex) =>
    Array.from(
      { length: 20 },
      (_, studentIndex) => `student-${groupIndex + 1}-${studentIndex + 1}`,
    ),
  );
  void groups;

  const sessions = Array.from({ length: sessionCount }, (_, i) => {
    const primaryGroup = rng.int(groupCount);
    const groupIds = [`group-${primaryGroup + 1}`];
    if (rng.next() < 0.18 && groupCount > 1) {
      const second = rng.int(groupCount);
      if (second !== primaryGroup) groupIds.push(`group-${second + 1}`);
    }
    const groupStudents = studentsByGroup[primaryGroup] as string[];
    const studentIds: string[] = [];
    const studentPickCount = 3 + rng.int(4);
    for (let pick = 0; pick < studentPickCount; pick += 1) {
      const studentId = groupStudents[rng.int(groupStudents.length)] as string;
      if (!studentIds.includes(studentId)) studentIds.push(studentId);
    }

    let kind: SessionKind;
    let durationPeriods: number;
    if (mode === 'exam') {
      kind = 'exam';
      durationPeriods = 1;
    } else {
      const roll = rng.next();
      kind = roll < 0.68 ? 'lecture' : roll < 0.83 ? 'lab' : 'section';
      durationPeriods = kind === 'lab' ? 2 : rng.next() < 0.3 ? 2 : 1;
      if (periodsPerDay < 2) durationPeriods = 1;
    }

    const expectedStudents = groupIds.reduce((sum, groupId) => {
      const group = groups.find((candidate) => candidate.id === groupId);
      return sum + (group?.size ?? 20);
    }, 0);

    return {
      id: `session-${i + 1}`,
      courseId: `course-${1 + rng.int(courseCount)}`,
      doctorId: `doctor-${1 + rng.int(doctorCount)}`,
      groupIds,
      studentIds,
      kind,
      durationPeriods,
      expectedStudents: Math.min(expectedStudents, 110),
      requiredRoomType: kind === 'lab' ? ('lab' as const) : undefined,
      locked: false,
    };
  });

  const doctorUnavailability: UnavailabilityBlock[] = [];
  for (const doctor of doctors) {
    if (rng.next() < 0.45) {
      const day = days[rng.int(days.length)] as number;
      const periodStart = rng.int(Math.max(1, periodsPerDay - 1));
      doctorUnavailability.push({
        ownerId: doctor.id,
        day,
        periodStart,
        periodEnd: Math.min(periodsPerDay - 1, periodStart + rng.int(2)),
      });
    }
  }

  const roomUnavailability: UnavailabilityBlock[] = [];
  for (const room of rooms) {
    if (rng.next() < 0.12) {
      roomUnavailability.push({
        ownerId: room.id,
        day: days[rng.int(days.length)] as number,
      });
    }
  }

  const constraints: SchedulerConstraint[] = [];
  for (const doctor of doctors) {
    if (doctor.preferredDays) {
      constraints.push({
        id: `preferred-doctor-${doctor.id}`,
        kind: 'preferred_days',
        nature: 'soft',
        weight: 1,
        scope: 'doctor',
        scopeId: doctor.id,
        days: doctor.preferredDays,
      });
    }
  }
  if (mode === 'exam') {
    constraints.push({
      id: 'exam-gap-soft',
      kind: 'exam_min_gap_slots',
      nature: 'soft',
      weight: 2,
      scope: 'group',
      scopeId: groups[0]?.id ?? 'group-1',
      minGapSlots: 2,
    });
  }

  return {
    mode,
    days: [...days],
    periodsPerDay,
    periodLengthMinutes: 50,
    examConfig: mode === 'exam' ? { maxExamsPerDay: 2, minGapSlots: 1 } : undefined,
    sessions,
    doctors,
    groups,
    rooms: includeRooms ? rooms : [],
    buildings: includeRooms ? buildings : [],
    doctorUnavailability,
    roomUnavailability: includeRooms ? roomUnavailability : [],
    constraints,
  };
}
