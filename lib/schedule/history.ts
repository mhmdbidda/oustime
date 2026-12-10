/**
 * Generic immutable undo/redo history used by the schedule editor.
 *
 * The editor stores complete entry snapshots because they are small,
 * serializable, and make undo deterministic even when a server action
 * returned a normalized result. The helper is pure so it can be unit
 * tested without React.
 */

export interface ScheduleHistory<T> {
  past: readonly T[];
  present: T;
  future: readonly T[];
  limit: number;
}

export function createHistory<T>(present: T, limit = 50): ScheduleHistory<T> {
  const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.trunc(limit)) : 50;
  return { past: [], present, future: [], limit: safeLimit };
}

/** The present value is unchanged, so the history is returned as-is. */
export function pushHistory<T>(history: ScheduleHistory<T>, next: T): ScheduleHistory<T> {
  if (Object.is(history.present, next)) return history;
  const past = [...history.past, history.present];
  const overflow = Math.max(0, past.length - history.limit);
  return {
    past: overflow > 0 ? past.slice(overflow) : past,
    present: next,
    future: [],
    limit: history.limit,
  };
}

export function canUndo<T>(history: ScheduleHistory<T>): boolean {
  return history.past.length > 0;
}

export function canRedo<T>(history: ScheduleHistory<T>): boolean {
  return history.future.length > 0;
}

export function undoHistory<T>(history: ScheduleHistory<T>): ScheduleHistory<T> {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1] as T;
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
    limit: history.limit,
  };
}

export function redoHistory<T>(history: ScheduleHistory<T>): ScheduleHistory<T> {
  if (history.future.length === 0) return history;
  const next = history.future[0] as T;
  return {
    past: [...history.past, history.present],
    present: next,
    future: history.future.slice(1),
    limit: history.limit,
  };
}

/** Replace the present (e.g. after a realtime refresh) without adding an undo step. */
export function resetHistory<T>(history: ScheduleHistory<T>, present: T): ScheduleHistory<T> {
  return { ...history, present };
}

export function historyDepth<T>(history: ScheduleHistory<T>): {
  undo: number;
  redo: number;
} {
  return { undo: history.past.length, redo: history.future.length };
}
