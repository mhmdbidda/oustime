/**
 * Message protocol between the generator page and the scheduling Web
 * Worker (`scheduler.worker.ts`). The engine itself is synchronous, so
 * progress messages bracket the solve: `preparing`/`solving` are posted
 * before the call and `result` after it. Cancellation is implemented by
 * terminating the worker from the client.
 */
import type { ScheduleResult, SchedulerInput } from '@/lib/scheduler/types';

export interface WorkerSolveOptions {
  algorithm: 'greedy' | 'dsatur' | 'backtracking' | 'auto';
  seed: number;
  timeoutMs: number;
  optimize: boolean;
}

export interface WorkerSolveRequest {
  type: 'solve';
  jobId: string;
  input: SchedulerInput;
  options: WorkerSolveOptions;
}

export type WorkerProgressStage = 'preparing' | 'solving';

export interface WorkerProgressMessage {
  type: 'progress';
  jobId: string;
  stage: WorkerProgressStage;
  percent: number;
}

export interface WorkerResultMessage {
  type: 'result';
  jobId: string;
  result: ScheduleResult;
}

export interface WorkerErrorMessage {
  type: 'error';
  jobId: string;
  message: string;
}

export type WorkerResponseMessage = WorkerProgressMessage | WorkerResultMessage | WorkerErrorMessage;

export function isWorkerResponseMessage(value: unknown): value is WorkerResponseMessage {
  if (value === null || typeof value !== 'object') return false;
  const candidate = value as { type?: unknown; jobId?: unknown };
  return (
    (candidate.type === 'progress' || candidate.type === 'result' || candidate.type === 'error') &&
    typeof candidate.jobId === 'string'
  );
}

export function isWorkerSolveRequest(value: unknown): value is WorkerSolveRequest {
  if (value === null || typeof value !== 'object') return false;
  const candidate = value as { type?: unknown; jobId?: unknown; input?: unknown; options?: unknown };
  return candidate.type === 'solve' && typeof candidate.jobId === 'string' && candidate.input !== null && typeof candidate.input === 'object' && candidate.options !== null && typeof candidate.options === 'object';
}
