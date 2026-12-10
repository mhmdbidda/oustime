import type { ScheduleResult } from '@/lib/scheduler/types';

/**
 * Remove explanation trees before crossing the worker boundary. Generation
 * persistence only needs placements, unscheduled reasons, violations, score,
 * stats, and run metadata. Explain Why is recomputed on demand.
 */
export function compactScheduleResult(result: ScheduleResult): ScheduleResult {
  return {
    ...result,
    placements: result.placements.map((placement) => ({
      ...placement,
      explanation: {
        chosenSlot: placement.slot,
        blockedSlots: [],
        conflictingNeighbors: [],
        constraintHits: [],
        alternatives: [],
      },
    })),
    unscheduled: result.unscheduled.map((entry) => ({
      ...entry,
      explanation: {
        blockedSlots: [],
        conflictingNeighbors: [],
        constraintHits: [],
        alternatives: [],
      },
    })),
  };
}
