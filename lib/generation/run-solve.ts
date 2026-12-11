/**
 * Solver routing decisions shared by the generator UI, the Web Worker
 * fallback logic, and unit tests.
 */

/**
 * Inputs with more sessions than this run on the server route instead of
 * the Web Worker: the worker payload and result explanations grow quickly,
 * and the server already holds the source rows.
 */
export const SERVER_SOLVE_SESSION_THRESHOLD = 500;

export type SolveRoute = 'worker' | 'server';

export function resolveSolveRoute(sessionCount: number, workerAvailable: boolean): SolveRoute {
  if (!workerAvailable) return 'server';
  return sessionCount > SERVER_SOLVE_SESSION_THRESHOLD ? 'server' : 'worker';
}


