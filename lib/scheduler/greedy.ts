import {
  addUnscheduledReason,
  isAborted,
  seedPinned,
  type InternalSolveSettings,
  type SlotSolveOutcome,
} from './base';
import { feasibleStarts, type SolverContext } from './context';

/**
 * Welsh-Powell greedy baseline: order sessions by descending degree
 * (ties by input order) and give each the earliest feasible start slot.
 * `nodesExplored` counts placement attempts (one per session).
 */
export function runGreedy(ctx: SolverContext, settings: InternalSolveSettings): SlotSolveOutcome {
  const { assignment, excluded, reasons } = seedPinned(ctx);
  const order = ctx.sessions
    .map((_, index) => index)
    .filter((index) => assignment[index] === null && !excluded.has(index))
    .sort((a, b) => (ctx.degree[b] ?? 0) - (ctx.degree[a] ?? 0) || a - b);

  let nodesExplored = 0;
  let aborted = false;
  for (const index of order) {
    if (isAborted(settings)) {
      aborted = true;
      addUnscheduledReason(reasons, index, 'aborted');
      continue;
    }
    nodesExplored += 1;
    const starts = feasibleStarts(ctx, index, assignment);
    const first = starts[0];
    if (first === undefined) {
      addUnscheduledReason(reasons, index, 'no_feasible_slot');
    } else {
      assignment[index] = first;
    }
  }

  return {
    assignment,
    nodesExplored,
    backtracks: 0,
    timedOut: false,
    hitNodeLimit: false,
    aborted,
    unscheduledReasons: reasons,
  };
}
