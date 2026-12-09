import {
  addUnscheduledReason,
  isAborted,
  seedPinned,
  type InternalSolveSettings,
  type SlotSolveOutcome,
} from './base';
import { hardBlocksForStart, type SolverContext } from './context';
import { intervalsOverlap } from './graph';

/**
 * Backtracking search with MRV variable ordering (smallest remaining
 * feasible domain, tie-break by degree then input order), forward
 * checking (assigning a value prunes every neighbor domain, including
 * hard custom constraints), and graceful partial results: the deepest
 * assignment seen is returned when the timeout/node limit aborts the
 * search or the problem proves unsatisfiable. Values are tried in slot
 * order. `nodesExplored` counts tried values; `backtracks` counts
 * values undone after a failed subtree.
 */
export function runBacktracking(
  ctx: SolverContext,
  settings: InternalSolveSettings,
): SlotSolveOutcome {
  const { assignment: initialAssignment, excluded, reasons } = seedPinned(ctx);
  const sessionCount = ctx.sessions.length;
  const slotCount = ctx.slots.length;
  const deadline = Date.now() + Math.max(0, settings.timeoutMs);

  const hasHardChecksFor = (index: number): boolean =>
    (ctx.hardBySession[index] ?? []).length > 0 || ctx.input.examConfig !== undefined;

  // Initial domains: static starts pruned against the pinned assignment.
  const initialDomains = new Uint8Array(sessionCount * slotCount);
  const initialSizes = new Int32Array(sessionCount);
  ctx.sessions.forEach((_, index) => {
    if (initialAssignment[index] !== null || excluded.has(index)) return;
    let size = 0;
    for (const start of ctx.staticDomainStarts[index] ?? []) {
      let blocked = false;
      for (const neighbor of ctx.neighbors[index] ?? []) {
        const neighborStart = initialAssignment[neighbor];
        if (neighborStart === null || neighborStart === undefined) continue;
        if (
          intervalsOverlap(
            start,
            ctx.sessions[index]?.durationPeriods ?? 1,
            neighborStart,
            ctx.sessions[neighbor]?.durationPeriods ?? 1,
          )
        ) {
          blocked = true;
          break;
        }
      }
      if (!blocked && hasHardChecksFor(index)) {
        blocked = hardBlocksForStart(ctx, index, start, initialAssignment).length > 0;
      }
      if (!blocked) {
        initialDomains[index * slotCount + start] = 1;
        size += 1;
      }
    }
    initialSizes[index] = size;
  });

  const isVariable = (index: number): boolean =>
    initialAssignment[index] === null && !excluded.has(index);

  let nodesExplored = 0;
  let backtracks = 0;
  let timedOut = false;
  let hitNodeLimit = false;
  let aborted = false;
  let solution: (number | null)[] | null = null;

  const countAssigned = (assignment: readonly (number | null)[]): number =>
    assignment.reduce<number>((sum, value) => sum + (value === null ? 0 : 1), 0);

  let bestAssignment = [...initialAssignment];
  let bestCount = countAssigned(bestAssignment);

  const checkAborted = (): boolean => {
    if (isAborted(settings)) {
      aborted = true;
      return true;
    }
    if (Date.now() > deadline) {
      timedOut = true;
      return true;
    }
    return false;
  };

  const search = (
    assignment: (number | null)[],
    domains: Uint8Array,
    sizes: Int32Array,
  ): boolean => {
    // MRV selection.
    let chosen = -1;
    let chosenSize = Number.POSITIVE_INFINITY;
    for (let index = 0; index < sessionCount; index += 1) {
      if (!isVariable(index) || assignment[index] !== null) continue;
      const size = sizes[index] ?? 0;
      if (
        size < chosenSize ||
        (size === chosenSize &&
          chosen >= 0 &&
          ((ctx.degree[index] ?? 0) > (ctx.degree[chosen] ?? 0) ||
            ((ctx.degree[index] ?? 0) === (ctx.degree[chosen] ?? 0) && index < chosen)))
      ) {
        chosen = index;
        chosenSize = size;
      }
    }
    if (chosen === -1) {
      solution = [...assignment];
      return true;
    }
    if (chosenSize === 0) return false;

    const duration = ctx.sessions[chosen]?.durationPeriods ?? 1;
    for (let start = 0; start < slotCount; start += 1) {
      if (domains[chosen * slotCount + start] !== 1) continue;
      if (nodesExplored >= settings.maxNodes) {
        hitNodeLimit = true;
        return false;
      }
      if (nodesExplored % 128 === 0 && checkAborted()) return false;
      nodesExplored += 1;

      const nextAssignment = [...assignment];
      nextAssignment[chosen] = start;
      const nextDomains = new Uint8Array(domains);
      const nextSizes = new Int32Array(sizes);
      nextDomains[chosen * slotCount + start] = 0;
      nextSizes[chosen] = 0;

      let forwardFailed = false;
      for (const neighbor of ctx.neighbors[chosen] ?? []) {
        if (!isVariable(neighbor) || nextAssignment[neighbor] !== null) continue;
        const neighborDuration = ctx.sessions[neighbor]?.durationPeriods ?? 1;
        const neighborHard = hasHardChecksFor(neighbor);
        for (let candidate = 0; candidate < slotCount; candidate += 1) {
          if (nextDomains[neighbor * slotCount + candidate] !== 1) continue;
          let blocked = intervalsOverlap(start, duration, candidate, neighborDuration);
          if (!blocked && neighborHard) {
            blocked = hardBlocksForStart(ctx, neighbor, candidate, nextAssignment).length > 0;
          }
          if (blocked) {
            nextDomains[neighbor * slotCount + candidate] = 0;
            nextSizes[neighbor] = (nextSizes[neighbor] ?? 0) - 1;
          }
        }
        if ((nextSizes[neighbor] ?? 0) === 0) forwardFailed = true;
      }

      // Record the partial assignment even when forward checking failed:
      // it is still the deepest valid assignment seen so far.
      const assignedCount = countAssigned(nextAssignment);
      if (assignedCount > bestCount) {
        bestCount = assignedCount;
        bestAssignment = [...nextAssignment];
      }
      if (!forwardFailed) {
        if (search(nextAssignment, nextDomains, nextSizes)) return true;
        if (timedOut || hitNodeLimit || aborted) return false;
      }
      backtracks += 1;
    }
    return false;
  };

  const completed = search([...initialAssignment], initialDomains, initialSizes);
  const assignment = completed && solution ? solution : bestAssignment;

  ctx.sessions.forEach((_, index) => {
    if (assignment[index] !== null || excluded.has(index)) return;
    if (aborted) addUnscheduledReason(reasons, index, 'aborted');
    else if (timedOut) addUnscheduledReason(reasons, index, 'timed_out');
    else if (hitNodeLimit) addUnscheduledReason(reasons, index, 'node_limit');
    else addUnscheduledReason(reasons, index, 'no_feasible_slot');
  });

  return {
    assignment,
    nodesExplored,
    backtracks,
    timedOut,
    hitNodeLimit,
    aborted,
    unscheduledReasons: reasons,
  };
}
