import { describe, expect, it } from 'vitest';
import {
  applyEntryLocks,
  assessDropTarget,
  buildPreviousResult,
  buildQuickDropContext,
  candidateEntries,
  placementsFromEntries,
  validateDrop,
  type ScheduleEditorEntry,
} from '@/lib/schedule/editor';
import { validateSchedule } from '@/lib/scheduler';
import type { SchedulerInput, SchedulerSessionInput } from '@/lib/scheduler';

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

function input(
  sessions: SchedulerSessionInput[],
  overrides: Partial<SchedulerInput> = {},
): SchedulerInput {
  return {
    mode: 'timetable',
    days: [0, 1],
    periodsPerDay: 4,
    sessions,
    rooms: [
      { id: 'r1', capacity: 40, type: 'hall' },
      { id: 'r2', capacity: 40, type: 'hall' },
    ],
    ...overrides,
  };
}

function entry(
  sessionId: string,
  day: number,
  period: number,
  roomId: string | null,
  locked = false,
): ScheduleEditorEntry {
  return { sessionId, day, period, roomId, locked };
}

describe('schedule editor drop validation', () => {
  it('rejects a slot occupied by a conflicting group session and accepts a free slot', () => {
    const engineInput = input([
      session('a1', { groupIds: ['g1'] }),
      session('a2', { groupIds: ['g1'] }),
    ]);
    const entries = [entry('a1', 0, 0, 'r1'), entry('a2', 0, 1, 'r2')];

    const blocked = validateDrop(engineInput, entries, 'a2', { day: 0, period: 0, roomId: 'r2' });
    expect(blocked.valid).toBe(false);
    expect(blocked.issues.some((issue) => issue.code === 'neighbor_conflict')).toBe(true);

    const allowed = validateDrop(engineInput, entries, 'a2', { day: 1, period: 0, roomId: 'r2' });
    expect(allowed.valid).toBe(true);
    expect(allowed.issues).toEqual([]);
  });

  it('rejects a room that is already booked and accepts another room', () => {
    const engineInput = input([session('a1'), session('a2')]);
    const entries = [entry('a1', 0, 0, 'r1'), entry('a2', 0, 1, 'r1')];

    const blocked = validateDrop(engineInput, entries, 'a2', { day: 0, period: 0, roomId: 'r1' });
    expect(blocked.valid).toBe(false);
    expect(blocked.issues.some((issue) => issue.code === 'room_double_booked')).toBe(true);

    const allowed = validateDrop(engineInput, entries, 'a2', { day: 0, period: 0, roomId: 'r2' });
    expect(allowed.valid).toBe(true);
  });

  it('rejects a room type mismatch for a lab session', () => {
    const engineInput = input([session('lab1', { kind: 'lab' })], {
      rooms: [
        { id: 'r1', capacity: 40, type: 'hall' },
        { id: 'r2', capacity: 40, type: 'lab' },
      ],
    });
    const entries = [entry('lab1', 0, 0, 'r2')];

    const blocked = validateDrop(engineInput, entries, 'lab1', { day: 0, period: 1, roomId: 'r1' });
    expect(blocked.valid).toBe(false);
    expect(blocked.issues.some((issue) => issue.code === 'room_type_mismatch')).toBe(true);

    const allowed = validateDrop(engineInput, entries, 'lab1', { day: 0, period: 1, roomId: 'r2' });
    expect(allowed.valid).toBe(true);
  });

  it('treats dropping on the current slot as a valid no-op', () => {
    const engineInput = input([session('a1')]);
    const entries = [entry('a1', 0, 0, 'r1')];
    expect(validateDrop(engineInput, entries, 'a1', { day: 0, period: 0 })).toEqual({
      valid: true,
      issues: [],
    });
  });

  it('keeps the current room when the target omits it', () => {
    const entries = [entry('a1', 0, 0, 'r1')];
    const next = candidateEntries(entries, 'a1', { day: 1, period: 2 });
    expect(next[0]).toEqual(entry('a1', 1, 2, 'r1'));
  });

  it('adds an entry for a previously unscheduled session', () => {
    const entries = [entry('a1', 0, 0, 'r1')];
    const next = candidateEntries(entries, 'a2', { day: 1, period: 1, roomId: 'r2' });
    expect(next).toHaveLength(2);
    expect(next.find((item) => item.sessionId === 'a2')).toEqual(entry('a2', 1, 1, 'r2'));
  });
});

describe('schedule editor engine input', () => {
  it('pins locked entries with their room and clears other engine locks', () => {
    const engineInput = input([
      session('a1', { locked: true, fixedSlot: { day: 0, period: 0 } }),
      session('a2', { locked: true }),
    ]);
    const entries = [entry('a1', 1, 2, 'r2', true), entry('a2', 0, 1, 'r1', false)];

    const withLocks = applyEntryLocks(engineInput, entries);
    const a1 = withLocks.sessions.find((item) => item.id === 'a1');
    const a2 = withLocks.sessions.find((item) => item.id === 'a2');

    expect(a1?.locked).toBe(true);
    expect(a1?.lockedSlot).toEqual({ day: 1, period: 2, roomId: 'r2' });
    expect(a2?.locked).toBe(false);
    expect(a2?.lockedSlot).toBeNull();
  });

  it('pins only locked entries during re-optimisation', () => {
    const engineInput = input([session('a1'), session('a2')]);
    const entries = [entry('a1', 0, 0, 'r1', true), entry('a2', 0, 1, 'r2', false)];
    const withLocks = applyEntryLocks(engineInput, entries);

    expect(withLocks.sessions[0]?.lockedSlot).toEqual({ day: 0, period: 0, roomId: 'r1' });
    expect(withLocks.sessions[1]?.lockedSlot).toBeNull();
  });

  it('builds a previous engine result from entries and unscheduled sessions', () => {
    const engineInput = input([
      session('a1', { durationPeriods: 2 }),
      session('a2'),
      session('a3'),
    ]);
    const entries = [entry('a1', 0, 1, 'r1'), entry('a2', 1, 3, 'r2')];

    const previous = buildPreviousResult(engineInput, entries, [
      { sessionId: 'a3', reasons: ['no_suitable_room'] },
    ]);

    expect(previous.placements).toHaveLength(2);
    expect(previous.placements[0]?.occupiedSlots.map((slot) => slot.period)).toEqual([1, 2]);
    expect(previous.placements[0]?.roomId).toBe('r1');
    expect(previous.unscheduled).toHaveLength(1);
    expect(previous.unscheduled[0]?.sessionId).toBe('a3');
    expect(previous.unscheduled[0]?.reasons).toEqual(['no_suitable_room']);
    expect(previous.stats.sessionsScheduled).toBe(2);
    expect(previous.stats.sessionsUnscheduled).toBe(1);
  });

  it('skips entries with an invalid start slot when building a previous result', () => {
    const engineInput = input([session('a1')]);
    const previous = buildPreviousResult(engineInput, [entry('a1', 9, 0, 'r1')]);
    expect(previous.placements).toHaveLength(0);
    expect(previous.unscheduled[0]?.sessionId).toBe('a1');
  });

  it('converts entries to engine placement inputs', () => {
    const placements = placementsFromEntries([
      entry('a1', 0, 0, 'r1'),
      entry('a2', 1, 2, null),
    ]);
    expect(placements).toEqual([
      { sessionId: 'a1', day: 0, period: 0, roomId: 'r1' },
      { sessionId: 'a2', day: 1, period: 2, roomId: null },
    ]);
  });

  it('exposes the candidate validation so servers need not re-validate', () => {
    const engineInput = input([session('a1'), session('a2')]);
    const entries = [entry('a1', 0, 0, 'r1'), entry('a2', 0, 1, 'r2')];
    const result = validateDrop(engineInput, entries, 'a2', { day: 1, period: 0, roomId: 'r2' });
    expect(result.valid).toBe(true);
    const expected = validateSchedule(
      engineInput,
      placementsFromEntries(candidateEntries(entries, 'a2', { day: 1, period: 0, roomId: 'r2' })),
    );
    expect(result.candidateValidation?.score).toBe(expected.score);
    expect(result.candidateValidation?.hardViolations).toEqual(expected.hardViolations);
  });
});

describe('fast targeted drop assessment (drag feedback)', () => {
  it('rejects neighbor overlaps and accepts free slots, agreeing with validateDrop', () => {
    const engineInput = input([
      session('a1', { groupIds: ['g1'] }),
      session('a2', { groupIds: ['g1'] }),
    ]);
    const entries = [entry('a1', 0, 0, 'r1'), entry('a2', 0, 1, 'r2')];
    const ctx = buildQuickDropContext(engineInput);

    const blocked = assessDropTarget(engineInput, entries, 'a2', { day: 0, period: 0 }, ctx);
    expect(blocked.valid).toBe(false);
    expect(blocked.issues[0]?.code).toBe('neighbor_conflict');
    expect(validateDrop(engineInput, entries, 'a2', { day: 0, period: 0 }).valid).toBe(false);

    const allowed = assessDropTarget(engineInput, entries, 'a2', { day: 1, period: 0 }, ctx);
    expect(allowed.valid).toBe(true);
    expect(validateDrop(engineInput, entries, 'a2', { day: 1, period: 0 }).valid).toBe(true);
  });

  it('rejects duration overflow and out-of-range days', () => {
    const engineInput = input([session('a1', { durationPeriods: 2 })]);
    const entries = [entry('a1', 0, 0, 'r1')];
    const ctx = buildQuickDropContext(engineInput);
    expect(assessDropTarget(engineInput, entries, 'a1', { day: 0, period: 3 }, ctx).issues[0]?.code).toBe(
      'duration_overflow',
    );
    expect(assessDropTarget(engineInput, entries, 'a1', { day: 9, period: 0 }, ctx).valid).toBe(false);
  });

  it('rejects double-booked, wrong-type, too-small, and unavailable rooms', () => {
    const engineInput = input(
      [session('a1'), session('a2', { kind: 'lab', expectedStudents: 50 })],
      {
        rooms: [
          { id: 'r1', capacity: 40, type: 'hall' },
          { id: 'r2', capacity: 80, type: 'lab' },
        ],
        doctorUnavailability: [],
        roomUnavailability: [{ ownerId: 'r2', day: 1, periodStart: 1, periodEnd: 1 }],
      },
    );
    const entries = [entry('a1', 0, 0, 'r1'), entry('a2', 0, 1, 'r2')];
    const ctx = buildQuickDropContext(engineInput);

    // Slot move keeping r1 into a1's occupied slot with the same room.
    expect(
      assessDropTarget(engineInput, entries, 'a1', { day: 0, period: 0, roomId: 'r1' }, ctx).valid,
    ).toBe(true);
    // Lab session into a hall room: type mismatch (also too small, type first).
    expect(
      assessDropTarget(engineInput, entries, 'a2', { day: 0, period: 2, roomId: 'r1' }, ctx)
        .issues[0]?.code,
    ).toBe('room_type_mismatch');
    // Lab room at capacity but unavailable that period.
    expect(
      assessDropTarget(engineInput, entries, 'a2', { day: 1, period: 1, roomId: 'r2' }, ctx)
        .issues[0]?.code,
    ).toBe('room_unavailable');
    // Room double-booked by the other session at the same slot.
    const booked = assessDropTarget(
      engineInput,
      entries,
      'a1',
      { day: 0, period: 1, roomId: 'r2' },
      ctx,
    );
    expect(booked.valid).toBe(false);
    expect(['room_type_mismatch', 'room_double_booked']).toContain(booked.issues[0]?.code);
    // Free lab slot in the lab room is fine.
    expect(
      assessDropTarget(engineInput, entries, 'a2', { day: 1, period: 2, roomId: 'r2' }, ctx).valid,
    ).toBe(true);
  });

  it('rejects slots where the doctor is unavailable, with whole-day blocks', () => {
    const engineInput = input([session('a1', { doctorId: 'd1' })], {
      doctorUnavailability: [{ ownerId: 'd1', day: 1 }],
    });
    const entries = [entry('a1', 0, 0, 'r1')];
    const ctx = buildQuickDropContext(engineInput);
    expect(
      assessDropTarget(engineInput, entries, 'a1', { day: 1, period: 2 }, ctx).issues[0]?.code,
    ).toBe('doctor_unavailable');
    expect(assessDropTarget(engineInput, entries, 'a1', { day: 0, period: 2 }, ctx).valid).toBe(true);
  });
});
