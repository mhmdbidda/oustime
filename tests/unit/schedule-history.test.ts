import { describe, expect, it } from 'vitest';
import {
  canRedo,
  canUndo,
  createHistory,
  historyDepth,
  pushHistory,
  redoHistory,
  resetHistory,
  undoHistory,
} from '@/lib/schedule/history';

describe('schedule editor history', () => {
  it('undoes and redoes a sequence of snapshots', () => {
    let history = createHistory({ value: 0 });
    history = pushHistory(history, { value: 1 });
    history = pushHistory(history, { value: 2 });

    expect(history.present.value).toBe(2);
    expect(canUndo(history)).toBe(true);
    expect(canRedo(history)).toBe(false);

    history = undoHistory(history);
    expect(history.present.value).toBe(1);
    expect(canRedo(history)).toBe(true);

    history = undoHistory(history);
    expect(history.present.value).toBe(0);
    expect(canUndo(history)).toBe(false);

    history = redoHistory(history);
    expect(history.present.value).toBe(1);

    history = redoHistory(history);
    expect(history.present.value).toBe(2);
    expect(historyDepth(history)).toEqual({ undo: 2, redo: 0 });
  });

  it('drops the redo branch when a new snapshot is pushed after undo', () => {
    let history = createHistory('a');
    history = pushHistory(history, 'b');
    history = undoHistory(history);
    history = pushHistory(history, 'c');

    expect(history.present).toBe('c');
    expect(canRedo(history)).toBe(false);
    expect(history.past).toEqual(['a']);
  });

  it('does not add an undo step for an identical present value', () => {
    const history = createHistory({ entries: ['a'] });
    const same = pushHistory(history, history.present);

    expect(same).toBe(history);
    expect(canUndo(same)).toBe(false);
  });

  it('caps the undo stack at the configured limit', () => {
    let history = createHistory(0, 2);
    history = pushHistory(history, 1);
    history = pushHistory(history, 2);
    history = pushHistory(history, 3);

    expect(history.past).toEqual([1, 2]);
    history = undoHistory(history);
    expect(history.present).toBe(2);
    expect(history.past).toEqual([1]);
  });

  it('resets the present without touching the undo stack', () => {
    let history = createHistory(0);
    history = pushHistory(history, 1);
    history = resetHistory(history, 5);

    expect(history.present).toBe(5);
    expect(history.past).toEqual([0]);
    expect(undoHistory(history).present).toBe(0);
  });

  it('returns the same history when undo/redo is empty', () => {
    const history = createHistory('only');
    expect(undoHistory(history)).toBe(history);
    expect(redoHistory(history)).toBe(history);
  });
});
