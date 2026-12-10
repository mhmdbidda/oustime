/**
 * Zod-validated structured generation with retries and backoff (pure
 * orchestration over the `AiClient` interface, so tests inject a
 * mock client and a fake sleep).
 *
 * Retry policy: transient provider failures (timeouts, 429/5xx, network
 * errors) and invalid JSON/schema responses are retried with
 * exponential backoff; non-retryable errors fail immediately. When all
 * attempts are exhausted the thrown `AiError` code distinguishes a
 * timeout/unavailable provider from an invalid response, which the UI
 * maps to translated messages.
 */
import type { ZodType } from 'zod';
import { AiError, type AiClient } from './types';

export interface GenerateJsonOptions<T> {
  client: AiClient;
  model: string;
  prompt: string;
  systemInstruction?: string;
  schema: ZodType<T>;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Total attempts including the first. Default 3. */
  maxAttempts?: number;
  /** First backoff delay in ms; doubles each retry. Default 300. */
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export interface GenerateJsonResult<T> {
  data: T;
  attempts: number;
  latencyMs: number;
}

export const AI_DEFAULT_TIMEOUT_MS = 60_000;
export const AI_DEFAULT_MAX_ATTEMPTS = 3;
export const AI_DEFAULT_BASE_DELAY_MS = 300;

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** Extract a JSON object from model text (tolerates code fences / prose). */
export function extractJsonObject(text: string): unknown {
  const trimmed = text.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced?.[1] ?? trimmed;
  try {
    return JSON.parse(candidate) as unknown;
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start === -1 || end <= start) throw new Error('no_json_object');
    return JSON.parse(candidate.slice(start, end + 1)) as unknown;
  }
}

function statusOf(error: unknown): number | undefined {
  if (error !== null && typeof error === 'object') {
    const status = (error as { status?: unknown }).status;
    if (typeof status === 'number') return status;
  }
  return undefined;
}

/** Whether a provider failure is worth retrying. */
export function isRetryableAiError(error: unknown): boolean {
  if (error instanceof AiError) {
    if (error.code === 'aiTimeout' || error.code === 'aiUnavailable') return true;
    if (error.status !== undefined) {
      return error.status === 408 || error.status === 429 || error.status >= 500;
    }
    return error.retryable;
  }
  const status = statusOf(error);
  if (status !== undefined) return status === 408 || status === 429 || status >= 500;
  const name = error instanceof Error ? error.name : '';
  if (name === 'AbortError' || name === 'TimeoutError') return true;
  const message = error instanceof Error ? error.message.toLowerCase() : '';
  return (
    message.includes('timeout') ||
    message.includes('timed out') ||
    message.includes('econnreset') ||
    message.includes('socket') ||
    message.includes('network') ||
    message.includes('fetch failed')
  );
}

function toAiError(error: unknown): AiError {
  if (error instanceof AiError) return error;
  const status = statusOf(error);
  const message = error instanceof Error ? error.message : '';
  if (
    /timeout|timed out|abort/i.test(message) ||
    (error instanceof Error && error.name === 'AbortError')
  ) {
    return new AiError('aiTimeout', { retryable: true, status });
  }
  return new AiError('aiUnavailable', { retryable: isRetryableAiError(error), status });
}

export async function generateJsonWithRetry<T>(
  options: GenerateJsonOptions<T>,
): Promise<GenerateJsonResult<T>> {
  const maxAttempts = Math.max(1, Math.trunc(options.maxAttempts ?? AI_DEFAULT_MAX_ATTEMPTS));
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? AI_DEFAULT_BASE_DELAY_MS);
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? (() => Date.now());
  const startedAt = now();

  let lastInvalid: AiError | null = null;
  let lastProviderError: AiError | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (options.signal?.aborted) {
      throw new AiError('aiTimeout', { retryable: false });
    }
    try {
      const prompt =
        attempt > 1 && lastInvalid
          ? `${options.prompt}\n\nYour previous reply was not valid JSON matching the requested schema. Reply with only the JSON object, no prose.`
          : options.prompt;
      const result = await options.client.generateText({
        model: options.model,
        prompt,
        ...(options.systemInstruction ? { systemInstruction: options.systemInstruction } : {}),
        timeoutMs: options.timeoutMs ?? AI_DEFAULT_TIMEOUT_MS,
        ...(options.signal ? { signal: options.signal } : {}),
      });

      let parsed: unknown;
      try {
        parsed = extractJsonObject(result.text);
      } catch {
        lastInvalid = new AiError('aiInvalidResponse', { retryable: true });
        parsed = undefined;
      }
      if (parsed !== undefined) {
        const validated = options.schema.safeParse(parsed);
        if (validated.success) {
          return {
            data: validated.data,
            attempts: attempt,
            latencyMs: Math.max(0, now() - startedAt),
          };
        }
        lastInvalid = new AiError('aiInvalidResponse', { retryable: true });
      }
    } catch (error) {
      const aiError = toAiError(error);
      lastProviderError = aiError;
      if (!aiError.retryable && !isRetryableAiError(error)) {
        throw aiError;
      }
    }

    if (attempt < maxAttempts) {
      await sleep(baseDelayMs * 2 ** (attempt - 1));
    }
  }

  if (lastProviderError && !lastInvalid) throw lastProviderError;
  throw new AiError(lastInvalid ? 'aiInvalidResponse' : 'aiUnavailable', { retryable: true });
}
