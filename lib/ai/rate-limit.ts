/**
 * Per-user AI rate limiting (pure, in-memory sliding window).
 *
 * Each (userId, feature) bucket keeps the timestamps of recent accepted
 * calls; `consume` prunes entries older than the window and either
 * records the call or reports when to retry. The clock is injectable so
 * tests can advance time deterministically. State is per-process: on
 * serverless deployments each instance enforces the limit independently,
 * which still bounds abuse from a single session (documented in README).
 */
import type { AiFeature, AiRateLimitDecision } from './types';

export interface AiRateLimiterOptions {
  /** Max accepted calls per window, per user and feature. Default 20. */
  limit?: number;
  /** Window length in milliseconds. Default 60_000. */
  windowMs?: number;
  now?: () => number;
}

export interface AiRateLimiter {
  consume(userId: string, feature: AiFeature): AiRateLimitDecision;
  /** Current accepted-call count inside the window (does not record). */
  peek(userId: string, feature: AiFeature): number;
  reset(userId?: string, feature?: AiFeature): void;
}

export const AI_RATE_LIMIT_DEFAULTS = {
  limit: 20,
  windowMs: 60_000,
} as const;

export function createAiRateLimiter(options: AiRateLimiterOptions = {}): AiRateLimiter {
  const limit = Math.max(1, Math.trunc(options.limit ?? AI_RATE_LIMIT_DEFAULTS.limit));
  const windowMs = Math.max(1, Math.trunc(options.windowMs ?? AI_RATE_LIMIT_DEFAULTS.windowMs));
  const now = options.now ?? (() => Date.now());
  const buckets = new Map<string, number[]>();

  function keyFor(userId: string, feature: AiFeature): string {
    return `${feature}:${userId}`;
  }

  function prune(key: string, at: number): number[] {
    const existing = buckets.get(key) ?? [];
    const cutoff = at - windowMs;
    const kept = existing.filter((ts) => ts > cutoff);
    if (kept.length === 0) buckets.delete(key);
    else buckets.set(key, kept);
    return kept;
  }

  return {
    consume(userId, feature) {
      const at = now();
      const key = keyFor(userId, feature);
      const kept = prune(key, at);
      if (kept.length >= limit) {
        const oldest = kept[0] ?? at;
        return {
          allowed: false,
          retryAfterMs: Math.max(0, oldest + windowMs - at),
          remaining: 0,
        };
      }
      kept.push(at);
      buckets.set(key, kept);
      return { allowed: true, retryAfterMs: 0, remaining: limit - kept.length };
    },
    peek(userId, feature) {
      return prune(keyFor(userId, feature), now()).length;
    },
    reset(userId, feature) {
      if (userId === undefined) {
        buckets.clear();
        return;
      }
      if (feature !== undefined) {
        buckets.delete(keyFor(userId, feature));
        return;
      }
      for (const key of [...buckets.keys()]) {
        if (key.endsWith(`:${userId}`)) buckets.delete(key);
      }
    },
  };
}

/** Process-wide limiter used by the AI services. */
export const aiRateLimiter: AiRateLimiter = createAiRateLimiter();
