import { feasibleStarts, type SolverContext } from './context';
import { createRng } from './rng';
import { evaluateAssignments } from './scoring';
import type { OptimizationStats, SoftWeights } from './types';

export interface OptimizeOptions {
  seed?: number;
  iterations?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface OptimizeOutcome {
  assignment: (number | null)[];
  stats: OptimizationStats;
}

/**
 * Local search with simulated annealing over slot assignments.
 * Pinned (locked/fixed) and unscheduled sessions never move; every
 * candidate move is checked with the same hard-feasibility rules as
 * the coloring algorithms, so the result cannot introduce a hard
 * violation. Scoring uses the slot-only soft evaluation (building
 * walking is scored after room assignment in the full result). The
 * best assignment seen is returned, so the pass never worsens the score.
 */
export function optimizeAssignments(
  ctx: SolverContext,
  initialAssignment: readonly (number | null)[],
  softWeights: SoftWeights,
  options: OptimizeOptions = {},
): OptimizeOutcome {
  const sessionCount = ctx.sessions.length;
  const movable: number[] = [];
  ctx.sessions.forEach((_, index) => {
    if (initialAssignment[index] === null || initialAssignment[index] === undefined) return;
    if (ctx.pinnedStart[index] !== null && ctx.pinnedStart[index] !== undefined) return;
    movable.push(index);
  });

  const iterations = options.iterations ?? Math.min(5000, Math.max(300, movable.length * 5));
  const deadline = Date.now() + Math.max(0, options.timeoutMs ?? 30_000);
  const rng = createRng(options.seed ?? 1);

  let current = [...initialAssignment];
  let currentScore = evaluateAssignments(ctx, current, null, softWeights).score;
  const initialScore = currentScore;
  let best = [...current];
  let bestScore = currentScore;
  let acceptedMoves = 0;
  let performed = 0;

  for (let iteration = 0; iteration < iterations; iteration += 1) {
    if (movable.length === 0) break;
    if (iteration % 256 === 0) {
      if (options.signal?.aborted) break;
      if (Date.now() > deadline) break;
    }
    performed += 1;
    const index = movable[rng.int(movable.length)] as number;
    // Feasibility is evaluated against the assignment without this session.
    const without: (number | null)[] = [...current];
    without[index] = null;
    const optionsForIndex = feasibleStarts(ctx, index, without).filter(
      (start) => start !== current[index],
    );
    if (optionsForIndex.length === 0) continue;
    const candidateStart = optionsForIndex[rng.int(optionsForIndex.length)] as number;

    const candidate = [...current];
    candidate[index] = candidateStart;
    const candidateScore = evaluateAssignments(ctx, candidate, null, softWeights).score;
    const delta = candidateScore - currentScore;

    const fraction = iterations === 0 ? 1 : iteration / iterations;
    const temperature = 5 * Math.exp(-6 * fraction) + 0.01;
    const accept = delta <= 0 || (temperature > 0 && rng.next() < Math.exp(-delta / temperature));
    if (accept) {
      current = candidate;
      currentScore = candidateScore;
      acceptedMoves += 1;
      if (candidateScore < bestScore) {
        bestScore = candidateScore;
        best = [...candidate];
      }
    }
    void sessionCount;
  }

  return {
    assignment: best,
    stats: {
      iterations: performed,
      acceptedMoves,
      initialScore,
      finalScore: bestScore,
    },
  };
}
