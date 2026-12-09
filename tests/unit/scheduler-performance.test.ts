import { describe, expect, it } from 'vitest';
import {
  generateSyntheticInput,
  solveSchedule,
  validateSchedule,
  type AlgorithmId,
} from '@/lib/scheduler';

const SESSION_COUNT = 1000;
const BENCHMARK_ALGORITHMS: AlgorithmId[] = ['greedy', 'dsatur', 'backtracking'];

describe('scheduler performance (1000 sessions)', () => {
  it('solves a 1000-session instance with every algorithm and reports the benchmark', () => {
    const input = generateSyntheticInput(SESSION_COUNT, { seed: 42 });
    const rows: {
      algorithm: AlgorithmId;
      runtimeMs: number;
      colorsUsed: number;
      distinctStartSlots: number;
      score: number;
      scheduled: number;
      unscheduled: number;
      nodesExplored: number;
      backtracks: number;
      timedOut: boolean;
    }[] = [];

    let greedyResult: ReturnType<typeof solveSchedule> | null = null;
    for (const algorithm of BENCHMARK_ALGORITHMS) {
      const result = solveSchedule(input, {
        algorithm,
        seed: 42,
        timeoutMs: 20_000,
        maxNodes: 500_000,
        optimize: false,
      });
      if (algorithm === 'greedy') greedyResult = result;
      rows.push({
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
      });

      expect(result.stats.runtimeMs, algorithm).toBeLessThan(30_000);
      expect(result.placements.length, algorithm).toBeGreaterThanOrEqual(900);
      expect(result.stats.colorsUsed, algorithm).toBeLessThanOrEqual(
        input.days.length * input.periodsPerDay,
      );
      expect(Number.isFinite(result.score), algorithm).toBe(true);
      expect(result.score, algorithm).toBeGreaterThanOrEqual(0);
    }

    // Greedy placements must be hard-constraint clean at scale.
    const greedy = greedyResult as ReturnType<typeof solveSchedule>;
    const validation = validateSchedule(
      input,
      greedy.placements.map((placement) => ({
        sessionId: placement.sessionId,
        day: placement.slot.day,
        period: placement.slot.period,
        roomId: placement.roomId ?? undefined,
      })),
    );
    expect(validation.hardViolations).toEqual([]);

    const lines = rows.map(
      (row) =>
        `[scheduler-benchmark] ${row.algorithm}: runtimeMs=${row.runtimeMs.toFixed(1)} ` +
        `colorsUsed=${row.colorsUsed} startSlots=${row.distinctStartSlots} score=${row.score} ` +
        `scheduled=${row.scheduled}/${SESSION_COUNT} unscheduled=${row.unscheduled} ` +
        `nodes=${row.nodesExplored} backtracks=${row.backtracks} timedOut=${row.timedOut}`,
    );
    // Surface the table in test output (warn is allowed by the lint config).
    console.warn(lines.join('\n'));
    expect(rows).toHaveLength(3);
    expect(new Set(rows.map((row) => row.scheduled)).size).toBeGreaterThanOrEqual(1);
  }, 180_000);
});
