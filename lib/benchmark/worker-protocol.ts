/**
 * Message protocol between the benchmark page and its Web Worker
 * (`benchmark.worker.ts`). The suite runner is synchronous inside the
 * worker; progress messages bracket each individual run so the page
 * can show a determinate bar and stream rows in as they finish.
 * Cancellation terminates the worker from the client.
 */
import type { BenchmarkMode, BenchmarkProgress, BenchmarkRow } from './benchmark';

export interface BenchmarkWorkerOptions {
  seed: number;
  timeoutMsPerRun: number;
  maxNodesPerRun: number;
}

export interface BenchmarkWorkerRequest {
  type: 'benchmark';
  jobId: string;
  options: BenchmarkWorkerOptions;
}

export interface BenchmarkProgressMessage {
  type: 'progress';
  jobId: string;
  completed: number;
  total: number;
  current: BenchmarkProgress['current'];
  /** Row of the just-finished run; null while a run is in flight. */
  row: BenchmarkRow | null;
}

export interface BenchmarkResultMessage {
  type: 'result';
  jobId: string;
  rows: BenchmarkRow[];
}

export interface BenchmarkErrorMessage {
  type: 'error';
  jobId: string;
  message: string;
}

export type BenchmarkWorkerMode = BenchmarkMode;

export type BenchmarkWorkerResponseMessage =
  BenchmarkProgressMessage | BenchmarkResultMessage | BenchmarkErrorMessage;

export function isBenchmarkWorkerResponseMessage(
  value: unknown,
): value is BenchmarkWorkerResponseMessage {
  if (value === null || typeof value !== 'object') return false;
  const candidate = value as { type?: unknown; jobId?: unknown };
  return (
    (candidate.type === 'progress' || candidate.type === 'result' || candidate.type === 'error') &&
    typeof candidate.jobId === 'string'
  );
}

export function isBenchmarkWorkerRequest(value: unknown): value is BenchmarkWorkerRequest {
  if (value === null || typeof value !== 'object') return false;
  const candidate = value as {
    type?: unknown;
    jobId?: unknown;
    options?: unknown;
  };
  return (
    candidate.type === 'benchmark' &&
    typeof candidate.jobId === 'string' &&
    candidate.options !== null &&
    typeof candidate.options === 'object'
  );
}
