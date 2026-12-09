import { describe, expect, it } from 'vitest';
import {
  resolveAffected,
  solveSchedule,
  validateSchedule,
  type SchedulerInput,
  type SchedulerSessionInput,
} from '@/lib/scheduler';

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

function twoComponentInput(
  sessions: SchedulerSessionInput[],
  extra: Partial<SchedulerInput> = {},
): SchedulerInput {
  return {
    mode: 'timetable',
    days: [0],
    periodsPerDay: 4,
    sessions,
    ...extra,
  };
}

describe('incremental re-solve', () => {
  const sessions = [
    session('a1', { groupIds: ['ga'] }),
    session('a2', { groupIds: ['ga'] }),
    session('b1', { groupIds: ['gb'] }),
    session('b2', { groupIds: ['gb'] }),
  ];
  const original = twoComponentInput(sessions);
  const previous = solveSchedule(original, { algorithm: 'greedy', seed: 5 });
  const byId = (result: typeof previous, id: string) =>
    result.placements.find((placement) => placement.sessionId === id);

  it('re-solves only the changed component and reuses the other exactly', () => {
    const edited = twoComponentInput([
      session('a1', { groupIds: ['ga'], fixedSlot: { day: 0, period: 3 } }),
      session('a2', { groupIds: ['ga'] }),
      session('b1', { groupIds: ['gb'] }),
      session('b2', { groupIds: ['gb'] }),
    ]);
    const result = resolveAffected(edited, previous, ['a1'], { algorithm: 'greedy' });

    expect(byId(result, 'a1')?.slot).toMatchObject({ day: 0, period: 3 });
    expect(byId(result, 'b1')?.slot).toEqual(byId(previous, 'b1')?.slot);
    expect(byId(result, 'b2')?.slot).toEqual(byId(previous, 'b2')?.slot);
    expect(result.stats.incremental?.reSolvedSessionIds.sort()).toEqual(['a1', 'a2']);
    expect(result.stats.incremental?.reusedSessionIds.sort()).toEqual(['b1', 'b2']);
    expect(result.stats.incremental?.changedSessionIds).toEqual(['a1']);

    const validation = validateSchedule(
      edited,
      result.placements.map((placement) => ({
        sessionId: placement.sessionId,
        day: placement.slot.day,
        period: placement.slot.period,
      })),
    );
    expect(validation.hardViolations).toEqual([]);
  });

  it('reuses everything when nothing changed', () => {
    const result = resolveAffected(original, previous, [], { algorithm: 'greedy' });
    expect(result.stats.incremental?.reSolvedSessionIds).toEqual([]);
    expect(result.stats.nodesExplored).toBe(0);
    for (const placement of previous.placements) {
      expect(byId(result, placement.sessionId)?.slot).toEqual(placement.slot);
    }
  });

  it('keeps reserved rooms occupied while re-solving', () => {
    const withRooms: SchedulerInput = {
      ...twoComponentInput(sessions),
      rooms: [
        { id: 'r1', capacity: 50, type: 'hall' },
        { id: 'r2', capacity: 50, type: 'hall' },
      ],
    };
    const previousWithRooms = solveSchedule(withRooms, { algorithm: 'greedy', seed: 5 });
    const edited: SchedulerInput = {
      ...withRooms,
      sessions: [
        session('a1', { groupIds: ['ga'], fixedSlot: { day: 0, period: 2 } }),
        session('a2', { groupIds: ['ga'] }),
        session('b1', { groupIds: ['gb'] }),
        session('b2', { groupIds: ['gb'] }),
      ],
    };
    const result = resolveAffected(edited, previousWithRooms, ['a1'], { algorithm: 'greedy' });
    for (const id of ['b1', 'b2']) {
      expect(byId(result, id)?.slot).toEqual(byId(previousWithRooms, id)?.slot);
      expect(byId(result, id)?.roomId).toBe(byId(previousWithRooms, id)?.roomId);
    }
    const validation = validateSchedule(
      edited,
      result.placements.map((placement) => ({
        sessionId: placement.sessionId,
        day: placement.slot.day,
        period: placement.slot.period,
        roomId: placement.roomId ?? undefined,
      })),
    );
    expect(validation.hardViolations).toEqual([]);
  });
});

describe('optimization pass', () => {
  it('improves the soft score without breaking hard constraints', () => {
    const input: SchedulerInput = {
      mode: 'timetable',
      days: [0, 1],
      periodsPerDay: 2,
      periodLengthMinutes: 60,
      sessions: [
        session('a', { doctorId: 'd1', groupIds: ['g1'] }),
        session('b', { doctorId: 'd2', groupIds: ['g1'] }),
      ],
      constraints: [
        {
          id: 'pref',
          kind: 'preferred_days',
          nature: 'soft',
          weight: 10,
          scope: 'doctor',
          scopeId: 'd1',
          days: [1],
        },
      ],
    };
    const plain = solveSchedule(input, { algorithm: 'greedy', seed: 42 });
    const optimized = solveSchedule(input, {
      algorithm: 'greedy',
      seed: 42,
      optimize: true,
      optimizationIterations: 3000,
    });
    expect(plain.score).toBeGreaterThanOrEqual(10);
    expect(optimized.score).toBeLessThan(plain.score);
    expect(optimized.stats.optimizations).toBeDefined();
    expect(optimized.stats.optimizations?.finalScore).toBeLessThanOrEqual(
      optimized.stats.optimizations?.initialScore ?? Number.POSITIVE_INFINITY,
    );
    const validation = validateSchedule(
      input,
      optimized.placements.map((placement) => ({
        sessionId: placement.sessionId,
        day: placement.slot.day,
        period: placement.slot.period,
      })),
    );
    expect(validation.hardViolations).toEqual([]);
  });

  it('never moves fixed sessions while optimizing', () => {
    const input: SchedulerInput = {
      mode: 'timetable',
      days: [0, 1],
      periodsPerDay: 3,
      sessions: [
        session('pinned', { groupIds: ['g1'], fixedSlot: { day: 1, period: 1 } }),
        session('free', { groupIds: ['g2'] }),
      ],
    };
    const result = solveSchedule(input, {
      algorithm: 'greedy',
      seed: 9,
      optimize: true,
      optimizationIterations: 500,
    });
    expect(
      result.placements.find((placement) => placement.sessionId === 'pinned')?.slot,
    ).toMatchObject({ day: 1, period: 1 });
  });
});
