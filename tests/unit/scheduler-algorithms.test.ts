import { describe, expect, it } from 'vitest';
import {
  generateSyntheticInput,
  solveSchedule,
  validateSchedule,
  type AlgorithmId,
  type PlacementInput,
  type ScheduleResult,
  type SchedulerInput,
  type SchedulerSessionInput,
} from '@/lib/scheduler';

const ALGORITHMS: AlgorithmId[] = ['greedy', 'dsatur', 'backtracking'];

function session(
  id: string,
  overrides: Partial<SchedulerSessionInput> = {},
): SchedulerSessionInput {
  return {
    id,
    groupIds: [`g-${id}`],
    kind: 'lecture',
    durationPeriods: 1,
    locked: false,
    ...overrides,
  };
}

function baseInput(
  sessions: SchedulerSessionInput[],
  extra: Partial<SchedulerInput> = {},
): SchedulerInput {
  return {
    mode: 'timetable',
    days: [0, 1],
    periodsPerDay: 3,
    periodLengthMinutes: 60,
    sessions,
    ...extra,
  };
}

function placementsOf(result: ScheduleResult): PlacementInput[] {
  return result.placements.map((placement) => ({
    sessionId: placement.sessionId,
    day: placement.slot.day,
    period: placement.slot.period,
    ...(placement.roomId !== null ? { roomId: placement.roomId } : {}),
  }));
}

function expectNoHardViolations(input: SchedulerInput, result: ScheduleResult): void {
  const validation = validateSchedule(input, placementsOf(result));
  expect(validation.hardViolations, JSON.stringify(validation.hardViolations)).toEqual([]);
  expect(result.placements.every((placement) => placement.explanation !== undefined)).toBe(true);
}

function placementById(result: ScheduleResult, id: string) {
  return result.placements.find((placement) => placement.sessionId === id);
}

describe('algorithms on a complete graph (triangle)', () => {
  const input = baseInput(
    [
      session('a', { groupIds: ['g1'] }),
      session('b', { groupIds: ['g1'] }),
      session('c', { groupIds: ['g1'] }),
    ],
    { days: [0], periodsPerDay: 3 },
  );

  for (const algorithm of ALGORITHMS) {
    it(`${algorithm} uses 3 slots and explains every placement`, () => {
      const result = solveSchedule(input, { algorithm, seed: 7 });
      expect(result.placements).toHaveLength(3);
      expect(result.unscheduled).toHaveLength(0);
      expect(result.stats.colorsUsed).toBe(3);
      expect(result.stats.algorithm).toBe(algorithm);
      expectNoHardViolations(input, result);

      for (const placement of result.placements) {
        expect(placement.explanation.chosenSlot).toEqual(placement.slot);
        expect(placement.explanation.conflictingNeighbors).toHaveLength(2);
        expect(
          placement.explanation.conflictingNeighbors.every((neighbor) =>
            neighbor.reasons.some((reason) => reason.kind === 'same_group'),
          ),
        ).toBe(true);
        expect(placement.explanation.blockedSlots).toHaveLength(2);
        expect(
          placement.explanation.blockedSlots.every(
            (blocked) => blocked.blockedByNeighbors.length > 0,
          ),
        ).toBe(true);
        expect(Array.isArray(placement.explanation.constraintHits)).toBe(true);
        expect(placement.explanation.alternatives).toHaveLength(3);
        expect(
          placement.explanation.alternatives.find(
            (alternative) => alternative.slot.slotIndex === placement.slot.slotIndex,
          )?.feasible,
        ).toBe(true);
      }
    });
  }

  it('is deterministic for a fixed seed', () => {
    const first = solveSchedule(input, { algorithm: 'dsatur', seed: 99 });
    const second = solveSchedule(input, { algorithm: 'dsatur', seed: 99 });
    expect(second.placements).toEqual(first.placements);
    expect(second.unscheduled).toEqual(first.unscheduled);
    expect(second.score).toBe(first.score);
  });
});

describe('unsatisfiable inputs', () => {
  const input = baseInput(
    ['a', 'b', 'c', 'd'].map((id) => session(id, { groupIds: ['g1'] })),
    { days: [0], periodsPerDay: 3 },
  );

  for (const algorithm of ALGORITHMS) {
    it(`${algorithm} schedules 3 of 4 and reports the rest unscheduled`, () => {
      const result = solveSchedule(input, { algorithm, seed: 3 });
      expect(result.placements).toHaveLength(3);
      expect(result.unscheduled).toHaveLength(1);
      expect(result.unscheduled[0]?.reasons.length).toBeGreaterThan(0);
      expect(result.unscheduled[0]?.explanation.blockedSlots.length).toBeGreaterThan(0);
      expectNoHardViolations(input, result);
    });
  }

  it('backtracking reports backtracks on the unsatisfiable instance', () => {
    const result = solveSchedule(input, { algorithm: 'backtracking', seed: 3 });
    expect(result.stats.backtracks).toBeGreaterThan(0);
    expect(result.stats.nodesExplored).toBeGreaterThan(0);
  });

  it('backtracking honors the node limit with a graceful partial result', () => {
    const nodeLimitInput = baseInput([session('a'), session('b'), session('c'), session('d')], {
      days: [0],
      periodsPerDay: 2,
    });
    const result = solveSchedule(nodeLimitInput, {
      algorithm: 'backtracking',
      seed: 1,
      maxNodes: 1,
      timeoutMs: 10_000,
    });
    expect(result.stats.hitNodeLimit).toBe(true);
    expect(result.placements.length).toBeLessThan(4);
    expect(result.unscheduled.some((entry) => entry.reasons.includes('node_limit'))).toBe(true);
    expectNoHardViolations(nodeLimitInput, result);
  });
});

describe('durations and unavailability', () => {
  const input = baseInput(
    [
      session('a', { doctorId: 'd1', groupIds: ['g1'], durationPeriods: 2 }),
      session('b', { doctorId: 'd1', groupIds: ['g2'] }),
      session('c', { groupIds: ['g3'], durationPeriods: 2 }),
    ],
    {
      days: [0],
      periodsPerDay: 4,
      doctorUnavailability: [{ ownerId: 'd1', day: 0, periodStart: 0, periodEnd: 0 }],
    },
  );

  for (const algorithm of ALGORITHMS) {
    it(`${algorithm} avoids the doctor-unavailable period and respects durations`, () => {
      const result = solveSchedule(input, { algorithm, seed: 5 });
      expect(result.placements).toHaveLength(3);
      expectNoHardViolations(input, result);
      const a = placementById(result, 'a') as NonNullable<ReturnType<typeof placementById>>;
      expect(a.slot.period).toBeGreaterThanOrEqual(1);
      expect(a.occupiedSlots).toHaveLength(2);
      expect(a.occupiedSlots.every((slot) => slot.period >= 1)).toBe(true);
      const blockedPeriod0 = a.explanation.blockedSlots.find(
        (blocked) => blocked.slot.period === 0,
      );
      expect(blockedPeriod0?.reasons.some((reason) => reason.code === 'doctor_unavailable')).toBe(
        true,
      );
    });
  }

  it('reports duration longer than a day as unscheduled', () => {
    const longInput = baseInput([session('long', { durationPeriods: 5 }), session('ok')], {
      days: [0],
      periodsPerDay: 4,
    });
    const result = solveSchedule(longInput, { algorithm: 'greedy' });
    expect(result.unscheduled.map((entry) => entry.sessionId)).toEqual(['long']);
    expect(result.unscheduled[0]?.reasons).toContain('duration_exceeds_day');
    expect(placementById(result, 'ok')).toBeDefined();
  });
});

describe('fixed and locked sessions', () => {
  const input = baseInput([
    session('fixed', { groupIds: ['g1'], fixedSlot: { day: 1, period: 2 } }),
    session('locked', {
      groupIds: ['g2'],
      locked: true,
      lockedSlot: { day: 0, period: 1 },
    }),
    session('neighbor', { groupIds: ['g1'] }),
  ]);

  for (const algorithm of ALGORITHMS) {
    it(`${algorithm} honors fixed and locked slots`, () => {
      const result = solveSchedule(input, { algorithm, seed: 2 });
      expect(placementById(result, 'fixed')?.slot).toMatchObject({ day: 1, period: 2 });
      expect(placementById(result, 'locked')?.slot).toMatchObject({ day: 0, period: 1 });
      expectNoHardViolations(input, result);
    });
  }

  it('reports a conflicting locked session as locked_conflict', () => {
    const conflictInput = baseInput([
      session('l1', { doctorId: 'd1', locked: true, lockedSlot: { day: 0, period: 0 } }),
      session('l2', { doctorId: 'd1', locked: true, lockedSlot: { day: 0, period: 0 } }),
      session('free'),
    ]);
    const result = solveSchedule(conflictInput, { algorithm: 'greedy' });
    expect(placementById(result, 'l1')).toBeDefined();
    expect(result.unscheduled.map((entry) => entry.sessionId)).toEqual(['l2']);
    expect(result.unscheduled[0]?.reasons).toContain('locked_conflict');
  });

  it('reports locked sessions without a slot', () => {
    const strandedInput = baseInput([session('stranded', { locked: true }), session('free')]);
    const result = solveSchedule(strandedInput, { algorithm: 'dsatur' });
    expect(result.unscheduled[0]?.reasons).toContain('locked_without_placement');
    expect(placementById(result, 'free')).toBeDefined();
  });
});

describe('room assignment', () => {
  const input = baseInput(
    [
      session('lec', { groupIds: ['g1'], kind: 'lecture', expectedStudents: 30 }),
      session('lab', { groupIds: ['g2'], kind: 'lab', expectedStudents: 20 }),
      session('lec2', { groupIds: ['g1'], kind: 'lecture', expectedStudents: 30 }),
    ],
    {
      days: [0],
      periodsPerDay: 3,
      buildings: [{ id: 'b1' }, { id: 'b2' }],
      rooms: [
        { id: 'hall-small', capacity: 30, type: 'hall', buildingId: 'b1' },
        { id: 'hall-big', capacity: 100, type: 'hall', buildingId: 'b2' },
        { id: 'lab-room', capacity: 25, type: 'lab', buildingId: 'b1' },
        { id: 'lab-tiny', capacity: 10, type: 'lab', buildingId: 'b2' },
      ],
    },
  );

  for (const algorithm of ALGORITHMS) {
    it(`${algorithm} assigns best-fit typed rooms without double booking`, () => {
      const result = solveSchedule(input, { algorithm, seed: 4 });
      expect(result.placements).toHaveLength(3);
      expect(placementById(result, 'lab')?.roomId).toBe('lab-room');
      expect(placementById(result, 'lec')?.roomId).toBe('hall-small');
      expect(result.stats.roomsAssigned).toBe(3);
      expect(placementById(result, 'lec')?.explanation.room?.roomId).toBe('hall-small');
      expectNoHardViolations(input, result);
    });
  }

  it('moves a session to unscheduled when room unavailability blocks its lab', () => {
    const blockedInput: SchedulerInput = {
      ...input,
      roomUnavailability: [{ ownerId: 'lab-room', day: 0 }],
    };
    // lab-tiny is also too small for 20 students, so no lab fits at all.
    const result = solveSchedule(blockedInput, { algorithm: 'greedy' });
    expect(result.unscheduled.map((entry) => entry.sessionId)).toEqual(['lab']);
    expect(result.unscheduled[0]?.reasons).toContain('no_suitable_room');
    expect(result.unscheduled[0]?.attemptedSlot).not.toBeNull();
    expectNoHardViolations(blockedInput, result);
  });

  it('moves a session to unscheduled when every room is too small', () => {
    const tinyInput: SchedulerInput = {
      ...input,
      sessions: input.sessions.map((entry) =>
        entry.id === 'lec' ? { ...entry, expectedStudents: 500 } : entry,
      ),
    };
    const result = solveSchedule(tinyInput, { algorithm: 'dsatur' });
    expect(result.unscheduled.map((entry) => entry.sessionId)).toEqual(['lec']);
    expect(result.unscheduled[0]?.reasons).toContain('no_suitable_room');
  });
});

describe('hard custom constraints', () => {
  it('respects hard max_sessions_per_day for every algorithm', () => {
    const input = baseInput(
      [
        session('a', { doctorId: 'd1', groupIds: ['g1'] }),
        session('b', { doctorId: 'd1', groupIds: ['g2'] }),
        session('c', { doctorId: 'd1', groupIds: ['g3'] }),
      ],
      {
        days: [0, 1],
        periodsPerDay: 2,
        constraints: [
          {
            id: 'cap',
            kind: 'max_sessions_per_day',
            nature: 'hard',
            weight: 5,
            scope: 'doctor',
            scopeId: 'd1',
            maxSessions: 1,
          },
        ],
      },
    );
    for (const algorithm of ALGORITHMS) {
      const result = solveSchedule(input, { algorithm, seed: 6 });
      expect(result.placements, algorithm).toHaveLength(2);
      expectNoHardViolations(input, result);
    }
  });

  it('respects hard exam max-per-day and min-gap from examConfig', () => {
    const input: SchedulerInput = {
      mode: 'exam',
      days: [0, 1, 2],
      periodsPerDay: 3,
      examConfig: { maxExamsPerDay: 1, minGapSlots: 1 },
      sessions: [
        session('e1', { groupIds: ['g1'], kind: 'exam' }),
        session('e2', { groupIds: ['g1'], kind: 'exam' }),
      ],
    };
    for (const algorithm of ALGORITHMS) {
      const result = solveSchedule(input, { algorithm, seed: 8 });
      expect(result.placements, algorithm).toHaveLength(2);
      const [first, second] = result.placements;
      expect(first?.slot.day).not.toBe(second?.slot.day);
      const gap =
        Math.max(first?.slot.slotIndex ?? 0, second?.slot.slotIndex ?? 0) -
        Math.min(first?.slot.slotIndex ?? 0, second?.slot.slotIndex ?? 0) -
        1;
      expect(gap).toBeGreaterThanOrEqual(1);
      expectNoHardViolations(input, result);
    }
  });
});

describe('soft penalties and violations', () => {
  it('scores a violated soft preferred_days constraint and explains it', () => {
    const input = baseInput(
      [
        session('a', { doctorId: 'd1', groupIds: ['g1'] }),
        session('b', { doctorId: 'd2', groupIds: ['g1'] }),
      ],
      {
        days: [0, 1],
        periodsPerDay: 2,
        constraints: [
          {
            id: 'pref',
            kind: 'preferred_days',
            nature: 'soft',
            weight: 3,
            scope: 'doctor',
            scopeId: 'd1',
            days: [1],
          },
        ],
      },
    );
    const result = solveSchedule(input, { algorithm: 'greedy', seed: 1 });
    expect(result.score).toBeGreaterThanOrEqual(3);
    expect(
      result.violations.some(
        (violation) =>
          violation.constraintId === 'pref' &&
          violation.nature === 'soft' &&
          violation.penalty === 3,
      ),
    ).toBe(true);
    const a = placementById(result, 'a');
    expect(a?.explanation.constraintHits.some((hit) => hit.constraintId === 'pref')).toBe(true);
    expectNoHardViolations(input, result);
  });

  it('scores idle gaps inside a group day', () => {
    const input = baseInput(
      [
        session('early', { groupIds: ['g1'], fixedSlot: { day: 0, period: 0 } }),
        session('late', { groupIds: ['g1'], fixedSlot: { day: 0, period: 2 } }),
      ],
      { days: [0], periodsPerDay: 3 },
    );
    const result = solveSchedule(input, {
      algorithm: 'greedy',
      softWeights: { latePerPeriod: 0 },
    });
    expect(result.score).toBe(1);
    expect(result.violations.some((v) => v.kind === 'group_gap' && v.penalty === 1)).toBe(true);
  });

  it('scores doctor overload beyond the soft daily target', () => {
    const input = baseInput(
      [
        session('a', { doctorId: 'd1', groupIds: ['g1'], fixedSlot: { day: 0, period: 0 } }),
        session('b', { doctorId: 'd1', groupIds: ['g2'], fixedSlot: { day: 0, period: 1 } }),
        session('c', { doctorId: 'd1', groupIds: ['g3'], fixedSlot: { day: 0, period: 2 } }),
      ],
      {
        days: [0],
        periodsPerDay: 3,
        doctors: [{ id: 'd1', maxHoursPerDay: 1 }],
      },
    );
    const result = solveSchedule(input, {
      algorithm: 'greedy',
      softWeights: { latePerPeriod: 0, doctorOverloadPerHour: 2 },
    });
    // 3 hours with 60-minute periods, limit 1h -> excess 2h * 2 = 4.
    expect(result.score).toBe(4);
    expect(result.violations.some((v) => v.kind === 'doctor_overload')).toBe(true);
  });

  it('scores a violated soft exam gap', () => {
    const input: SchedulerInput = {
      mode: 'exam',
      days: [0],
      periodsPerDay: 2,
      sessions: [
        session('e1', { groupIds: ['g1'], kind: 'exam' }),
        session('e2', { groupIds: ['g1'], kind: 'exam' }),
      ],
      constraints: [
        {
          id: 'gap',
          kind: 'exam_min_gap_slots',
          nature: 'soft',
          weight: 2,
          scope: 'group',
          scopeId: 'g1',
          minGapSlots: 2,
        },
      ],
    };
    const result = solveSchedule(input, { algorithm: 'greedy', seed: 1 });
    expect(result.placements).toHaveLength(2);
    expect(
      result.violations.some(
        (v) => v.constraintId === 'gap' && v.nature === 'soft' && v.penalty > 0,
      ),
    ).toBe(true);
    expect(result.score).toBeGreaterThan(0);
    expectNoHardViolations(input, result);
  });
});

describe('auto algorithm and validation', () => {
  it('auto selects a concrete algorithm and solves fully', () => {
    const input = baseInput([
      session('a', { groupIds: ['g1'] }),
      session('b', { groupIds: ['g1'] }),
      session('c', { groupIds: ['g2'] }),
    ]);
    const result = solveSchedule(input, { algorithm: 'auto', seed: 11 });
    expect(result.stats.requestedAlgorithm).toBe('auto');
    expect(['greedy', 'dsatur', 'backtracking']).toContain(result.stats.algorithm);
    expect(result.placements).toHaveLength(3);
    expectNoHardViolations(input, result);
  });

  it('validateSchedule flags manual conflicts', () => {
    const input = baseInput([
      session('a', { groupIds: ['g1'] }),
      session('b', { groupIds: ['g1'] }),
    ]);
    const validation = validateSchedule(input, [
      { sessionId: 'a', day: 0, period: 0 },
      { sessionId: 'b', day: 0, period: 0 },
    ]);
    expect(validation.valid).toBe(false);
    expect(validation.hardViolations.length).toBeGreaterThan(0);
  });

  it('keeps zero hard violations on a generated instance for every algorithm', () => {
    const input = generateSyntheticInput(60, { seed: 7 });
    for (const algorithm of ALGORITHMS) {
      const result = solveSchedule(input, { algorithm, seed: 7, timeoutMs: 15_000 });
      expect(result.placements.length, algorithm).toBeGreaterThanOrEqual(50);
      expectNoHardViolations(input, result);
    }
  });
});
