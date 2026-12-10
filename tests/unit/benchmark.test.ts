import { describe, expect, it } from 'vitest';
import {
  BENCHMARK_ALGORITHMS,
  BENCHMARK_SESSION_COUNTS,
  benchmarkRowsToCsv,
  buildBenchmarkInput,
  denseSlotsOnlyGroupCount,
  runBenchmarkSuite,
  scheduledFraction,
  toBenchmarkChartData,
  type BenchmarkProgress,
  type BenchmarkRow,
} from '@/lib/benchmark/benchmark';
import {
  isBenchmarkWorkerRequest,
  isBenchmarkWorkerResponseMessage,
} from '@/lib/benchmark/worker-protocol';
import { buildConflictGraph, generateSyntheticInput, solveSchedule } from '@/lib/scheduler';

function handcraftedRows(): BenchmarkRow[] {
  const rows: BenchmarkRow[] = [];
  for (const mode of ['rooms', 'slotsOnly'] as const) {
    for (const algorithm of BENCHMARK_ALGORITHMS) {
      rows.push({
        sessionCount: 50,
        mode,
        algorithm,
        runtimeMs: algorithm === 'greedy' ? 12.5 : algorithm === 'dsatur' ? 20 : 30,
        colorsUsed: algorithm === 'greedy' ? 20 : 19,
        distinctStartSlots: 18,
        score: algorithm === 'greedy' ? 100 : 90,
        scheduled: 50,
        unscheduled: 0,
        nodesExplored: 50,
        backtracks: algorithm === 'backtracking' ? 7 : 0,
        timedOut: false,
        hitNodeLimit: false,
        hardViolations: 0,
      });
    }
  }
  return rows;
}

describe('benchmark inputs', () => {
  it('covers the 50/200/1000 datasets and all three algorithms', () => {
    expect(BENCHMARK_SESSION_COUNTS).toEqual([50, 200, 1000]);
    expect(BENCHMARK_ALGORITHMS).toEqual(['greedy', 'dsatur', 'backtracking']);
    for (const count of BENCHMARK_SESSION_COUNTS) {
      expect(buildBenchmarkInput(count, 'rooms', 42).sessions).toHaveLength(count);
      expect(buildBenchmarkInput(count, 'slotsOnly', 42).sessions).toHaveLength(count);
    }
  });

  it('normal mode has enough lab rooms with usable capacities', () => {
    for (const count of BENCHMARK_SESSION_COUNTS) {
      const input = buildBenchmarkInput(count, 'rooms', 42);
      const rooms = input.rooms ?? [];
      const labRooms = rooms.filter((room) => room.type === 'lab');
      expect(rooms.length).toBeGreaterThanOrEqual(12);
      expect(labRooms.length).toBeGreaterThanOrEqual(Math.floor(rooms.length * 0.35));
      // Every lab session must fit in at least one lab room by capacity.
      const maxLabCapacity = Math.max(...labRooms.map((room) => room.capacity));
      for (const labSession of input.sessions.filter((s) => s.kind === 'lab')) {
        expect(labSession.expectedStudents ?? 0).toBeLessThanOrEqual(maxLabCapacity);
      }
    }
  });

  it('normal mode schedules (nearly) every session', () => {
    for (const count of [50, 200]) {
      const input = buildBenchmarkInput(count, 'rooms', 42);
      const result = solveSchedule(input, { algorithm: 'greedy', seed: 42, optimize: false });
      expect(result.placements.length).toBe(count);
      expect(result.unscheduled).toHaveLength(0);
    }
    const input1000 = buildBenchmarkInput(1000, 'rooms', 42);
    const result1000 = solveSchedule(input1000, {
      algorithm: 'greedy',
      seed: 42,
      optimize: false,
    });
    expect(result1000.placements.length).toBeGreaterThanOrEqual(990);
  }, 60_000);

  it('slots-only mode is room-free and denser than normal mode', () => {
    for (const count of [50, 200, 1000]) {
      const slotsOnly = buildBenchmarkInput(count, 'slotsOnly', 42);
      expect(slotsOnly.rooms).toEqual([]);
      expect(slotsOnly.buildings).toEqual([]);
      expect(slotsOnly.roomUnavailability).toEqual([]);
      expect(slotsOnly.periodsPerDay).toBe(6);
      expect(slotsOnly.groups?.length).toBe(denseSlotsOnlyGroupCount(count));
      expect(slotsOnly.doctors?.length).toBe(denseSlotsOnlyGroupCount(count));
    }
    const normal200 = buildBenchmarkInput(200, 'rooms', 42);
    const dense200 = buildBenchmarkInput(200, 'slotsOnly', 42);
    expect(dense200.groups?.length).toBeLessThan(normal200.groups?.length ?? 0);
    const normalEdges = buildConflictGraph(normal200).edges.length;
    const denseEdges = buildConflictGraph(dense200).edges.length;
    expect(denseEdges).toBeGreaterThan(normalEdges);
  });

  it('generator includeRooms:false strips rooms but keeps the same sessions', () => {
    const withRooms = generateSyntheticInput(30, { seed: 9 });
    const withoutRooms = generateSyntheticInput(30, { seed: 9, includeRooms: false });
    expect(withRooms.rooms?.length).toBeGreaterThan(0);
    expect(withoutRooms.rooms).toEqual([]);
    expect(withoutRooms.sessions.map((s) => s.id)).toEqual(withRooms.sessions.map((s) => s.id));
  });
});

describe('runBenchmarkSuite', () => {
  it('runs every combination and reports progress per run', () => {
    const progressEvents: { progress: BenchmarkProgress; hasRow: boolean }[] = [];
    const rows = runBenchmarkSuite({
      sessionCounts: [50],
      modes: ['rooms', 'slotsOnly'],
      seed: 42,
      onProgress: (progress, row) => {
        progressEvents.push({ progress, hasRow: row !== null });
      },
    });
    expect(rows).toHaveLength(6);
    expect(progressEvents).toHaveLength(12);
    expect(progressEvents[0]?.hasRow).toBe(false);
    expect(progressEvents[1]?.hasRow).toBe(true);
    expect(progressEvents.at(-1)?.progress).toMatchObject({ completed: 6, total: 6 });
    for (const row of rows) {
      expect(Number.isFinite(row.runtimeMs)).toBe(true);
      expect(Number.isFinite(row.score)).toBe(true);
      expect(row.hardViolations).toBe(0);
      expect(row.scheduled + row.unscheduled).toBe(row.sessionCount);
    }
    expect(rows.find((r) => r.algorithm === 'greedy')?.backtracks).toBe(0);
  }, 60_000);

  it('dense slots-only separates the algorithms at 200 sessions', () => {
    const rows = runBenchmarkSuite({
      sessionCounts: [200],
      modes: ['slotsOnly'],
      seed: 42,
    });
    const byAlgorithm = new Map(rows.map((row) => [row.algorithm, row]));
    const greedy = byAlgorithm.get('greedy') as BenchmarkRow;
    const dsatur = byAlgorithm.get('dsatur') as BenchmarkRow;
    const backtracking = byAlgorithm.get('backtracking') as BenchmarkRow;
    // DSATUR schedules more than Welsh-Powell on the dense graph.
    expect(dsatur.scheduled).toBeGreaterThan(greedy.scheduled);
    expect(greedy.scheduled).toBeLessThan(200);
    // Backtracking exhausts its node budget on the dense instance and
    // reports it, with a large backtrack count greedy never produces.
    expect(backtracking.hitNodeLimit).toBe(true);
    expect(backtracking.backtracks).toBeGreaterThan(1000);
    expect(greedy.backtracks).toBe(0);
    expect(dsatur.backtracks).toBe(0);
  }, 120_000);
});

describe('chart data and CSV', () => {
  it('groups chart points by dataset with one series per algorithm', () => {
    const data = toBenchmarkChartData(handcraftedRows(), 'runtimeMs');
    expect(data).toHaveLength(2);
    expect(data[0]).toMatchObject({
      sessionCount: 50,
      mode: 'rooms',
      greedy: 12.5,
      dsatur: 20,
      backtracking: 30,
    });
    expect(data[1]).toMatchObject({ sessionCount: 50, mode: 'slotsOnly' });
    const colors = toBenchmarkChartData(handcraftedRows(), 'colorsUsed');
    expect(colors[0]).toMatchObject({ greedy: 20, dsatur: 19, backtracking: 19 });
    const backtracks = toBenchmarkChartData(handcraftedRows(), 'backtracks');
    expect(backtracks[0]?.backtracking).toBe(7);
    expect(toBenchmarkChartData([], 'score')).toEqual([]);
  });

  it('exports rows as CSV with a stable header', () => {
    const csv = benchmarkRowsToCsv(handcraftedRows());
    const lines = csv.split('\n');
    expect(lines[0]).toBe(
      'sessions,mode,algorithm,runtime_ms,colors_used,distinct_start_slots,score,scheduled,unscheduled,nodes_explored,backtracks,timed_out,hit_node_limit,hard_violations',
    );
    expect(lines).toHaveLength(7);
    expect(lines[1]).toContain('50,rooms,greedy,12.5');
    expect(lines[1]).toContain('false,false,0');
    expect(benchmarkRowsToCsv([])).toBe(
      'sessions,mode,algorithm,runtime_ms,colors_used,distinct_start_slots,score,scheduled,unscheduled,nodes_explored,backtracks,timed_out,hit_node_limit,hard_violations',
    );
  });

  it('computes scheduled fractions', () => {
    const [row] = handcraftedRows();
    expect(scheduledFraction(row as BenchmarkRow)).toBe(1);
    expect(scheduledFraction({ ...(row as BenchmarkRow), scheduled: 25 })).toBe(0.5);
    expect(scheduledFraction({ ...(row as BenchmarkRow), sessionCount: 0 })).toBe(0);
  });
});

describe('benchmark worker protocol', () => {
  it('validates requests and responses', () => {
    expect(
      isBenchmarkWorkerRequest({
        type: 'benchmark',
        jobId: 'job-1',
        options: { seed: 42, timeoutMsPerRun: 1000, maxNodesPerRun: 10 },
      }),
    ).toBe(true);
    expect(isBenchmarkWorkerRequest({ type: 'solve', jobId: 'x' })).toBe(false);
    expect(isBenchmarkWorkerRequest(null)).toBe(false);
    expect(
      isBenchmarkWorkerResponseMessage({
        type: 'progress',
        jobId: 'job-1',
        completed: 1,
        total: 18,
        current: null,
        row: null,
      }),
    ).toBe(true);
    expect(isBenchmarkWorkerResponseMessage({ type: 'nope', jobId: 'x' })).toBe(false);
    expect(isBenchmarkWorkerResponseMessage('progress')).toBe(false);
  });
});
