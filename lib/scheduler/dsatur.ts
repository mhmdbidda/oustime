import {
  addUnscheduledReason,
  isAborted,
  seedPinned,
  type InternalSolveSettings,
  type SlotSolveOutcome,
} from './base';
import { feasibleStarts, type SolverContext } from './context';
import { BinaryHeap } from './heap';
import { intervalsOverlap } from './graph';

interface DsaturEntry {
  index: number;
  saturation: number;
  degree: number;
  version: number;
}

/** Distinct domain starts blocked by at least one assigned neighbor. */
function saturationOf(
  ctx: SolverContext,
  index: number,
  assignment: readonly (number | null)[],
): number {
  let saturation = 0;
  const duration = ctx.sessions[index]?.durationPeriods ?? 1;
  for (const start of ctx.staticDomainStarts[index] ?? []) {
    for (const neighbor of ctx.neighbors[index] ?? []) {
      const neighborStart = assignment[neighbor];
      if (neighborStart === null || neighborStart === undefined) continue;
      if (
        intervalsOverlap(
          start,
          duration,
          neighborStart,
          ctx.sessions[neighbor]?.durationPeriods ?? 1,
        )
      ) {
        saturation += 1;
        break;
      }
    }
  }
  return saturation;
}

/**
 * DSATUR: repeatedly color the uncolored session with the highest
 * saturation (number of domain starts already blocked by colored
 * neighbors), tie-broken by degree, using a binary heap with lazy
 * deletion of stale entries. `nodesExplored` counts placement attempts.
 */
export function runDsatur(ctx: SolverContext, settings: InternalSolveSettings): SlotSolveOutcome {
  const { assignment, excluded, reasons } = seedPinned(ctx);
  const versions = new Array<number>(ctx.sessions.length).fill(0);
  const saturations = new Array<number>(ctx.sessions.length).fill(0);
  const remaining = new Set<number>();
  ctx.sessions.forEach((_, index) => {
    if (assignment[index] === null && !excluded.has(index)) remaining.add(index);
  });

  const heap = new BinaryHeap<DsaturEntry>((a, b) => {
    if (a.saturation !== b.saturation) return b.saturation - a.saturation;
    if (a.degree !== b.degree) return b.degree - a.degree;
    return a.index - b.index;
  });

  const pushEntry = (index: number): void => {
    const saturation = saturationOf(ctx, index, assignment);
    saturations[index] = saturation;
    const version = (versions[index] ?? 0) + 1;
    versions[index] = version;
    heap.push({ index, saturation, degree: ctx.degree[index] ?? 0, version });
  };
  for (const index of remaining) pushEntry(index);

  let nodesExplored = 0;
  let aborted = false;
  while (heap.size > 0 && remaining.size > 0) {
    const entry = heap.pop();
    if (!entry) break;
    if (!remaining.has(entry.index)) continue;
    if (entry.version !== versions[entry.index]) continue;
    if (entry.saturation !== saturations[entry.index]) continue;

    if (isAborted(settings)) {
      aborted = true;
      addUnscheduledReason(reasons, entry.index, 'aborted');
      remaining.delete(entry.index);
      continue;
    }

    nodesExplored += 1;
    const starts = feasibleStarts(ctx, entry.index, assignment);
    const first = starts[0];
    remaining.delete(entry.index);
    if (first === undefined) {
      addUnscheduledReason(reasons, entry.index, 'no_feasible_slot');
      continue;
    }
    assignment[entry.index] = first;
    for (const neighbor of ctx.neighbors[entry.index] ?? []) {
      if (remaining.has(neighbor)) pushEntry(neighbor);
    }
  }

  // Anything still remaining was never reached (aborted heap drain safety).
  for (const index of remaining) {
    if (!reasons.has(index)) {
      addUnscheduledReason(reasons, index, aborted ? 'aborted' : 'no_feasible_slot');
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
