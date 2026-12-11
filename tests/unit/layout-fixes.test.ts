import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  boundsSize,
  computeBounds,
  computeFitTransform,
  fitTransformToPoints,
} from '@/lib/schedule/graph-fit';
import { groupMapperWarnings } from '@/lib/generation/warnings';
import { BENCHMARK_ALGORITHM_COLORS } from '@/lib/benchmark/benchmark';
import {
  getMappedInput,
  invalidateMappedInputCache,
  MAPPED_INPUT_TTL_MS,
  setMappedInput,
} from '@/lib/generation/mapped-input-cache';
import type { SchedulerInput } from '@/lib/scheduler/types';
import { LIST_WINDOW_SIZE, useListWindow } from '@/components/paged-list';

describe('graph fit-to-view math', () => {
  it('returns null bounds for an empty point list', () => {
    expect(computeBounds([])).toBeNull();
    expect(computeBounds([], 12)).toBeNull();
  });

  it('computes the bounding box of all points, expanded by node radius', () => {
    const bounds = computeBounds(
      [
        { x: 10, y: 20 },
        { x: -5, y: 40 },
        { x: 30, y: 5 },
      ],
      5,
    );
    expect(bounds).toEqual({ minX: -10, minY: 0, maxX: 35, maxY: 45 });
    expect(boundsSize(bounds!)).toEqual({ width: 45, height: 45 });
  });

  it('skips non-finite points', () => {
    const bounds = computeBounds([
      { x: Number.NaN, y: 10 },
      { x: 0, y: 0 },
      { x: 10, y: 10 },
    ]);
    expect(bounds).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 10 });
  });

  it('scales a wide graph to fit with padding and centers it', () => {
    // 200x100 graph in an 800x600 viewport with 50px padding each side:
    // k = min((800-100)/200, (600-100)/100) = min(3.5, 5) = 3.5 -> clamped
    // to the default max scale 2.5 here; use explicit max to observe raw fit.
    const bounds = { minX: 0, minY: 0, maxX: 200, maxY: 100 };
    const tr = computeFitTransform(bounds, { width: 800, height: 600 }, { padding: 50, maxScale: 99 });
    expect(tr.k).toBeCloseTo(3.5);
    // Center of bounds (100, 50) lands at viewport center (400, 300).
    expect(tr.x + 100 * tr.k).toBeCloseTo(400);
    expect(tr.y + 50 * tr.k).toBeCloseTo(300);
    // Every corner stays inside the padded viewport.
    expect(tr.x).toBeGreaterThanOrEqual(50 - 1e-9);
    expect(tr.y).toBeGreaterThanOrEqual(50 - 1e-9);
    expect(tr.x + 200 * tr.k).toBeLessThanOrEqual(750 + 1e-9);
    expect(tr.y + 100 * tr.k).toBeLessThanOrEqual(550 + 1e-9);
  });

  it('is limited by the tighter dimension (height)', () => {
    const bounds = { minX: 0, minY: 0, maxX: 100, maxY: 400 };
    const tr = computeFitTransform(bounds, { width: 800, height: 600 }, { padding: 50, maxScale: 99 });
    expect(tr.k).toBeCloseTo((600 - 100) / 400);
  });

  it('clamps tiny graphs to maxScale and huge graphs to minScale', () => {
    const tiny = computeFitTransform(
      { minX: 0, minY: 0, maxX: 2, maxY: 2 },
      { width: 800, height: 600 },
    );
    expect(tiny.k).toBe(2.5);
    // Centered despite clamping.
    expect(tiny.x + 1 * tiny.k).toBeCloseTo(400);
    expect(tiny.y + 1 * tiny.k).toBeCloseTo(300);

    const huge = computeFitTransform(
      { minX: 0, minY: 0, maxX: 100_000, maxY: 100_000 },
      { width: 800, height: 600 },
    );
    expect(huge.k).toBe(0.08);
  });

  it('centers a single point at the clamped scale', () => {
    const tr = fitTransformToPoints([{ x: 42, y: -7 }], { width: 400, height: 300 });
    expect(tr.x + 42 * tr.k).toBeCloseTo(200);
    expect(tr.y + -7 * tr.k).toBeCloseTo(150);
  });

  it('returns the identity transform for empty bounds or a degenerate viewport', () => {
    expect(computeFitTransform(null, { width: 800, height: 600 })).toEqual({ x: 0, y: 0, k: 1 });
    expect(fitTransformToPoints([], { width: 800, height: 600 })).toEqual({ x: 0, y: 0, k: 1 });
    expect(
      computeFitTransform({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, { width: 0, height: 600 }),
    ).toEqual({ x: 0, y: 0, k: 1 });
  });

  it('accounts for node radius when fitting points', () => {
    const withRadius = fitTransformToPoints(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      { width: 600, height: 400 },
      { padding: 50, nodeRadius: 25, maxScale: 99 },
    );
    // Effective width is 100 + 2*25 = 150; height is 50 (radius only).
    expect(withRadius.k).toBeCloseTo(Math.min((600 - 100) / 150, (400 - 100) / 50));
    // Leftmost node disc edge sits exactly at the padding boundary.
    expect(withRadius.x + (0 - 25) * withRadius.k).toBeCloseTo(50);
  });
});

describe('grouping duplicate mapper warnings', () => {
  it('returns an empty list for no warnings', () => {
    expect(groupMapperWarnings([])).toEqual([]);
  });

  it('collapses identical codes into one line with a count, in first-seen order', () => {
    const grouped = groupMapperWarnings([
      { code: 'specificDateIgnored', id: 'a' },
      { code: 'unsupportedConstraint', id: 'b' },
      { code: 'specificDateIgnored', id: 'c' },
      { code: 'specificDateIgnored', id: 'd' },
      { code: 'unsupportedConstraint', id: 'e' },
    ]);
    expect(grouped.map((g) => [g.warning.code, g.count])).toEqual([
      ['specificDateIgnored', 3],
      ['unsupportedConstraint', 2],
    ]);
    // All originals are retained, in order.
    expect(grouped[0]!.warnings.map((w) => w.id)).toEqual(['a', 'c', 'd']);
    expect(grouped[1]!.warnings.map((w) => w.id)).toEqual(['b', 'e']);
    // The representative warning is the first occurrence.
    expect(grouped[0]!.warning.id).toBe('a');
  });

  it('keeps distinct codes on separate lines with count 1', () => {
    const grouped = groupMapperWarnings([
      { code: 'examConfigInvalid' },
      { code: 'invalidConstraint', id: 'x' },
    ]);
    expect(grouped).toHaveLength(2);
    expect(grouped.every((g) => g.count === 1)).toBe(true);
  });

  it('does not mutate the input warnings', () => {
    const input = [
      { code: 'specificDateIgnored', id: 'a' },
      { code: 'specificDateIgnored', id: 'b' },
    ];
    const snapshot = input.map((w) => ({ ...w }));
    groupMapperWarnings(input);
    expect(input).toEqual(snapshot);
  });
});

describe('benchmark algorithm colors', () => {
  it('gives each algorithm a distinct color', () => {
    const colors = Object.values(BENCHMARK_ALGORITHM_COLORS);
    expect(new Set(colors).size).toBe(3);
  });
});

describe('mapped input cache', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const fakeInput = { mode: 'timetable' } as unknown as SchedulerInput;

  it('returns fresh entries, expires after the TTL, and invalidates per org', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    invalidateMappedInputCache('org-cache-test');
    expect(getMappedInput('org-cache-test', 'timetable')).toBeNull();

    setMappedInput('org-cache-test', 'timetable', fakeInput);
    expect(getMappedInput('org-cache-test', 'timetable')).toBe(fakeInput);
    expect(getMappedInput('org-cache-test', 'exam')).toBeNull();

    vi.setSystemTime(new Date(Date.now() + MAPPED_INPUT_TTL_MS + 1));
    expect(getMappedInput('org-cache-test', 'timetable')).toBeNull();

    setMappedInput('org-cache-test', 'timetable', fakeInput);
    invalidateMappedInputCache('org-cache-test');
    expect(getMappedInput('org-cache-test', 'timetable')).toBeNull();
  });
});

describe('useListWindow', () => {
  it('shows the first 12 items, expands to all, and resets when items change', () => {
    const items = Array.from({ length: 30 }, (_, index) => index);
    const { result, rerender } = renderHook(
      ({ current }: { current: readonly number[] }) => useListWindow(current),
      { initialProps: { current: items } },
    );
    expect(result.current.visible).toHaveLength(LIST_WINDOW_SIZE);
    expect(result.current.hasMore).toBe(true);
    expect(result.current.total).toBe(30);

    act(() => result.current.setExpanded(true));
    expect(result.current.visible).toHaveLength(30);

    const replacement = Array.from({ length: 20 }, (_, index) => 100 + index);
    rerender({ current: replacement });
    expect(result.current.expanded).toBe(false);
    expect(result.current.visible).toEqual(replacement.slice(0, LIST_WINDOW_SIZE));
  });

  it('does not offer expansion for short lists', () => {
    const { result } = renderHook(() => useListWindow([1, 2, 3] as const));
    expect(result.current.visible).toEqual([1, 2, 3]);
    expect(result.current.hasMore).toBe(false);
  });
});
