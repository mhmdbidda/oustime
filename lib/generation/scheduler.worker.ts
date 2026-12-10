/// <reference lib="webworker" />
/**
 * Web Worker entry point: runs the pure scheduling engine off the main
 * thread so the generator UI stays responsive and cancellable (the client
 * terminates this worker to cancel).
 */
import { solveSchedule } from '@/lib/scheduler';
import {
  isWorkerSolveRequest,
  type WorkerProgressMessage,
  type WorkerResponseMessage,
} from './worker-protocol';
import { compactScheduleResult } from './worker-result';

const workerScope = self as DedicatedWorkerGlobalScope;

function post(message: WorkerResponseMessage): void {
  workerScope.postMessage(message);
}

workerScope.addEventListener('message', (event: MessageEvent<unknown>) => {
  const request = event.data;
  if (!isWorkerSolveRequest(request)) return;
  const { jobId, input, options } = request;

  const preparing: WorkerProgressMessage = {
    type: 'progress',
    jobId,
    stage: 'preparing',
    percent: 5,
  };
  post(preparing);
  const solving: WorkerProgressMessage = { type: 'progress', jobId, stage: 'solving', percent: 20 };
  post(solving);

  try {
    const result = solveSchedule(input, {
      algorithm: options.algorithm,
      seed: options.seed,
      timeoutMs: options.timeoutMs,
      optimize: options.optimize,
    });
    post({ type: 'result', jobId, result: compactScheduleResult(result) });
  } catch {
    post({ type: 'error', jobId, message: 'worker_failed' });
  }
});
