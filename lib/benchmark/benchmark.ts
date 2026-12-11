/**
 * Benchmark suite logic (Phase 6): runs the pure scheduling engine's
 * three concrete algorithms on generated datasets and shapes the
 * results for charts, tables, and CSV export.
 *
 * Two modes per dataset size:
 * - `rooms`: the normal generator output — rooms included, with enough
 *   lab rooms/capacity that nearly every session can be scheduled, so
 *   the comparison measures the slot algorithms plus room assignment.
 * - `slotsOnly`: no rooms at all (pure graph coloring) on a *denser*
 *   conflict graph — far fewer groups/doctors per session and a shorter
 *   day (6 periods) — so greedy, DSATUR, and backtracking separate
 *   visibly in scheduled count, colors, runtime, and backtracks.
 *
 * This module is pure engine code (no UI/DB imports) so it runs in the
 * benchmark Web Worker and in unit tests.
 */
import { generateSyntheticInput } from '@/lib/scheduler/generate';
import { solveSchedule } from '@/lib/scheduler/engine';
import type { ResolvedAlgorithm, SchedulerInput } from '@/lib/scheduler/types';

export const BENCHMARK_SESSION_COUNTS = [50, 200, 1000] as const;
export type BenchmarkSessionCount = (typeof BENCHMARK_SESSION_COUNTS)[number];

export const BENCHMARK_ALGORITHMS: readonly ResolvedAlgorithm[] = [
  'greedy',
  'dsatur',
  'backtracking',
];

/**
 * Brand-based chart colors, one per algorithm, shared by every chart,
 * the results table, and the legend. Teal for Welsh–Powell greedy, a
 * deep gold for DSATUR, and a contrasting plum for backtracking. The
 * three hues are far apart in lightness and hue (greedy darkest teal,
 * DSATUR mid gold, backtracking violet-plum); the benchmark panel adds
 * per-algorithm bar patterns on top so series stay distinguishable for
 * color-blind readers even in grayscale.
 */
export const BENCHMARK_ALGORITHM_COLORS: Record<ResolvedAlgorithm, string> = {
  greedy: '#0f766e',
  dsatur: '#b8860b',
  backtracking: '#6d28d9',
};

export type BenchmarkMode = 'rooms' | 'slotsOnly';
export const BENCHMARK_MODES: readonly BenchmarkMode[] = ['rooms', 'slotsOnly'];

/** Per-run budgets. The node budget bounds dense backtracking searches. */
export const BENCHMARK_TIMEOUT_MS = 15_000;
export const BENCHMARK_MAX_NODES = 60_000;

export interface BenchmarkRow {
  sessionCount: number;
  mode: BenchmarkMode;
  algorithm: ResolvedAlgorithm;
  runtimeMs: number;
  colorsUsed: number;
  distinctStartSlots: number;
  score: number;
  scheduled: number;
  unscheduled: number;
  nodesExplored: number;
  backtracks: number;
  timedOut: boolean;
  hitNodeLimit: boolean;
  hardViolations: number;
}

export interface BenchmarkProgress {
  completed: number;
  total: number;
  current: { sessionCount: number; mode: BenchmarkMode; algorithm: ResolvedAlgorithm } | null;
}

export interface BenchmarkSuiteOptions {
  sessionCounts?: readonly number[];
  modes?: readonly BenchmarkMode[];
  algorithms?: readonly ResolvedAlgorithm[];
  seed?: number;
  timeoutMsPerRun?: number;
  maxNodesPerRun?: number;
  /** Called before a run (`row` is null) and after it (`row` is its result). */
  onProgress?: (progress: BenchmarkProgress, row: BenchmarkRow | null) => void;
}

/** Groups/doctors for the dense slots-only shape (~n/16, fewer than normal). */
export function denseSlotsOnlyGroupCount(sessionCount: number): number {
  return Math.max(4, Math.round(sessionCount / 16));
}

/**
 * Build one benchmark instance with the engine's synthetic generator.
 * Slots-only mode drops rooms and compresses the graph (fewer
 * groups/doctors, 6 periods/day) so the algorithms diverge.
 */
export function buildBenchmarkInput(
  sessionCount: number,
  mode: BenchmarkMode,
  seed: number,
): SchedulerInput {
  if (mode === 'slotsOnly') {
    const denseCount = denseSlotsOnlyGroupCount(sessionCount);
    return generateSyntheticInput(sessionCount, {
      seed,
      groupCount: denseCount,
      doctorCount: denseCount,
      periodsPerDay: 6,
      includeRooms: false,
    });
  }
  return generateSyntheticInput(sessionCount, { seed });
}

function runOne(
  input: SchedulerInput,
  sessionCount: number,
  mode: BenchmarkMode,
  algorithm: ResolvedAlgorithm,
  seed: number,
  timeoutMsPerRun: number,
  maxNodesPerRun: number,
): BenchmarkRow {
  const result = solveSchedule(input, {
    algorithm,
    seed,
    timeoutMs: timeoutMsPerRun,
    maxNodes: maxNodesPerRun,
    optimize: false,
  });
  return {
    sessionCount,
    mode,
    algorithm,
    runtimeMs: result.stats.runtimeMs,
    colorsUsed: result.stats.colorsUsed,
    distinctStartSlots: result.stats.distinctStartSlots,
    score: result.score,
    scheduled: result.placements.length,
    unscheduled: result.unscheduled.length,
    nodesExplored: result.stats.nodesExplored,
    backtracks: result.stats.backtracks,
    timedOut: result.stats.timedOut,
    hitNodeLimit: result.stats.hitNodeLimit,
    hardViolations: result.violations.filter((violation) => violation.nature === 'hard').length,
  };
}

/**
 * Run every (size × mode × algorithm) combination in a stable order,
 * reporting progress after each run. Synchronous: callers run this in
 * a Web Worker (see `benchmark.worker.ts`) so the UI stays responsive.
 */
export function runBenchmarkSuite(options: BenchmarkSuiteOptions = {}): BenchmarkRow[] {
  const sessionCounts = [...(options.sessionCounts ?? BENCHMARK_SESSION_COUNTS)];
  const modes = [...(options.modes ?? BENCHMARK_MODES)];
  const algorithms = [...(options.algorithms ?? BENCHMARK_ALGORITHMS)];
  const seed = options.seed ?? 42;
  const timeoutMsPerRun = options.timeoutMsPerRun ?? BENCHMARK_TIMEOUT_MS;
  const maxNodesPerRun = options.maxNodesPerRun ?? BENCHMARK_MAX_NODES;

  const total = sessionCounts.length * modes.length * algorithms.length;
  const rows: BenchmarkRow[] = [];
  let completed = 0;

  for (const sessionCount of sessionCounts) {
    for (const mode of modes) {
      const input = buildBenchmarkInput(sessionCount, mode, seed);
      for (const algorithm of algorithms) {
        options.onProgress?.(
          { completed, total, current: { sessionCount, mode, algorithm } },
          null,
        );
        const row = runOne(
          input,
          sessionCount,
          mode,
          algorithm,
          seed,
          timeoutMsPerRun,
          maxNodesPerRun,
        );
        rows.push(row);
        completed += 1;
        options.onProgress?.({ completed, total, current: { sessionCount, mode, algorithm } }, row);
      }
    }
  }
  return rows;
}

export type BenchmarkMetric = 'runtimeMs' | 'colorsUsed' | 'score' | 'backtracks';

export interface BenchmarkChartPoint {
  sessionCount: number;
  mode: BenchmarkMode;
  label: string;
  greedy: number;
  dsatur: number;
  backtracking: number;
}

/**
 * Shape rows into grouped bar-chart points: one point per
 * (size × mode) dataset with one series per algorithm.
 */
export function toBenchmarkChartData(
  rows: readonly BenchmarkRow[],
  metric: BenchmarkMetric,
): BenchmarkChartPoint[] {
  const byKey = new Map<string, BenchmarkChartPoint>();
  for (const row of rows) {
    const key = `${row.sessionCount}:${row.mode}`;
    let point = byKey.get(key);
    if (!point) {
      point = {
        sessionCount: row.sessionCount,
        mode: row.mode,
        label: `${row.sessionCount} · ${row.mode === 'rooms' ? 'rooms' : 'slots-only'}`,
        greedy: 0,
        dsatur: 0,
        backtracking: 0,
      };
      byKey.set(key, point);
    }
    point[row.algorithm] = row[metric];
  }
  return [...byKey.values()].sort(
    (a, b) => a.sessionCount - b.sessionCount || a.label.localeCompare(b.label),
  );
}

export const BENCHMARK_CSV_COLUMNS = [
  'sessions',
  'mode',
  'algorithm',
  'runtime_ms',
  'colors_used',
  'distinct_start_slots',
  'score',
  'scheduled',
  'unscheduled',
  'nodes_explored',
  'backtracks',
  'timed_out',
  'hit_node_limit',
  'hard_violations',
] as const;

function csvEscape(value: string | number | boolean): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Serialize benchmark rows to CSV (LF line endings, header first row). */
export function benchmarkRowsToCsv(rows: readonly BenchmarkRow[]): string {
  const lines = [BENCHMARK_CSV_COLUMNS.join(',')];
  for (const row of rows) {
    lines.push(
      [
        row.sessionCount,
        row.mode,
        row.algorithm,
        Math.round(row.runtimeMs * 1000) / 1000,
        row.colorsUsed,
        row.distinctStartSlots,
        Math.round(row.score * 1000) / 1000,
        row.scheduled,
        row.unscheduled,
        row.nodesExplored,
        row.backtracks,
        row.timedOut,
        row.hitNodeLimit,
        row.hardViolations,
      ]
        .map(csvEscape)
        .join(','),
    );
  }
  return lines.join('\n');
}

/** Scheduled fraction (0..1) of a row; 0 when the dataset is empty. */
export function scheduledFraction(row: BenchmarkRow): number {
  if (row.sessionCount <= 0) return 0;
  return row.scheduled / row.sessionCount;
}
