import { describe, expect, it } from 'vitest';
import { createRateLimiter, retryAfterSeconds } from '@/lib/security/rate-limit';

describe('shared rate limiter', () => {
  it('enforces per-user per-bucket windows and retry timing', () => {
    let now = 0;
    const limiter = createRateLimiter({ limit: 2, windowMs: 1000, now: () => now });

    expect(limiter.consume('u1', 'preview').allowed).toBe(true);
    expect(limiter.consume('u1', 'preview').allowed).toBe(true);
    const denied = limiter.consume('u1', 'preview');
    expect(denied.allowed).toBe(false);
    expect(retryAfterSeconds(denied)).toBe(1);
    expect(limiter.consume('u1', 'commit').allowed).toBe(true);
    expect(limiter.consume('u2', 'preview').allowed).toBe(true);

    now = 1001;
    expect(limiter.consume('u1', 'preview').allowed).toBe(true);
  });

  it('rejects invalid options safely by clamping them', () => {
    const limiter = createRateLimiter({ limit: 0, windowMs: 0 });
    expect(limiter.consume('u', 'b').allowed).toBe(true);
    expect(limiter.consume('u', 'b').allowed).toBe(false);
  });
});
