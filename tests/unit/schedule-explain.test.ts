import { describe, expect, it } from 'vitest';
import {
  explainSessionPlacement,
  solveSchedule,
  type PlacementInput,
  type SchedulerInput,
  type SchedulerSessionInput,
} from '@/lib/scheduler';
import {
  buildExplainPanelData,
  constraintHitTotal,
  feasibleAlternatives,
  slotLabelFrom,
  sortedAlternatives,
  summarizeBlockedSlots,
  summarizeRoomEligibility,
  type ExplanationLabels,
} from '@/lib/schedule/explain';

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

function placementsOf(result: ReturnType<typeof solveSchedule>): PlacementInput[] {
  return result.placements.map((placement) => ({
    sessionId: placement.sessionId,
    day: placement.slot.day,
    period: placement.slot.period,
    roomId: placement.roomId,
  }));
}

const labels: ExplanationLabels = {
  sessions: { a: 'A', b: 'B', c: 'C', d: 'D', lec: 'LEC', lab: 'LAB' },
  rooms: {
    'hall-small': 'Hall Small',
    'hall-big': 'Hall Big',
    'lab-room': 'Lab Room',
    'lab-tiny': 'Lab Tiny',
  },
  doctors: { d1: 'Dr One', d2: 'Dr Two' },
  groups: { g1: 'Group 1', g2: 'Group 2', g3: 'Group 3' },
};

describe('explainSessionPlacement (recomputed on demand)', () => {
  const triangle = baseInput(
    [
      session('a', { groupIds: ['g1'] }),
      session('b', { groupIds: ['g1'] }),
      session('c', { groupIds: ['g1'] }),
    ],
    { days: [0], periodsPerDay: 3 },
  );

  it('explains a scheduled session against stored placements', () => {
    const result = solveSchedule(triangle, { algorithm: 'greedy', seed: 7 });
    const placements = placementsOf(result);
    const explained = explainSessionPlacement(triangle, placements, 'a');
    expect(explained).not.toBeNull();
    if (!explained) throw new Error('expected explanation');
    expect(explained.scheduled).toBe(true);
    expect(explained.chosenSlot).toEqual(
      result.placements.find((placement) => placement.sessionId === 'a')?.slot,
    );
    // Every other slot is blocked by a same-group neighbor.
    expect(explained.blockedSlots).toHaveLength(2);
    expect(explained.blockedSlots.every((blocked) => blocked.blockedByNeighbors.length > 0)).toBe(
      true,
    );
    expect(
      explained.blockedSlots.every((blocked) =>
        blocked.reasons.some((reason) => reason.code === 'neighbor_conflict'),
      ),
    ).toBe(true);
    // All graph neighbors are reported with their conflict reason.
    expect(explained.conflictingNeighbors).toHaveLength(2);
    expect(
      explained.conflictingNeighbors.every((neighbor) =>
        neighbor.reasons.some((reason) => reason.kind === 'same_group'),
      ),
    ).toBe(true);
    // No neighbor overlaps the chosen slot in a valid schedule.
    expect(explained.conflictingNeighbors.every((n) => !n.overlapsChosen)).toBe(true);
    // The chosen slot is a feasible alternative.
    expect(explained.alternatives).toHaveLength(3);
    expect(
      explained.alternatives.find(
        (alternative) => alternative.slot.slotIndex === explained.chosenSlot?.slotIndex,
      )?.feasible,
    ).toBe(true);
    // The recomputed explanation matches the solver's own explanation.
    const solverExplanation = result.placements.find(
      (placement) => placement.sessionId === 'a',
    )?.explanation;
    expect(explained.blockedSlots).toEqual(solverExplanation?.blockedSlots);
    expect(explained.alternatives).toEqual(solverExplanation?.alternatives);
  });

  it('reports static blocks such as doctor unavailability', () => {
    const input = baseInput(
      [
        session('a', { doctorId: 'd1', groupIds: ['g1'], durationPeriods: 2 }),
        session('b', { doctorId: 'd1', groupIds: ['g2'] }),
      ],
      {
        days: [0],
        periodsPerDay: 4,
        doctorUnavailability: [{ ownerId: 'd1', day: 0, periodStart: 0, periodEnd: 0 }],
      },
    );
    const result = solveSchedule(input, { algorithm: 'greedy', seed: 5 });
    const explained = explainSessionPlacement(input, placementsOf(result), 'a');
    const blockedPeriod0 = explained?.blockedSlots.find((blocked) => blocked.slot.period === 0);
    expect(blockedPeriod0?.reasons.some((r) => r.code === 'doctor_unavailable')).toBe(true);
  });

  it('explains an unscheduled session with no feasible slot', () => {
    const input = baseInput(
      ['a', 'b', 'c', 'd'].map((id) => session(id, { groupIds: ['g1'] })),
      { days: [0], periodsPerDay: 3 },
    );
    const result = solveSchedule(input, { algorithm: 'greedy', seed: 3 });
    const explained = explainSessionPlacement(input, placementsOf(result), 'd');
    expect(explained?.scheduled).toBe(false);
    expect(explained?.chosenSlot).toBeNull();
    expect(explained?.blockedSlots).toHaveLength(3);
    expect(explained?.alternatives.every((a) => !a.feasible)).toBe(true);
    expect(explained?.conflictingNeighbors).toHaveLength(3);
    expect(explained?.constraintHits).toEqual([]);
  });

  it('explains locked sessions with locked_slot blocks on other slots', () => {
    const input = baseInput([
      session('locked', {
        groupIds: ['g2'],
        locked: true,
        lockedSlot: { day: 0, period: 1 },
      }),
      session('free'),
    ]);
    const result = solveSchedule(input, { algorithm: 'greedy' });
    const explained = explainSessionPlacement(input, placementsOf(result), 'locked');
    expect(explained?.chosenSlot).toMatchObject({ day: 0, period: 1 });
    expect(
      explained?.blockedSlots.every((blocked) =>
        blocked.reasons.some((reason) => reason.code === 'locked_slot'),
      ),
    ).toBe(true);
  });

  it('includes room eligibility when rooms are provided, and omits it slots-only', () => {
    const input = baseInput(
      [
        session('lec', { groupIds: ['g1'], kind: 'lecture', expectedStudents: 30 }),
        session('lab', { groupIds: ['g2'], kind: 'lab', expectedStudents: 20 }),
      ],
      {
        days: [0],
        periodsPerDay: 3,
        rooms: [
          { id: 'hall-small', capacity: 30, type: 'hall' },
          { id: 'lab-room', capacity: 25, type: 'lab' },
          { id: 'lab-tiny', capacity: 10, type: 'lab' },
        ],
      },
    );
    const result = solveSchedule(input, { algorithm: 'greedy', seed: 4 });
    const lab = explainSessionPlacement(input, placementsOf(result), 'lab');
    expect(lab?.room?.roomId).toBe('lab-room');
    expect(lab?.room?.eligibleRoomIds).toContain('lab-room');
    const tiny = lab?.room?.rejectedRooms.find((room) => room.roomId === 'lab-tiny');
    expect(tiny?.codes).toContain('capacity_too_small');
    const hall = lab?.room?.rejectedRooms.find((room) => room.roomId === 'hall-small');
    expect(hall?.codes).toContain('wrong_room_type');

    const slotsOnly = explainSessionPlacement(
      { ...triangle },
      placementsOf(solveSchedule(triangle, { algorithm: 'greedy' })),
      'a',
    );
    expect(slotsOnly?.room).toBeUndefined();
  });

  it('returns null for unknown sessions and ignores unknown placements', () => {
    const result = solveSchedule(triangle, { algorithm: 'greedy', seed: 7 });
    expect(explainSessionPlacement(triangle, placementsOf(result), 'missing')).toBeNull();
    const withGhost: PlacementInput[] = [
      ...placementsOf(result),
      { sessionId: 'ghost', day: 0, period: 0 },
      { sessionId: 'a', day: 99, period: 99 },
    ];
    // The ghost placement is ignored; the invalid re-placement of 'a' is
    // also ignored because its slot does not exist in the grid.
    const explained = explainSessionPlacement(triangle, withGhost, 'b');
    expect(explained?.scheduled).toBe(true);
  });

  it('surfaces marginal soft constraint hits', () => {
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
    const placements = placementsOf(result);
    // Force 'a' onto day 0 to guarantee the preferred-days miss.
    const forced: PlacementInput[] = placements.map((placement) =>
      placement.sessionId === 'a' ? { ...placement, day: 0, period: 0 } : placement,
    );
    const explained = explainSessionPlacement(input, forced, 'a');
    expect(
      explained?.constraintHits.some((hit) => hit.constraintId === 'pref' && hit.penalty === 3),
    ).toBe(true);
    if (!explained) throw new Error('expected explanation');
    expect(constraintHitTotal(explained)).toBeGreaterThanOrEqual(3);
  });
});

describe('explain panel shaping helpers', () => {
  const triangle = baseInput(
    [
      session('a', { groupIds: ['g1'] }),
      session('b', { groupIds: ['g1'] }),
      session('c', { groupIds: ['g1'] }),
    ],
    { days: [0], periodsPerDay: 3 },
  );

  it('summarizes blocked slots by reason code', () => {
    const result = solveSchedule(triangle, { algorithm: 'greedy', seed: 7 });
    const explained = explainSessionPlacement(triangle, placementsOf(result), 'a');
    if (!explained) throw new Error('expected explanation');
    const summary = summarizeBlockedSlots(explained);
    expect(summary.totalBlocked).toBe(2);
    expect(summary.feasibleCount).toBe(1);
    expect(summary.byCode['neighbor_conflict']).toBe(2);
    expect(summary.neighborBlockerCount).toBeGreaterThan(0);
  });

  it('sorts feasible alternatives before blocked ones, cheapest first', () => {
    const result = solveSchedule(triangle, { algorithm: 'greedy', seed: 7 });
    const explained = explainSessionPlacement(triangle, placementsOf(result), 'a');
    if (!explained) throw new Error('expected explanation');
    const sorted = sortedAlternatives(explained);
    expect(sorted[0]?.feasible).toBe(true);
    expect(sorted[0]?.slot.slotIndex).toBe(explained.chosenSlot?.slotIndex);
    expect(feasibleAlternatives(explained)).toHaveLength(1);
    const costs = sorted.filter((a) => a.feasible).map((a) => a.estimatedPenalty);
    expect(costs).toEqual([...costs].sort((x, y) => x - y));
  });

  it('summarizes room eligibility', () => {
    const input = baseInput(
      [session('lab', { groupIds: ['g2'], kind: 'lab', expectedStudents: 20 })],
      {
        days: [0],
        periodsPerDay: 2,
        rooms: [
          { id: 'lab-room', capacity: 25, type: 'lab' },
          { id: 'lab-tiny', capacity: 10, type: 'lab' },
        ],
      },
    );
    const result = solveSchedule(input, { algorithm: 'greedy' });
    const explained = explainSessionPlacement(input, placementsOf(result), 'lab');
    if (!explained) throw new Error('expected explanation');
    const summary = summarizeRoomEligibility(explained);
    expect(summary.hasRooms).toBe(true);
    expect(summary.assignedRoomId).toBe('lab-room');
    expect(summary.eligibleCount).toBeGreaterThanOrEqual(1);
    expect(summary.byCode['capacity_too_small']).toBe(1);
    const noRooms = summarizeRoomEligibility(
      explainSessionPlacement(
        triangle,
        placementsOf(solveSchedule(triangle, { algorithm: 'greedy' })),
        'a',
      ) as never,
    );
    expect(noRooms.hasRooms).toBe(false);
  });

  it('builds panel data locally and keeps unscheduled reasons', () => {
    const input = baseInput(
      ['a', 'b', 'c', 'd'].map((id) => session(id, { groupIds: ['g1'] })),
      { days: [0], periodsPerDay: 3 },
    );
    const result = solveSchedule(input, { algorithm: 'greedy', seed: 3 });
    const panel = buildExplainPanelData(input, placementsOf(result), 'd', {
      sessionLabel: 'D',
      dayLabels: { 0: 'Mon' },
      periodLabels: ['P1', 'P2', 'P3'],
      labels,
      unscheduledReasons: ['no_feasible_slot'],
    });
    expect(panel?.scheduled).toBe(false);
    expect(panel?.sessionLabel).toBe('D');
    expect(panel?.unscheduledReasons).toEqual(['no_feasible_slot']);
    expect(panel?.dayLabels).toEqual({ '0': 'Mon' });
    expect(
      buildExplainPanelData(input, placementsOf(result), 'missing', {
        sessionLabel: 'X',
        dayLabels: {},
        periodLabels: [],
        labels,
      }),
    ).toBeNull();
  });

  it('formats slot labels from day/period label maps', () => {
    expect(slotLabelFrom({ '1': 'Tue' }, ['08:00'], { slotIndex: 3, day: 1, period: 0 })).toBe(
      'Tue · 08:00',
    );
    expect(slotLabelFrom({}, [], { slotIndex: 0, day: 5, period: 2 })).toBe('5 · 3');
  });
});
