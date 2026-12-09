import {
  hardBlocksForStart,
  hasNeighborOverlap,
  initialUnscheduledReason,
  type SolverContext,
} from './context';
import type { SolveOptions, UnscheduledReasonCode } from './types';

export interface SlotSolveOutcome {
  assignment: (number | null)[];
  nodesExplored: number;
  backtracks: number;
  timedOut: boolean;
  hitNodeLimit: boolean;
  aborted: boolean;
  unscheduledReasons: Map<number, UnscheduledReasonCode[]>;
}

export interface InternalSolveSettings {
  timeoutMs: number;
  maxNodes: number;
  seed: number;
  signal?: AbortSignal;
}

export function resolveSettings(options: SolveOptions): InternalSolveSettings {
  return {
    timeoutMs: options.timeoutMs ?? 30_000,
    maxNodes: options.maxNodes ?? 200_000,
    seed: options.seed ?? 1,
    signal: options.signal,
  };
}

export function isAborted(settings: InternalSolveSettings): boolean {
  return settings.signal?.aborted ?? false;
}

/**
 * Place pinned (locked/fixed) sessions first, in input order. A pin that
 * falls outside the static domain or conflicts with an earlier pin is
 * left unscheduled with a locked/no-feasible reason; sessions with a
 * pre-search reason (locked without placement, invalid fixed slot,
 * duration longer than a day) are excluded from the search entirely.
 */
export function seedPinned(ctx: SolverContext): {
  assignment: (number | null)[];
  excluded: Set<number>;
  reasons: Map<number, UnscheduledReasonCode[]>;
} {
  const assignment: (number | null)[] = new Array<number | null>(ctx.sessions.length).fill(null);
  const excluded = new Set<number>();
  const reasons = new Map<number, UnscheduledReasonCode[]>();
  const addReason = (index: number, reason: UnscheduledReasonCode): void => {
    const list = reasons.get(index) ?? [];
    if (!list.includes(reason)) list.push(reason);
    reasons.set(index, list);
  };

  ctx.sessions.forEach((session, index) => {
    void session;
    const initialReason = initialUnscheduledReason(ctx, index);
    if (initialReason) {
      excluded.add(index);
      addReason(index, initialReason);
      return;
    }
    const pinStart = ctx.pinnedStart[index];
    if (pinStart === null || pinStart === undefined) return;
    const inDomain = (ctx.staticDomainStarts[index] ?? []).includes(pinStart);
    const conflict =
      !inDomain ||
      hasNeighborOverlap(ctx, index, pinStart, assignment) ||
      hardBlocksForStart(ctx, index, pinStart, assignment).length > 0;
    if (conflict) {
      excluded.add(index);
      addReason(index, ctx.pinnedKind[index] === 'locked' ? 'locked_conflict' : 'no_feasible_slot');
      return;
    }
    assignment[index] = pinStart;
  });

  return { assignment, excluded, reasons };
}

export function addUnscheduledReason(
  reasons: Map<number, UnscheduledReasonCode[]>,
  index: number,
  reason: UnscheduledReasonCode,
): void {
  const list = reasons.get(index) ?? [];
  if (!list.includes(reason)) list.push(reason);
  reasons.set(index, list);
}
