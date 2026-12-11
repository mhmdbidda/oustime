/**
 * Short-lived process cache for mapped engine inputs (server only).
 *
 * Building a `SchedulerInput` requires reading ~15 source tables; the
 * editor page load already does that work. Sharing the mapped input
 * (before entry locks are applied) between the page query and the editor
 * server actions turns consecutive move saves into cache hits instead of
 * fifteen database round trips each. Entries themselves are always
 * fetched fresh by callers. The TTL bounds staleness when academic data
 * is edited in another tab while the editor is open.
 */
import type { SchedulerInput } from '@/lib/scheduler/types';

export const MAPPED_INPUT_TTL_MS = 30_000;

const cache = new Map<string, { expiresAt: number; input: SchedulerInput }>();

function cacheKey(organizationId: string, mode: string): string {
  return `${organizationId}:${mode}`;
}

export function getMappedInput(
  organizationId: string,
  mode: string,
): SchedulerInput | null {
  const hit = cache.get(cacheKey(organizationId, mode));
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    cache.delete(cacheKey(organizationId, mode));
    return null;
  }
  return hit.input;
}

export function setMappedInput(
  organizationId: string,
  mode: string,
  input: SchedulerInput,
): void {
  cache.set(cacheKey(organizationId, mode), {
    expiresAt: Date.now() + MAPPED_INPUT_TTL_MS,
    input,
  });
}

export function invalidateMappedInputCache(organizationId: string): void {
  for (const key of [...cache.keys()]) {
    if (key.startsWith(`${organizationId}:`)) cache.delete(key);
  }
}
