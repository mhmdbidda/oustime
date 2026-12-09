import {
  addUnscheduledReason,
  resolveSettings,
  type InternalSolveSettings,
  type SlotSolveOutcome,
} from './base';
import { runBacktracking } from './backtracking';
import { buildContext, resolveSoftWeights, type SolverContext } from './context';
import { runDsatur } from './dsatur';
import { ExplanationBuilder } from './explain';
import { runGreedy } from './greedy';
import { optimizeAssignments } from './optimize';
import { assignRooms, repairUnroomedSessions } from './rooms';
import { evaluateAssignments } from './scoring';
import type {
  AlgorithmId,
  OptimizationStats,
  ResolvedAlgorithm,
  ScheduleResult,
  SchedulerInput,
  SlotDescriptor,
  SoftWeights,
  SolveOptions,
  UnscheduledReasonCode,
  UnscheduledSession,
} from './types';

interface SlotSolverResult {
  assignment: (number | null)[];
  resolvedAlgorithm: ResolvedAlgorithm;
  nodesExplored: number;
  backtracks: number;
  timedOut: boolean;
  hitNodeLimit: boolean;
  aborted: boolean;
  reasons: Map<number, UnscheduledReasonCode[]>;
  optimizations?: OptimizationStats;
}

function countScheduled(assignment: readonly (number | null)[]): number {
  return assignment.reduce<number>((sum, value) => sum + (value === null ? 0 : 1), 0);
}

function distinctOccupiedSlots(ctx: SolverContext, assignment: readonly (number | null)[]): number {
  const occupied = new Set<number>();
  assignment.forEach((start, index) => {
    if (start === null || start === undefined) return;
    const duration = ctx.sessions[index]?.durationPeriods ?? 1;
    for (let offset = 0; offset < duration; offset += 1) occupied.add(start + offset);
  });
  return occupied.size;
}

function outcomeTuple(
  ctx: SolverContext,
  assignment: readonly (number | null)[],
  softWeights: SoftWeights,
): { scheduled: number; colors: number; score: number } {
  return {
    scheduled: countScheduled(assignment),
    colors: distinctOccupiedSlots(ctx, assignment),
    score: evaluateAssignments(ctx, assignment, null, softWeights).score,
  };
}

function compareTuples(
  a: { scheduled: number; colors: number; score: number },
  b: { scheduled: number; colors: number; score: number },
): number {
  if (a.scheduled !== b.scheduled) return b.scheduled - a.scheduled;
  if (a.colors !== b.colors) return a.colors - b.colors;
  return a.score - b.score;
}

function runOne(
  ctx: SolverContext,
  algorithm: ResolvedAlgorithm,
  settings: InternalSolveSettings,
): SlotSolveOutcome {
  switch (algorithm) {
    case 'greedy':
      return runGreedy(ctx, settings);
    case 'dsatur':
      return runDsatur(ctx, settings);
    case 'backtracking':
      return runBacktracking(ctx, settings);
  }
}

function runSlotSolver(
  ctx: SolverContext,
  options: SolveOptions,
  settings: InternalSolveSettings,
  softWeights: SoftWeights,
): SlotSolverResult {
  const requested: AlgorithmId = options.algorithm ?? 'auto';
  let chosen: SlotSolveOutcome;
  let resolved: ResolvedAlgorithm;
  let nodesExplored = 0;
  let backtracks = 0;

  if (requested !== 'auto') {
    resolved = requested;
    chosen = runOne(ctx, requested, settings);
    nodesExplored = chosen.nodesExplored;
    backtracks = chosen.backtracks;
  } else {
    const greedy = runOne(ctx, 'greedy', settings);
    const dsatur = runOne(ctx, 'dsatur', settings);
    nodesExplored += greedy.nodesExplored + dsatur.nodesExplored;
    const greedyTuple = outcomeTuple(ctx, greedy.assignment, softWeights);
    const dsaturTuple = outcomeTuple(ctx, dsatur.assignment, softWeights);
    // Tie-break prefers DSATUR (equal tuple means equal quality).
    if (compareTuples(dsaturTuple, greedyTuple) <= 0) {
      chosen = dsatur;
      resolved = 'dsatur';
    } else {
      chosen = greedy;
      resolved = 'greedy';
    }

    const unscheduledCount = ctx.sessions.length - countScheduled(chosen.assignment);
    if (unscheduledCount > 0 && ctx.sessions.length <= 300 && !chosen.aborted) {
      const backtracking = runBacktracking(ctx, settings);
      nodesExplored += backtracking.nodesExplored;
      backtracks += backtracking.backtracks;
      const backtrackingTuple = outcomeTuple(ctx, backtracking.assignment, softWeights);
      const chosenTuple = outcomeTuple(ctx, chosen.assignment, softWeights);
      if (compareTuples(backtrackingTuple, chosenTuple) < 0) {
        chosen = backtracking;
        resolved = 'backtracking';
      }
    }
  }

  let assignment = chosen.assignment;
  let optimizations: OptimizationStats | undefined;
  if (options.optimize) {
    const optimized = optimizeAssignments(ctx, assignment, softWeights, {
      seed: settings.seed,
      iterations: options.optimizationIterations,
      timeoutMs: settings.timeoutMs,
      signal: settings.signal,
    });
    assignment = optimized.assignment;
    optimizations = optimized.stats;
  }

  return {
    assignment,
    resolvedAlgorithm: resolved,
    nodesExplored,
    backtracks,
    timedOut: chosen.timedOut,
    hitNodeLimit: chosen.hitNodeLimit,
    aborted: chosen.aborted,
    reasons: chosen.unscheduledReasons,
    ...(optimizations ? { optimizations } : {}),
  };
}

interface FinalizeStats {
  requestedAlgorithm: AlgorithmId;
  resolvedAlgorithm: ResolvedAlgorithm;
  seed: number;
  nodesExplored: number;
  backtracks: number;
  timedOut: boolean;
  hitNodeLimit: boolean;
  aborted: boolean;
  optimizations?: OptimizationStats;
  incremental?: ScheduleResult['stats']['incremental'];
}

function buildResultFromAssignments(
  ctx: SolverContext,
  rawAssignment: readonly (number | null)[],
  roomBySession: ReadonlyMap<number, string | null> | null,
  unscheduledReasons: Map<number, UnscheduledReasonCode[]>,
  softWeights: SoftWeights,
  stats: FinalizeStats,
): ScheduleResult {
  const assignment: (number | null)[] = [...rawAssignment];
  const attempted = new Map<number, SlotDescriptor>();
  const reasons = new Map<number, UnscheduledReasonCode[]>();
  for (const [index, list] of unscheduledReasons) reasons.set(index, [...list]);

  if (ctx.roomsProvided && roomBySession) {
    assignment.forEach((start, index) => {
      if (start === null || start === undefined) return;
      if (roomBySession.get(index) === null || roomBySession.get(index) === undefined) {
        const slot = ctx.slots[start];
        if (slot) attempted.set(index, slot);
        assignment[index] = null;
        addUnscheduledReason(reasons, index, 'no_suitable_room');
      }
    });
  }

  const evaluation = evaluateAssignments(
    ctx,
    assignment,
    ctx.roomsProvided ? roomBySession : null,
    softWeights,
  );

  const builder = new ExplanationBuilder(
    ctx,
    assignment,
    ctx.roomsProvided ? roomBySession : null,
    softWeights,
  );

  const placements: ScheduleResult['placements'] = [];
  const unscheduled: UnscheduledSession[] = [];
  const occupied = new Set<number>();
  const starts = new Set<number>();

  ctx.sessions.forEach((session, index) => {
    const start = assignment[index];
    if (start !== null && start !== undefined) {
      const duration = session.durationPeriods;
      const occupiedSlots: SlotDescriptor[] = [];
      for (let offset = 0; offset < duration; offset += 1) {
        const slot = ctx.slots[start + offset];
        if (slot) {
          occupiedSlots.push(slot);
          occupied.add(slot.slotIndex);
        }
      }
      starts.add(start);
      placements.push({
        sessionId: session.id,
        slot: ctx.slots[start] as SlotDescriptor,
        occupiedSlots,
        roomId: ctx.roomsProvided ? (roomBySession?.get(index) ?? null) : null,
        explanation: builder.buildPlacement(index, start),
      });
    } else {
      const sessionReasons = reasons.get(index) ?? [];
      if (sessionReasons.length === 0) sessionReasons.push('no_feasible_slot');
      const explanation = builder.build(index, null, attempted.get(index)?.slotIndex ?? null);
      unscheduled.push({
        sessionId: session.id,
        reasons: sessionReasons,
        attemptedSlot: attempted.get(index) ?? null,
        explanation: {
          blockedSlots: explanation.blockedSlots,
          conflictingNeighbors: explanation.conflictingNeighbors,
          constraintHits: explanation.constraintHits,
          alternatives: explanation.alternatives,
          ...(explanation.room ? { room: explanation.room } : {}),
        },
      });
    }
  });

  return {
    mode: ctx.input.mode,
    seed: stats.seed,
    slots: ctx.slots,
    placements,
    unscheduled,
    violations: evaluation.violations,
    score: evaluation.score,
    stats: {
      algorithm: stats.resolvedAlgorithm,
      requestedAlgorithm: stats.requestedAlgorithm,
      seed: stats.seed,
      runtimeMs: 0,
      nodesExplored: stats.nodesExplored,
      backtracks: stats.backtracks,
      colorsUsed: occupied.size,
      distinctStartSlots: starts.size,
      sessionsScheduled: placements.length,
      sessionsUnscheduled: unscheduled.length,
      roomsAssigned: placements.filter((placement) => placement.roomId !== null).length,
      timedOut: stats.timedOut,
      hitNodeLimit: stats.hitNodeLimit,
      aborted: stats.aborted,
      ...(stats.optimizations ? { optimizations: stats.optimizations } : {}),
      ...(stats.incremental ? { incremental: stats.incremental } : {}),
    },
  };
}

/**
 * Solve a scheduling instance end to end: graph coloring (greedy /
 * DSATUR / backtracking / auto-best), optional soft optimization,
 * room assignment with repair, scoring, and per-placement explanations.
 */
export function solveSchedule(input: SchedulerInput, options: SolveOptions = {}): ScheduleResult {
  const startedAt = performance.now();
  const ctx = buildContext(input);
  const softWeights = resolveSoftWeights(options.softWeights, input.periodsPerDay);
  const settings = resolveSettings(options);
  const requested: AlgorithmId = options.algorithm ?? 'auto';

  const solved = runSlotSolver(ctx, options, settings, softWeights);
  let roomOutcome = assignRooms(ctx, solved.assignment);
  let finalAssignment = solved.assignment;
  if (ctx.roomsProvided && roomOutcome.unroomed.length > 0) {
    const repaired = repairUnroomedSessions(ctx, solved.assignment, roomOutcome);
    finalAssignment = repaired.assignment;
    roomOutcome = repaired;
  }

  const result = buildResultFromAssignments(
    ctx,
    finalAssignment,
    ctx.roomsProvided ? roomOutcome.roomBySession : null,
    solved.reasons,
    softWeights,
    {
      requestedAlgorithm: requested,
      resolvedAlgorithm: solved.resolvedAlgorithm,
      seed: settings.seed,
      nodesExplored: solved.nodesExplored,
      backtracks: solved.backtracks,
      timedOut: solved.timedOut,
      hitNodeLimit: solved.hitNodeLimit,
      aborted: solved.aborted,
      ...(solved.optimizations ? { optimizations: solved.optimizations } : {}),
    },
  );
  result.stats.runtimeMs = Math.round((performance.now() - startedAt) * 1000) / 1000;
  return result;
}

/**
 * Incremental re-solve: only the conflict-graph components containing
 * `changedSessionIds` (plus newly added sessions, and components whose
 * previous placements no longer validate) are re-solved. Unaffected
 * components keep their previous slots and rooms exactly; their rooms
 * stay reserved while the affected components are re-matched.
 */
export function resolveAffected(
  input: SchedulerInput,
  previous: ScheduleResult,
  changedSessionIds: readonly string[],
  options: SolveOptions = {},
): ScheduleResult {
  const startedAt = performance.now();
  const ctx = buildContext(input);
  const softWeights = resolveSoftWeights(options.softWeights, input.periodsPerDay);
  const settings = resolveSettings(options);
  const requested: AlgorithmId = options.algorithm ?? previous.stats.algorithm;

  const previousBySessionId = new Map<string, ScheduleResult['placements'][number]>();
  for (const placement of previous.placements)
    previousBySessionId.set(placement.sessionId, placement);
  const previousKnown = new Set<string>([
    ...previous.placements.map((placement) => placement.sessionId),
    ...previous.unscheduled.map((entry) => entry.sessionId),
  ]);

  const changed = new Set<string>();
  for (const sessionId of changedSessionIds) {
    if (ctx.sessionIndexById.has(sessionId)) changed.add(sessionId);
  }
  ctx.sessions.forEach((session) => {
    if (!previousKnown.has(session.id)) changed.add(session.id);
  });

  // Components from the plain neighbor lists.
  const visited = new Array<boolean>(ctx.sessions.length).fill(false) as boolean[];
  const components: number[][] = [];
  ctx.sessions.forEach((_, startIndex) => {
    if (visited[startIndex]) return;
    const component: number[] = [];
    const stack = [startIndex];
    visited[startIndex] = true;
    while (stack.length > 0) {
      const current = stack.pop() as number;
      component.push(current);
      for (const neighbor of ctx.neighbors[current] ?? []) {
        if (!visited[neighbor]) {
          visited[neighbor] = true;
          stack.push(neighbor);
        }
      }
    }
    component.sort((a, b) => a - b);
    components.push(component);
  });
  const affected = new Set<number>();
  for (const component of components) {
    if (component.some((index) => changed.has(ctx.sessions[index]?.id ?? ''))) {
      for (const index of component) affected.add(index);
    }
  }

  // Expand to any component whose previous placement no longer validates.
  const previousPlacementValid = (index: number): boolean => {
    const session = ctx.sessions[index];
    if (!session) return false;
    const placement = previousBySessionId.get(session.id);
    if (!placement) return true; // was unscheduled: reuse outcome as-is
    const start = ctx.slotIndexByKey.get(`${placement.slot.day}:${placement.slot.period}`);
    if (start === undefined) return false;
    if (!(ctx.staticDomainStarts[index] ?? []).includes(start)) return false;
    if (
      ctx.pinnedStart[index] !== null &&
      ctx.pinnedStart[index] !== undefined &&
      ctx.pinnedStart[index] !== start
    ) {
      return false;
    }
    if (placement.roomId) {
      const room = ctx.roomById.get(placement.roomId);
      if (!room || room.active === false) return false;
      const required = ctx.effectiveRoomType[index];
      if (required && room.type !== required) return false;
      if (
        session.expectedStudents !== null &&
        session.expectedStudents !== undefined &&
        room.capacity < session.expectedStudents
      ) {
        return false;
      }
    }
    return true;
  };
  for (const component of components) {
    if (component.some((index) => affected.has(index))) continue;
    if (component.some((index) => !previousPlacementValid(index))) {
      for (const index of component) affected.add(index);
    }
  }

  const reusedIndexes = ctx.sessions
    .map((_, index) => index)
    .filter((index) => !affected.has(index));
  const affectedIndexes = ctx.sessions
    .map((_, index) => index)
    .filter((index) => affected.has(index));

  // Re-solve affected sessions as a sub-instance on the same slot grid.
  const subInput: SchedulerInput = {
    ...input,
    sessions: affectedIndexes.map(
      (index) => ctx.sessions[index] as SchedulerInput['sessions'][number],
    ),
    explicitConflicts: (input.explicitConflicts ?? []).filter(
      (conflict) =>
        affectedIndexes.some((index) => ctx.sessions[index]?.id === conflict.sessionAId) &&
        affectedIndexes.some((index) => ctx.sessions[index]?.id === conflict.sessionBId),
    ),
  };

  const assignment: (number | null)[] = new Array<number | null>(ctx.sessions.length).fill(null);
  const roomBySession = new Map<number, string | null>();
  const reasons = new Map<number, UnscheduledReasonCode[]>();

  // Reused placements keep slot and room exactly.
  for (const index of reusedIndexes) {
    const session = ctx.sessions[index] as SchedulerInput['sessions'][number];
    const placement = previousBySessionId.get(session.id);
    if (placement) {
      const start = ctx.slotIndexByKey.get(`${placement.slot.day}:${placement.slot.period}`);
      assignment[index] = start ?? null;
      roomBySession.set(index, placement.roomId ?? null);
    } else {
      const previousUnscheduled = previous.unscheduled.find(
        (entry) => entry.sessionId === session.id,
      );
      if (previousUnscheduled) reasons.set(index, [...previousUnscheduled.reasons]);
    }
  }

  let solved: SlotSolverResult | null = null;
  if (affectedIndexes.length > 0) {
    const subCtx = buildContext(subInput);
    solved = runSlotSolver(subCtx, { ...options, algorithm: requested }, settings, softWeights);

    const reserved = reusedIndexes
      .filter(
        (index) => roomBySession.get(index) !== null && roomBySession.get(index) !== undefined,
      )
      .flatMap((index) => {
        const start = assignment[index];
        const roomId = roomBySession.get(index) as string;
        return start === null || start === undefined
          ? []
          : [
              {
                roomId,
                startSlotIndex: start,
                durationPeriods: ctx.sessions[index]?.durationPeriods ?? 1,
              },
            ];
      });

    let subRooms = assignRooms(subCtx, solved.assignment, reserved);
    let subAssignment = solved.assignment;
    if (subRooms.unroomed.length > 0) {
      const repaired = repairUnroomedSessions(subCtx, solved.assignment, subRooms, reserved);
      subAssignment = repaired.assignment;
      subRooms = repaired;
    }
    affectedIndexes.forEach((fullIndex, subIndex) => {
      assignment[fullIndex] = subAssignment[subIndex] ?? null;
      roomBySession.set(fullIndex, subRooms.roomBySession.get(subIndex) ?? null);
    });
    for (const [subIndex, list] of solved.reasons) {
      const fullIndex = affectedIndexes[subIndex];
      if (fullIndex !== undefined) reasons.set(fullIndex, [...list]);
    }
  }

  const result = buildResultFromAssignments(
    ctx,
    assignment,
    ctx.roomsProvided ? roomBySession : null,
    reasons,
    softWeights,
    {
      requestedAlgorithm: requested,
      resolvedAlgorithm: solved?.resolvedAlgorithm ?? previous.stats.algorithm,
      seed: settings.seed,
      nodesExplored: solved?.nodesExplored ?? 0,
      backtracks: solved?.backtracks ?? 0,
      timedOut: solved?.timedOut ?? false,
      hitNodeLimit: solved?.hitNodeLimit ?? false,
      aborted: solved?.aborted ?? false,
      ...(solved?.optimizations ? { optimizations: solved.optimizations } : {}),
      incremental: {
        changedSessionIds: ctx.sessions
          .filter((session) => changed.has(session.id))
          .map((session) => session.id),
        reSolvedSessionIds: affectedIndexes.map(
          (index) => (ctx.sessions[index] as SchedulerInput['sessions'][number]).id,
        ),
        reusedSessionIds: reusedIndexes.map(
          (index) => (ctx.sessions[index] as SchedulerInput['sessions'][number]).id,
        ),
      },
    },
  );
  result.stats.runtimeMs = Math.round((performance.now() - startedAt) * 1000) / 1000;
  return result;
}
