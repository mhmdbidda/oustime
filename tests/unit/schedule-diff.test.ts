import { describe, expect, it } from 'vitest';
import { changedDiffRows, diffSchedules, type ScheduleSnapshotEntry } from '@/lib/schedule/diff';

function entry(
  sessionId: string,
  overrides: Partial<ScheduleSnapshotEntry> = {},
): ScheduleSnapshotEntry {
  return {
    sessionId,
    day: 0,
    period: 0,
    roomId: 'r1',
    locked: false,
    ...overrides,
  };
}

describe('schedule version diff', () => {
  it('classifies added, removed, moved, re-roomed, re-locked, and unchanged sessions', () => {
    const before = [
      entry('unchanged'),
      entry('moved', { day: 0, period: 1 }),
      entry('room', { roomId: 'r1' }),
      entry('lock', { locked: false }),
      entry('removed', { day: 2 }),
    ];
    const after = [
      entry('unchanged'),
      entry('moved', { day: 1, period: 0 }),
      entry('room', { roomId: 'r2' }),
      entry('lock', { locked: true }),
      entry('added', { day: 3 }),
    ];

    const diff = diffSchedules(before, after);
    const byId = new Map(diff.rows.map((row) => [row.sessionId, row]));

    expect(byId.get('unchanged')?.kind).toBe('unchanged');
    expect(byId.get('moved')?.kind).toBe('moved');
    expect(byId.get('moved')?.slotChanged).toBe(true);
    expect(byId.get('moved')?.roomChanged).toBe(false);
    expect(byId.get('room')?.kind).toBe('room_changed');
    expect(byId.get('room')?.roomChanged).toBe(true);
    expect(byId.get('lock')?.kind).toBe('lock_changed');
    expect(byId.get('lock')?.lockChanged).toBe(true);
    expect(byId.get('added')?.kind).toBe('added');
    expect(byId.get('removed')?.kind).toBe('removed');

    expect(diff.summary).toEqual({
      added: 1,
      removed: 1,
      moved: 1,
      roomChanged: 1,
      lockChanged: 1,
      unchanged: 1,
      total: 6,
    });
    expect(changedDiffRows(diff)).toHaveLength(5);
  });

  it('treats a slot and room change together as a move', () => {
    const diff = diffSchedules(
      [entry('s1', { day: 0, period: 0, roomId: 'r1' })],
      [entry('s1', { day: 1, period: 2, roomId: 'r2' })],
    );

    expect(diff.rows[0]?.kind).toBe('moved');
    expect(diff.rows[0]?.slotChanged).toBe(true);
    expect(diff.rows[0]?.roomChanged).toBe(true);
  });

  it('treats clearing the room as a move rather than a room change', () => {
    const diff = diffSchedules(
      [entry('s1', { roomId: 'r1' })],
      [entry('s1', { roomId: null })],
    );

    expect(diff.rows[0]?.kind).toBe('moved');
    expect(diff.rows[0]?.roomChanged).toBe(true);
  });

  it('is empty for two empty snapshots', () => {
    const diff = diffSchedules([], []);
    expect(diff.rows).toEqual([]);
    expect(diff.summary.total).toBe(0);
  });
});
