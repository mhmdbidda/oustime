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
  slotKey,
} from './graph';
export { BinaryHeap } from './heap';
export { createRng, type SeededRng } from './rng';
export { evaluateAssignments, validateSchedule, haversineKm } from './scoring';
export { optimizeAssignments, type OptimizeOptions, type OptimizeOutcome } from './optimize';
export { assignRooms, repairUnroomedSessions } from './rooms';
export { generateSyntheticInput, type SyntheticGenerationOptions } from './generate';
export { solveSchedule, resolveAffected } from './engine';
export {
  explainSessionPlacement,
  type ExplainedSession,
  type ExplainSessionOptions,
  type SessionExplanationData,
} from './explain';
