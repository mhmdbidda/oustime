import { describe, expect, it } from 'vitest';
import { generateSyntheticInput, solveSchedule } from '@/lib/scheduler';
import { compactScheduleResult } from '@/lib/generation/worker-result';

describe('compactScheduleResult', () => {
  it('removes recomputable explanations while preserving persistence data', () => {
    const result = solveSchedule(generateSyntheticInput(20, { seed: 42 }), {
      seed: 42,
      optimize: false,
      timeoutMs: 1000,
    });
    const compact = compactScheduleResult(result);

    expect(compact.placements).toHaveLength(result.placements.length);
    expect(compact.unscheduled).toHaveLength(result.unscheduled.length);
    expect(compact.violations).toEqual(result.violations);
    expect(compact.stats).toEqual(result.stats);
    expect(compact.score).toBe(result.score);
    expect(
      compact.placements.every((placement) => placement.explanation.blockedSlots.length === 0),
    ).toBe(true);
    expect(
      compact.unscheduled.every(
        (entry) =>
          entry.explanation.blockedSlots.length === 0 &&
          entry.explanation.alternatives.length === 0,
      ),
    ).toBe(true);
  });
});
