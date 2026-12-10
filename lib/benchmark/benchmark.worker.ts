/// <reference lib="webworker" />
/**
 * Web Worker entry point for the benchmark page: runs the full
 * benchmark suite off the main thread so progress messages can stream
 * in and the UI stays responsive. Cancel = terminate from the client.
 */
import { runBenchmarkSuite } from './benchmark';
import {
  isBenchmarkWorkerRequest,
  type BenchmarkProgressMessage,
  type BenchmarkWorkerResponseMessage,
} from './worker-protocol';

const workerScope = self as DedicatedWorkerGlobalScope;

function post(message: BenchmarkWorkerResponseMessage): void {
  workerScope.postMessage(message);
}

workerScope.addEventListener('message', (event: MessageEvent<unknown>) => {
  const request = event.data;
  if (!isBenchmarkWorkerRequest(request)) return;
  const { jobId, options } = request;

  try {
    const rows = runBenchmarkSuite({
      seed: options.seed,
      timeoutMsPerRun: options.timeoutMsPerRun,
      maxNodesPerRun: options.maxNodesPerRun,
      onProgress: (progress, row) => {
        const message: BenchmarkProgressMessage = {
          type: 'progress',
          jobId,
          completed: progress.completed,
          total: progress.total,
          current: progress.current,
          row,
        };
        post(message);
      },
    });
    post({ type: 'result', jobId, rows });
  } catch {
    post({ type: 'error', jobId, message: 'benchmark_failed' });
  }
});
