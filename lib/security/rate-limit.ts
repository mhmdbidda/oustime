export interface RateLimitDecision {
  allowed: boolean;
  retryAfterMs: number;
  remaining: number;
}

export interface RateLimiter {
  consume(key: string, bucket: string): RateLimitDecision;
  reset(key?: string, bucket?: string): void;
}

export function createRateLimiter(options: {
  limit: number;
  windowMs: number;
  now?: () => number;
}): RateLimiter {
  const limit = Math.max(1, Math.trunc(options.limit));
  const windowMs = Math.max(1, Math.trunc(options.windowMs));
  const now = options.now ?? (() => Date.now());
  const buckets = new Map<string, number[]>();

  function keyFor(key: string, bucket: string): string {
    return `${bucket}:${key}`;
  }

  return {
    consume(key, bucket) {
      const at = now();
      const mapKey = keyFor(key, bucket);
      const cutoff = at - windowMs;
      const kept = (buckets.get(mapKey) ?? []).filter((timestamp) => timestamp > cutoff);
      if (kept.length >= limit) {
        const oldest = kept[0] ?? at;
        buckets.set(mapKey, kept);
        return {
          allowed: false,
          retryAfterMs: Math.max(0, oldest + windowMs - at),
          remaining: 0,
        };
      }
      kept.push(at);
      buckets.set(mapKey, kept);
      return { allowed: true, retryAfterMs: 0, remaining: limit - kept.length };
    },
    reset(key, bucket) {
      if (key === undefined) {
        buckets.clear();
        return;
      }
      if (bucket === undefined) {
        for (const mapKey of [...buckets.keys()]) {
          if (mapKey.endsWith(`:${key}`)) buckets.delete(mapKey);
        }
        return;
      }
      buckets.delete(keyFor(key, bucket));
    },
  };
}

export function retryAfterSeconds(decision: RateLimitDecision): number {
  return Math.max(1, Math.ceil(decision.retryAfterMs / 1000));
}

/** Shared per-process limiter; replace with an atomic shared store on multi-instance deployments. */
export const importRateLimiter = createRateLimiter({ limit: 30, windowMs: 60_000 });
export const importCommitRateLimiter = createRateLimiter({ limit: 10, windowMs: 60_000 });
export const applyRateLimiter = createRateLimiter({ limit: 30, windowMs: 60_000 });
export const advisorRateLimiter = createRateLimiter({ limit: 30, windowMs: 60_000 });
