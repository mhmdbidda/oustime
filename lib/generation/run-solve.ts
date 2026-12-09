/**
 * Solver routing decisions shared by the generator UI, the Web Worker
 * fallback logic, and unit tests.
 */
import type { AlgorithmId, SchedulerMode } from '@/lib/scheduler/types';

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

export interface GeneratorOptions {
  mode: SchedulerMode;
  algorithm: AlgorithmId;
  seed: number;
  timeoutMs: number;
  optimize: boolean;
  name?: string;
  locale?: string;
}
