/**
 * Pure diff helpers for schedule versions (Phase 5).
 *
 * A schedule version snapshot is the set of `schedule_entries` rows of one
 * schedule. Entries are keyed by `sessionId`, so a diff reports which
 * sessions were added, removed, moved, re-roomed, re-locked, or unchanged
 * between two snapshots. No database or UI imports.
 */

export interface ScheduleSnapshotEntry {
  sessionId: string;
  day: number;
  period: number;
  roomId: string | null;
  locked: boolean;
}

export type ScheduleDiffKind =
  | 'added'
  | 'removed'
  | 'moved'
  | 'room_changed'
  | 'lock_changed'
  | 'unchanged';

export interface ScheduleDiffRow {
  sessionId: string;
  kind: ScheduleDiffKind;
  before: ScheduleSnapshotEntry | null;
  after: ScheduleSnapshotEntry | null;
  slotChanged: boolean;
  roomChanged: boolean;
  lockChanged: boolean;
}

export interface ScheduleDiffSummary {
  added: number;
  removed: number;
  moved: number;
  roomChanged: number;
  lockChanged: number;
  unchanged: number;
  total: number;
}

export interface ScheduleDiff {
  rows: ScheduleDiffRow[];
  summary: ScheduleDiffSummary;
}

function sameSlot(a: ScheduleSnapshotEntry, b: ScheduleSnapshotEntry): boolean {
  return a.day === b.day && a.period === b.period;
}

function sameRoom(a: ScheduleSnapshotEntry, b: ScheduleSnapshotEntry): boolean {
  return a.roomId === b.roomId;
}

function classify(row: Omit<ScheduleDiffRow, 'kind'>): ScheduleDiffKind {
  if (row.before === null) return 'added';
  if (row.after === null) return 'removed';
  if (row.slotChanged || (row.roomChanged && row.after.roomId === null)) return 'moved';
  if (row.roomChanged) return 'room_changed';
  if (row.lockChanged) return 'lock_changed';
  return 'unchanged';
}

/**
 * Compare two schedule snapshots. Rows are sorted by session id so the diff
 * view and its unit tests are deterministic.
 */
export function diffSchedules(
  before: readonly ScheduleSnapshotEntry[],
  after: readonly ScheduleSnapshotEntry[],
): ScheduleDiff {
  const beforeById = new Map(before.map((entry) => [entry.sessionId, entry]));
  const afterById = new Map(after.map((entry) => [entry.sessionId, entry]));
  const sessionIds = [...new Set([...beforeById.keys(), ...afterById.keys()])].sort((a, b) =>
    a.localeCompare(b),
  );

  const rows: ScheduleDiffRow[] = sessionIds.map((sessionId) => {
    const previous = beforeById.get(sessionId) ?? null;
    const next = afterById.get(sessionId) ?? null;
    const slotChanged = Boolean(previous && next && !sameSlot(previous, next));
    const roomChanged = Boolean(previous && next && !sameRoom(previous, next));
    const lockChanged = Boolean(previous && next && previous.locked !== next.locked);
    const base = {
      sessionId,
      before: previous,
      after: next,
      slotChanged,
      roomChanged,
      lockChanged,
    };
    return { ...base, kind: classify(base) };
  });

  const summary: ScheduleDiffSummary = {
    added: 0,
    removed: 0,
    moved: 0,
    roomChanged: 0,
    lockChanged: 0,
    unchanged: 0,
    total: rows.length,
  };
  for (const row of rows) {
    if (row.kind === 'added') summary.added += 1;
    else if (row.kind === 'removed') summary.removed += 1;
    else if (row.kind === 'moved') summary.moved += 1;
    else if (row.kind === 'room_changed') summary.roomChanged += 1;
    else if (row.kind === 'lock_changed') summary.lockChanged += 1;
    else summary.unchanged += 1;
  }

  return { rows, summary };
}

/** Rows that represent a visible change (everything except `unchanged`). */
export function changedDiffRows(diff: ScheduleDiff): ScheduleDiffRow[] {
  return diff.rows.filter((row) => row.kind !== 'unchanged');
}
