/** Deterministic seeded PRNG (mulberry32). Same seed => same sequence. */
export interface SeededRng {
  next: () => number;
  int: (maxExclusive: number) => number;
  pick: <T>(items: readonly T[]) => T;
}

export function createRng(seed: number): SeededRng {
  let state = seed >>> 0 || 1;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (maxExclusive: number) => (maxExclusive <= 0 ? 0 : Math.floor(next() * maxExclusive)),
    pick: <T>(items: readonly T[]): T => {
      const value = items[Math.floor(next() * items.length)];
      // items is non-empty by contract of the callers.
      return value as T;
    },
  };
}
