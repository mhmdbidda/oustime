import {
  buildContext,
  hardBlocksForStart,
  occupiedPeriods,
  resolveSoftWeights,
  type SolverContext,
} from './context';
import { intervalsOverlap } from './graph';
import { roomBlockedByUnavailability, roomShapeRejections } from './rooms';
import type {
  BlockedReason,
  BlockedSlotExplanation,
  ConflictNeighborExplanation,
  ConstraintHit,
  PlacementExplanation,
  PlacementInput,
  RoomExplanation,
  SchedulerConstraint,
  SchedulerInput,
  SlotAlternativeExplanation,
  SlotDescriptor,
  SoftWeights,
} from './types';

export interface SessionExplanationData {
  blockedSlots: BlockedSlotExplanation[];
  conflictingNeighbors: ConflictNeighborExplanation[];
  constraintHits: ConstraintHit[];
  alternatives: SlotAlternativeExplanation[];
  room?: RoomExplanation;
}

/**
 * Explanation for one session against a fixed set of placements (the
 * Phase 6 "Explain Why" payload). `chosenSlot` is null when the session
 * has no placement; every slot then appears in `blockedSlots`.
 */
export interface ExplainedSession extends SessionExplanationData {
  sessionId: string;
  scheduled: boolean;
  chosenSlot: SlotDescriptor | null;
}

export interface ExplainSessionOptions {
  softWeights?: Partial<SoftWeights>;
}

/**
 * Recompute the engine explanation for one session on demand.
 *
 * Explanations are not persisted with a schedule (they are large), so
 * callers pass the current placements — stored entries for a saved
 * schedule, or the editor's live entries — plus the same scheduler
 * input the placements were produced from, and this rebuilds the
 * solver context and evaluates the session against those placements.
 * Returns null when the session is not part of the input. Placements
 * referencing unknown sessions/slots are ignored.
 */
export function explainSessionPlacement(
  input: SchedulerInput,
  placements: readonly PlacementInput[],
  sessionId: string,
  options: ExplainSessionOptions = {},
): ExplainedSession | null {
  const ctx = buildContext(input);
  const index = ctx.sessionIndexById.get(sessionId);
  if (index === undefined) return null;

  const assignment: (number | null)[] = new Array<number | null>(ctx.sessions.length).fill(null);
  const roomBySession = new Map<number, string | null>();
  for (const placement of placements) {
    const placementIndex = ctx.sessionIndexById.get(placement.sessionId);
    if (placementIndex === undefined) continue;
    const start = ctx.slotIndexByKey.get(`${placement.day}:${placement.period}`);
    if (start === undefined) continue;
    assignment[placementIndex] = start;
    roomBySession.set(placementIndex, placement.roomId ?? null);
  }

  const softWeights = resolveSoftWeights(options.softWeights, input.periodsPerDay);
  const builder = new ExplanationBuilder(
    ctx,
    assignment,
    ctx.roomsProvided ? roomBySession : null,
    softWeights,
  );

  const chosenStart = assignment[index] ?? null;
  if (chosenStart !== null) {
    const data = builder.buildPlacement(index, chosenStart);
    return {
      sessionId,
      scheduled: true,
      chosenSlot: data.chosenSlot,
      blockedSlots: data.blockedSlots,
      conflictingNeighbors: data.conflictingNeighbors,
      constraintHits: data.constraintHits,
      alternatives: data.alternatives,
      ...(data.room ? { room: data.room } : {}),
    };
  }

  const data = builder.build(index, null, null);
  return {
    sessionId,
    scheduled: false,
    chosenSlot: null,
    blockedSlots: data.blockedSlots,
    conflictingNeighbors: data.conflictingNeighbors,
    constraintHits: data.constraintHits,
    alternatives: data.alternatives,
    ...(data.room ? { room: data.room } : {}),
  };
}

interface DayEntry {
  index: number;
  start: number;
}

function sessionMatchesScope(
  session: SolverContext['sessions'][number],
  scopeKind: 'doctor' | 'group' | 'student',
  scopeId: string,
): boolean {
  if (scopeKind === 'doctor') return session.doctorId === scopeId;
  if (scopeKind === 'group') return session.groupIds.includes(scopeId);
  return (session.studentIds ?? []).includes(scopeId);
}

function idlePeriods(occupied: ReadonlySet<number>): number {
  if (occupied.size === 0) return 0;
  const sorted = [...occupied].sort((a, b) => a - b);
  const first = sorted[0] as number;
  const last = sorted[sorted.length - 1] as number;
  return Math.max(0, last - first + 1 - occupied.size);
}

function maxRun(occupied: ReadonlySet<number>): number {
  let longest = 0;
  let run = 0;
  let previous = -2;
  for (const period of [...occupied].sort((a, b) => a - b)) {
    run = period === previous + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = period;
  }
  return longest;
}

/**
 * Builds per-session explanation data against a fixed final assignment.
 * Construct once per result and call {@link build} per session; the
 * entity-day indexes are precomputed from the assignment.
 */
export class ExplanationBuilder {
  private readonly doctorDay = new Map<string, DayEntry[]>();
  private readonly groupDay = new Map<string, DayEntry[]>();
  private readonly studentDay = new Map<string, DayEntry[]>();
  private readonly examsByGroup = new Map<string, DayEntry[]>();
  private readonly examsByStudent = new Map<string, DayEntry[]>();
  private readonly roomOccupancy = new Map<string, DayEntry[]>();

  constructor(
    private readonly ctx: SolverContext,
    private readonly assignment: readonly (number | null)[],
    private readonly roomBySession: ReadonlyMap<number, string | null> | null,
    private readonly softWeights: SoftWeights,
  ) {
    const add = (map: Map<string, DayEntry[]>, key: string, entry: DayEntry): void => {
      const list = map.get(key) ?? [];
      list.push(entry);
      map.set(key, list);
    };
    ctx.sessions.forEach((session, index) => {
      const start = assignment[index];
      if (start === null || start === undefined) return;
      const slot = ctx.slots[start];
      if (!slot) return;
      const entry = { index, start };
      if (session.doctorId) add(this.doctorDay, `${session.doctorId}|${slot.day}`, entry);
      for (const groupId of session.groupIds) {
        add(this.groupDay, `${groupId}|${slot.day}`, entry);
        if (session.kind === 'exam' || ctx.input.mode === 'exam') {
          add(this.examsByGroup, groupId, entry);
        }
      }
      for (const studentId of session.studentIds ?? []) {
        add(this.studentDay, `${studentId}|${slot.day}`, entry);
        if (session.kind === 'exam' || ctx.input.mode === 'exam') {
          add(this.examsByStudent, studentId, entry);
        }
      }
      const roomId = roomBySession?.get(index);
      if (roomId) add(this.roomOccupancy, roomId, entry);
    });
  }

  private others(map: Map<string, DayEntry[]>, key: string, excludeIndex: number): DayEntry[] {
    return (map.get(key) ?? []).filter((entry) => entry.index !== excludeIndex);
  }

  private scopeDayEntries(
    scopeKind: 'doctor' | 'group' | 'student',
    scopeId: string,
    day: number,
    excludeIndex: number,
    examsOnly: boolean,
  ): DayEntry[] {
    const map =
      scopeKind === 'doctor'
        ? this.doctorDay
        : scopeKind === 'group'
          ? this.groupDay
          : this.studentDay;
    return this.others(map, `${scopeId}|${day}`, excludeIndex).filter(
      (entry) =>
        !examsOnly ||
        this.ctx.sessions[entry.index]?.kind === 'exam' ||
        this.ctx.input.mode === 'exam',
    );
  }

  private occupiedSetOf(entries: readonly DayEntry[]): Set<number> {
    const occupied = new Set<number>();
    for (const entry of entries) {
      for (const period of occupiedPeriods(
        entry.start,
        this.ctx.sessions[entry.index]?.durationPeriods ?? 1,
        this.ctx.periodsPerDay,
      )) {
        occupied.add(period);
      }
    }
    return occupied;
  }

  /**
   * Marginal soft evaluation of placing `index` at `candidateStart` given
   * the other assignments. Hits carry positive penalties only;
   * `estimatedPenalty` additionally credits gap-filling (negative idle
   * marginal), so alternatives can rank below zero.
   */
  private localEvaluation(
    index: number,
    candidateStart: number,
  ): { hits: ConstraintHit[]; estimatedPenalty: number } {
    const ctx = this.ctx;
    const session = ctx.sessions[index];
    const slot = ctx.slots[candidateStart];
    const hits: ConstraintHit[] = [];
    let estimatedPenalty = 0;
    if (!session || !slot) return { hits, estimatedPenalty };
    const weights = this.softWeights;
    const duration = session.durationPeriods;
    const candidatePeriods = occupiedPeriods(candidateStart, duration, ctx.periodsPerDay);
    const candidateHours = (duration * ctx.periodLengthMinutes) / 60;

    const addHit = (hit: ConstraintHit): void => {
      hits.push(hit);
      estimatedPenalty += hit.penalty;
    };

    const latePeriods = candidatePeriods.filter(
      (period) => period > weights.latePeriodThreshold,
    ).length;
    if (latePeriods > 0 && weights.latePerPeriod !== 0) {
      addHit({
        kind: 'late_slot',
        nature: 'soft',
        weight: weights.latePerPeriod,
        penalty: latePeriods * weights.latePerPeriod,
        code: 'late_periods',
        params: { latePeriods, latePeriodThreshold: weights.latePeriodThreshold },
      });
    }

    // Doctor overload (marginal excess over the soft daily targets).
    if (session.doctorId) {
      const doctor = ctx.doctorById.get(session.doctorId);
      const others = this.scopeDayEntries('doctor', session.doctorId, slot.day, index, false);
      if (doctor?.maxHoursPerDay !== null && doctor?.maxHoursPerDay !== undefined) {
        const without = others.reduce(
          (sum, entry) =>
            sum +
            ((ctx.sessions[entry.index]?.durationPeriods ?? 1) * ctx.periodLengthMinutes) / 60,
          0,
        );
        const marginal =
          Math.max(0, without + candidateHours - doctor.maxHoursPerDay) -
          Math.max(0, without - doctor.maxHoursPerDay);
        if (marginal > 0 && weights.doctorOverloadPerHour !== 0) {
          addHit({
            kind: 'doctor_overload',
            nature: 'soft',
            weight: weights.doctorOverloadPerHour,
            penalty: marginal * weights.doctorOverloadPerHour,
            code: 'doctor_hours_exceeded',
            params: {
              doctorId: session.doctorId,
              day: slot.day,
              maxHoursPerDay: doctor.maxHoursPerDay,
            },
          });
        }
      }
      if (doctor?.maxSessionsPerDay !== null && doctor?.maxSessionsPerDay !== undefined) {
        const marginal =
          Math.max(0, others.length + 1 - doctor.maxSessionsPerDay) -
          Math.max(0, others.length - doctor.maxSessionsPerDay);
        if (marginal > 0 && weights.doctorOverloadPerSession !== 0) {
          addHit({
            kind: 'doctor_overload',
            nature: 'soft',
            weight: weights.doctorOverloadPerSession,
            penalty: marginal * weights.doctorOverloadPerSession,
            code: 'doctor_sessions_exceeded',
            params: {
              doctorId: session.doctorId,
              day: slot.day,
              maxSessionsPerDay: doctor.maxSessionsPerDay,
            },
          });
        }
      }
    }

    // Idle-gap marginals for the doctor and each group.
    const gapScopes: { kind: 'doctor' | 'group'; id: string }[] = [
      ...(session.doctorId ? [{ kind: 'doctor' as const, id: session.doctorId }] : []),
      ...session.groupIds.map((groupId) => ({ kind: 'group' as const, id: groupId })),
    ];
    for (const gapScope of gapScopes) {
      const others = this.scopeDayEntries(gapScope.kind, gapScope.id, slot.day, index, false);
      const without = this.occupiedSetOf(others);
      const withCandidate = new Set<number>([...without, ...candidatePeriods]);
      const marginalIdle = idlePeriods(withCandidate) - idlePeriods(without);
      if (marginalIdle > 0 && weights.gapPerIdlePeriod !== 0) {
        addHit({
          kind: `${gapScope.kind}_gap`,
          nature: 'soft',
          weight: weights.gapPerIdlePeriod,
          penalty: marginalIdle * weights.gapPerIdlePeriod,
          code: 'idle_gap',
          params: { entityId: gapScope.id, day: slot.day, idlePeriods: marginalIdle },
        });
      } else if (marginalIdle < 0 && weights.gapPerIdlePeriod !== 0) {
        estimatedPenalty += marginalIdle * weights.gapPerIdlePeriod;
      }
    }

    // Explicit soft constraints relevant to this session.
    for (const constraint of ctx.input.constraints ?? []) {
      if (constraint.nature !== 'soft') continue;
      this.softConstraintHit(
        constraint,
        index,
        candidateStart,
        candidatePeriods,
        candidateHours,
        addHit,
      );
    }

    // Built-in exam same-day marginal.
    if (ctx.input.mode === 'exam' && (session.kind === 'exam' || ctx.input.mode === 'exam')) {
      const scopes: { kind: 'group' | 'student'; id: string; weight: number; kindLabel: string }[] =
        [
          ...session.groupIds.map((groupId) => ({
            kind: 'group' as const,
            id: groupId,
            weight: weights.examSameDayGroup,
            kindLabel: 'group',
          })),
          ...(session.studentIds ?? []).map((studentId) => ({
            kind: 'student' as const,
            id: studentId,
            weight: weights.examSameDayStudent,
            kindLabel: 'student',
          })),
        ];
      for (const scope of scopes) {
        if (scope.weight === 0) continue;
        const others = this.scopeDayEntries(scope.kind, scope.id, slot.day, index, true);
        if (others.length >= 1) {
          addHit({
            kind: 'exam_same_day',
            nature: 'soft',
            weight: scope.weight,
            penalty: scope.weight,
            code: 'exams_same_day',
            params: { entityId: scope.id, day: slot.day, scopeKind: scope.kindLabel },
          });
        }
      }
    }

    return { hits, estimatedPenalty };
  }

  private softConstraintHit(
    constraint: SchedulerConstraint,
    index: number,
    candidateStart: number,
    candidatePeriods: readonly number[],
    candidateHours: number,
    addHit: (hit: ConstraintHit) => void,
  ): void {
    const ctx = this.ctx;
    const session = ctx.sessions[index];
    const slot = ctx.slots[candidateStart];
    if (!session || !slot) return;
    const relevant = (scopeKind: 'doctor' | 'group' | 'student', scopeId: string): boolean =>
      sessionMatchesScope(session, scopeKind, scopeId);

    switch (constraint.kind) {
      case 'preferred_days': {
        if (!relevant(constraint.scope, constraint.scopeId)) return;
        if (!constraint.days.includes(slot.day)) {
          addHit({
            constraintId: constraint.id,
            kind: constraint.kind,
            nature: 'soft',
            weight: constraint.weight,
            penalty: constraint.weight,
            code: 'preferred_day_missed',
            params: { day: slot.day, scopeId: constraint.scopeId },
          });
        }
        return;
      }
      case 'avoid_late_slots': {
        if (!relevant(constraint.scope, constraint.scopeId)) return;
        const excess = candidatePeriods.filter((period) => period > constraint.periodAfter).length;
        if (excess > 0) {
          addHit({
            constraintId: constraint.id,
            kind: constraint.kind,
            nature: 'soft',
            weight: constraint.weight,
            penalty: excess * constraint.weight,
            code: 'avoid_late_slots_violated',
            params: { day: slot.day, periodAfter: constraint.periodAfter, excessPeriods: excess },
          });
        }
        return;
      }
      case 'max_sessions_per_day': {
        if (!relevant(constraint.scope, constraint.scopeId)) return;
        const others = this.scopeDayEntries(
          constraint.scope,
          constraint.scopeId,
          slot.day,
          index,
          false,
        );
        const marginal =
          Math.max(0, others.length + 1 - constraint.maxSessions) -
          Math.max(0, others.length - constraint.maxSessions);
        if (marginal > 0) {
          addHit({
            constraintId: constraint.id,
            kind: constraint.kind,
            nature: 'soft',
            weight: constraint.weight,
            penalty: marginal * constraint.weight,
            code: 'max_sessions_per_day_exceeded',
            params: {
              day: slot.day,
              scopeId: constraint.scopeId,
              maxSessions: constraint.maxSessions,
            },
          });
        }
        return;
      }
      case 'max_hours_per_day': {
        if (!relevant('doctor', constraint.doctorId)) return;
        const others = this.scopeDayEntries('doctor', constraint.doctorId, slot.day, index, false);
        const without = others.reduce(
          (sum, entry) =>
            sum +
            ((ctx.sessions[entry.index]?.durationPeriods ?? 1) * ctx.periodLengthMinutes) / 60,
          0,
        );
        const marginal =
          Math.max(0, without + candidateHours - constraint.maxHours) -
          Math.max(0, without - constraint.maxHours);
        if (marginal > 0) {
          addHit({
            constraintId: constraint.id,
            kind: constraint.kind,
            nature: 'soft',
            weight: constraint.weight,
            penalty: marginal * constraint.weight,
            code: 'max_hours_per_day_exceeded',
            params: { day: slot.day, doctorId: constraint.doctorId, maxHours: constraint.maxHours },
          });
        }
        return;
      }
      case 'max_consecutive_periods': {
        if (!relevant(constraint.scope, constraint.scopeId)) return;
        const others = this.scopeDayEntries(
          constraint.scope,
          constraint.scopeId,
          slot.day,
          index,
          false,
        );
        const withoutSet = this.occupiedSetOf(others);
        const withSet = new Set<number>([...withoutSet, ...candidatePeriods]);
        const marginal =
          Math.max(0, maxRun(withSet) - constraint.maxConsecutive) -
          Math.max(0, maxRun(withoutSet) - constraint.maxConsecutive);
        if (marginal > 0) {
          addHit({
            constraintId: constraint.id,
            kind: constraint.kind,
            nature: 'soft',
            weight: constraint.weight,
            penalty: marginal * constraint.weight,
            code: 'max_consecutive_periods_exceeded',
            params: {
              day: slot.day,
              scopeId: constraint.scopeId,
              maxConsecutive: constraint.maxConsecutive,
            },
          });
        }
        return;
      }
      case 'exam_max_per_day': {
        if (session.kind !== 'exam' || !relevant(constraint.scope, constraint.scopeId)) return;
        const others = this.scopeDayEntries(
          constraint.scope,
          constraint.scopeId,
          slot.day,
          index,
          true,
        );
        const marginal =
          Math.max(0, others.length + 1 - constraint.maxExams) -
          Math.max(0, others.length - constraint.maxExams);
        if (marginal > 0) {
          addHit({
            constraintId: constraint.id,
            kind: constraint.kind,
            nature: 'soft',
            weight: constraint.weight,
            penalty: marginal * constraint.weight,
            code: 'exam_max_per_day_exceeded',
            params: { day: slot.day, scopeId: constraint.scopeId, maxExams: constraint.maxExams },
          });
        }
        return;
      }
      case 'exam_min_gap_slots': {
        if (session.kind !== 'exam' || !relevant(constraint.scope, constraint.scopeId)) return;
        const pool =
          constraint.scope === 'group'
            ? (this.examsByGroup.get(constraint.scopeId) ?? [])
            : (this.examsByStudent.get(constraint.scopeId) ?? []);
        let shortage = 0;
        for (const entry of pool) {
          if (entry.index === index) continue;
          const otherDuration = ctx.sessions[entry.index]?.durationPeriods ?? 1;
          const gap =
            candidateStart >= entry.start + otherDuration
              ? candidateStart - (entry.start + otherDuration)
              : entry.start - (candidateStart + session.durationPeriods);
          if (gap < constraint.minGapSlots) shortage += constraint.minGapSlots - gap;
        }
        if (shortage > 0) {
          addHit({
            constraintId: constraint.id,
            kind: constraint.kind,
            nature: 'soft',
            weight: constraint.weight,
            penalty: shortage * constraint.weight,
            code: 'exam_min_gap_slots_violated',
            params: {
              scopeId: constraint.scopeId,
              minGapSlots: constraint.minGapSlots,
              shortageSlots: shortage,
            },
          });
        }
        return;
      }
      default:
        return;
    }
  }

  private roomFreeExists(index: number, candidateStart: number): boolean {
    const ctx = this.ctx;
    const duration = ctx.sessions[index]?.durationPeriods ?? 1;
    for (const room of ctx.activeRooms) {
      if (roomShapeRejections(ctx, index, room).length > 0) continue;
      if (roomBlockedByUnavailability(ctx, room.id, candidateStart, duration)) continue;
      const occupied = (this.roomOccupancy.get(room.id) ?? []).some(
        (entry) =>
          entry.index !== index &&
          intervalsOverlap(
            candidateStart,
            duration,
            entry.start,
            ctx.sessions[entry.index]?.durationPeriods ?? 1,
          ),
      );
      if (!occupied) return true;
    }
    return false;
  }

  private roomExplanation(index: number, referenceStart: number | null): RoomExplanation {
    const ctx = this.ctx;
    const eligibleRoomIds: string[] = [];
    const rejectedRooms: RoomExplanation['rejectedRooms'] = [];
    const duration = ctx.sessions[index]?.durationPeriods ?? 1;
    for (const room of ctx.activeRooms) {
      const codes = roomShapeRejections(ctx, index, room);
      const occupiedBy: string[] = [];
      if (referenceStart !== null) {
        if (roomBlockedByUnavailability(ctx, room.id, referenceStart, duration)) {
          codes.push('room_unavailable');
        }
        for (const entry of this.roomOccupancy.get(room.id) ?? []) {
          if (entry.index === index) continue;
          if (
            intervalsOverlap(
              referenceStart,
              duration,
              entry.start,
              ctx.sessions[entry.index]?.durationPeriods ?? 1,
            )
          ) {
            occupiedBy.push(ctx.sessions[entry.index]?.id ?? String(entry.index));
          }
        }
        if (occupiedBy.length > 0) codes.push('room_occupied');
      }
      if (codes.length === 0) {
        eligibleRoomIds.push(room.id);
      } else {
        rejectedRooms.push({ roomId: room.id, codes, occupiedBySessionIds: occupiedBy.sort() });
      }
    }
    return {
      roomId: this.roomBySession?.get(index) ?? null,
      eligibleRoomIds,
      rejectedRooms,
    };
  }

  buildPlacement(index: number, chosenStart: number): PlacementExplanation {
    const data = this.build(index, chosenStart, chosenStart);
    return {
      chosenSlot: this.ctx.slots[chosenStart] as PlacementExplanation['chosenSlot'],
      blockedSlots: data.blockedSlots,
      conflictingNeighbors: data.conflictingNeighbors,
      constraintHits: data.constraintHits,
      alternatives: data.alternatives,
      ...(data.room ? { room: data.room } : {}),
    };
  }

  build(
    index: number,
    chosenStart: number | null,
    attemptedStart: number | null,
  ): SessionExplanationData {
    const ctx = this.ctx;
    const session = ctx.sessions[index];
    const duration = session?.durationPeriods ?? 1;
    const blockedSlots: BlockedSlotExplanation[] = [];
    const alternatives: SlotAlternativeExplanation[] = [];

    for (const slot of ctx.slots) {
      const candidateStart = slot.slotIndex;
      const reasons: BlockedReason[] = [
        ...((ctx.staticBlockedReasons[index]?.[candidateStart] ?? []) as BlockedReason[]),
      ];
      const blockedByNeighbors: BlockedSlotExplanation['blockedByNeighbors'] = [];
      for (const neighbor of ctx.neighbors[index] ?? []) {
        const neighborStart = this.assignment[neighbor];
        if (neighborStart === null || neighborStart === undefined || neighbor === index) continue;
        if (
          intervalsOverlap(
            candidateStart,
            duration,
            neighborStart,
            ctx.sessions[neighbor]?.durationPeriods ?? 1,
          )
        ) {
          const neighborReasons =
            ctx.edgeReasons.get(
              neighbor < index ? `${neighbor}:${index}` : `${index}:${neighbor}`,
            ) ?? [];
          blockedByNeighbors.push({
            sessionId: ctx.sessions[neighbor]?.id ?? String(neighbor),
            reasons: neighborReasons,
          });
          reasons.push({
            code: 'neighbor_conflict',
            neighborSessionId: ctx.sessions[neighbor]?.id ?? String(neighbor),
            params: { day: slot.day, period: slot.period },
          });
        }
      }
      for (const block of hardBlocksForStart(ctx, index, candidateStart, this.assignment)) {
        reasons.push({
          code: 'hard_constraint',
          constraintId: block.constraintId,
          params: block.params,
        });
      }
      const hasRoomTypeBlock = reasons.some((reason) => reason.code === 'no_suitable_room_type');
      if (ctx.roomsProvided && !hasRoomTypeBlock && !this.roomFreeExists(index, candidateStart)) {
        reasons.push({
          code: 'no_room_available',
          params: {
            day: slot.day,
            period: slot.period,
            requiredRoomType: ctx.effectiveRoomType[index] ?? 'any',
          },
        });
      }

      const { estimatedPenalty } = this.localEvaluation(index, candidateStart);
      alternatives.push({
        slot,
        feasible: reasons.length === 0,
        estimatedPenalty: Math.round(estimatedPenalty * 1000) / 1000,
        blockedByCount: reasons.length,
      });

      if (candidateStart !== chosenStart) {
        blockedSlots.push({ slot, blockedByNeighbors, reasons });
      }
    }

    const conflictingNeighbors: ConflictNeighborExplanation[] = (ctx.neighbors[index] ?? []).map(
      (neighbor) => {
        const neighborStart = this.assignment[neighbor];
        const assigned = neighborStart !== null && neighborStart !== undefined;
        return {
          sessionId: ctx.sessions[neighbor]?.id ?? String(neighbor),
          reasons:
            ctx.edgeReasons.get(
              neighbor < index ? `${neighbor}:${index}` : `${index}:${neighbor}`,
            ) ?? [],
          neighborSlot: assigned ? (ctx.slots[neighborStart as number] as never) : null,
          overlapsChosen:
            assigned &&
            chosenStart !== null &&
            intervalsOverlap(
              chosenStart,
              duration,
              neighborStart as number,
              ctx.sessions[neighbor]?.durationPeriods ?? 1,
            ),
        };
      },
    );

    let constraintHits: ConstraintHit[] = [];
    if (chosenStart !== null) {
      constraintHits = [...this.localEvaluation(index, chosenStart).hits];
      for (const block of hardBlocksForStart(ctx, index, chosenStart, this.assignment)) {
        constraintHits.push({
          constraintId: block.constraintId,
          kind: 'hard_constraint',
          nature: 'hard',
          weight: 1,
          penalty: 0,
          code: block.code,
          params: block.params,
        });
      }
    }

    const result: SessionExplanationData = {
      blockedSlots,
      conflictingNeighbors,
      constraintHits,
      alternatives,
    };
    if (ctx.roomsProvided) {
      result.room = this.roomExplanation(index, chosenStart ?? attemptedStart);
    }
    return result;
  }
}
