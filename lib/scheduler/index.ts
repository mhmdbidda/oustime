/**
 * Pure scheduling engine: conflict graph, Welsh-Powell greedy, DSATUR,
 * backtracking with MRV + forward checking, room assignment, and a
 * simulated-annealing soft-constraint optimization pass. No UI or
 * database imports; safe for Web Workers and the server.
 */
export * from './types';
export {
  buildConflictGraph,
  buildSlots,
  graphComponents,
  occupiedMask,
  intervalsOverlap,
  popcountMask,
} from './graph';
export { BinaryHeap } from './heap';
export { createRng } from './rng';
export { validateSchedule } from './scoring';
export { generateSyntheticInput } from './generate';
export { solveSchedule, resolveAffected } from './engine';
export { explainSessionPlacement } from './explain';
