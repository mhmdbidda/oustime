import { buildConflictGraph, buildSlots, intervalsOverlap, slotKey } from './graph';
import {
  DEFAULT_SOFT_WEIGHTS,
  type BlockedReason,
  type ConflictReasonDetail,
  type RoomType,
  type SchedulerConstraint,
  type SchedulerDoctorInput,
  type SchedulerInput,
  type SchedulerRoomInput,
  type SlotDescriptor,
  type SoftWeights,
  type UnscheduledReasonCode,
} from './types';

export function resolveSoftWeights(
  partial: Partial<SoftWeights> | undefined,
  periodsPerDay: number,
): SoftWeights {
  return {
    ...DEFAULT_SOFT_WEIGHTS,
    latePeriodThreshold: Math.max(0, periodsPerDay - 2),
    ...(partial ?? {}),
  };
}

export interface SolverContext {
  input: SchedulerInput;
  periodsPerDay: number;
  slots: SlotDescriptor[];
  slotIndexByKey: Map<string, number>;
  dayIndexByDay: Map<number, number>;
  sessionIndexById: Map<string, number>;
  doctorById: Map<string, SchedulerDoctorInput>;
  roomById: Map<string, SchedulerRoomInput>;
  buildingById: Map<string, NonNullable<SchedulerInput['buildings']>[number]>;
  sessions: SchedulerInput['sessions'];
  neighbors: number[][];
  degree: number[];
  edgeReasons: Map<string, ConflictReasonDetail[]>;
  /** Union of same-doctor / same-group / shared-student sessions (no self). */
  relatedIndices: number[][];
  effectiveRoomType: (RoomType | null)[];
  activeRooms: SchedulerRoomInput[];
  roomsProvided: boolean;
  staticDomainStarts: number[][];
  /** Per session, per slotIndex: why the slot is statically blocked. */
  staticBlockedReasons: BlockedReason[][][];
  pinnedStart: (number | null)[];
  pinnedKind: ('locked' | 'fixed' | null)[];
  lockedWithoutPlacement: boolean[];
  invalidPin: boolean[];
  durationExceedsDay: boolean[];
  hardConstraints: SchedulerConstraint[];
  hardBySession: number[][];
  periodLengthMinutes: number;
}

export function edgeKey(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

export function occupiedPeriods(
  startSlotIndex: number,
  duration: number,
  periodsPerDay: number,
): number[] {
  const startPeriod = startSlotIndex % periodsPerDay;
  return Array.from({ length: Math.max(0, duration) }, (_, i) => startPeriod + i);
}

function constraintRelevantToSession(
  constraint: SchedulerConstraint,
  session: SchedulerInput['sessions'][number],
): boolean {
  switch (constraint.kind) {
    case 'doctor_unavailable':
      return session.doctorId === constraint.doctorId;
    case 'room_unavailable':
      return false;
    case 'max_hours_per_day':
      return session.doctorId === constraint.doctorId;
    case 'max_sessions_per_day':
    case 'max_consecutive_periods':
      return constraint.scope === 'doctor'
        ? session.doctorId === constraint.scopeId
        : session.groupIds.includes(constraint.scopeId);
    case 'preferred_days':
    case 'avoid_late_slots':
      if (constraint.scope === 'doctor') return session.doctorId === constraint.scopeId;
      if (constraint.scope === 'group') return session.groupIds.includes(constraint.scopeId);
      return (session.studentIds ?? []).includes(constraint.scopeId);
    case 'exam_max_per_day':
    case 'exam_min_gap_slots':
      return constraint.scope === 'group'
        ? session.groupIds.includes(constraint.scopeId)
        : (session.studentIds ?? []).includes(constraint.scopeId);
    default:
      return false;
  }
}

export function buildContext(input: SchedulerInput): SolverContext {
  if (input.periodsPerDay < 1) throw new Error('periodsPerDay must be at least 1');
  const days = [...input.days];
  if (new Set(days).size !== days.length) throw new Error('duplicate day in days');
  const slots = buildSlots(days, input.periodsPerDay);
  const slotIndexByKey = new Map<string, number>();
  const dayIndexByDay = new Map<number, number>();
  slots.forEach((slot) => slotIndexByKey.set(slotKey(slot.day, slot.period), slot.slotIndex));
  days.forEach((day, index) => dayIndexByDay.set(day, index));

  const graph = buildConflictGraph(input);
  const sessionIndexById = new Map<string, number>();
  input.sessions.forEach((session, index) => sessionIndexById.set(session.id, index));
  const neighbors: number[][] = graph.nodes.map((node) =>
    node.neighborIds.map((id) => sessionIndexById.get(id) as number).sort((a, b) => a - b),
  );
  const degree = graph.nodes.map((node) => node.degree);
  const edgeReasons = new Map<string, ConflictReasonDetail[]>();
  for (const edge of graph.edges) {
    const a = sessionIndexById.get(edge.sessionAId) as number;
    const b = sessionIndexById.get(edge.sessionBId) as number;
    edgeReasons.set(edgeKey(a, b), edge.reasons);
  }

  // Related indices (doctor/group/student unions), excluding explicit-only edges.
  const relatedSets: Set<number>[] = input.sessions.map(() => new Set<number>());
  const linkMembers = (members: number[]): void => {
    for (const member of members) {
      for (const other of members) {
        if (other !== member) (relatedSets[member] as Set<number>).add(other);
      }
    }
  };
  const collect = (keyOf: (index: number) => readonly string[]): void => {
    const byKey = new Map<string, number[]>();
    input.sessions.forEach((session, index) => {
      for (const key of keyOf(index)) {
        const list = byKey.get(key) ?? [];
        if (!list.includes(index)) list.push(index);
        byKey.set(key, list);
      }
    });
    for (const members of byKey.values()) linkMembers(members);
  };
  collect((index) => {
    const doctorId = input.sessions[index]?.doctorId;
    return doctorId ? [doctorId] : [];
  });
  collect((index) => input.sessions[index]?.groupIds ?? []);
  collect((index) => input.sessions[index]?.studentIds ?? []);
  const relatedIndices = relatedSets.map((set) => [...set].sort((a, b) => a - b));

  const doctorById = new Map<string, SchedulerDoctorInput>();
  for (const doctor of input.doctors ?? []) {
    if (doctorById.has(doctor.id)) throw new Error(`duplicate doctor id: ${doctor.id}`);
    doctorById.set(doctor.id, doctor);
  }
  const roomById = new Map<string, SchedulerRoomInput>();
  for (const room of input.rooms ?? []) {
    if (roomById.has(room.id)) throw new Error(`duplicate room id: ${room.id}`);
    roomById.set(room.id, room);
  }
  const buildingById = new Map<string, NonNullable<SchedulerInput['buildings']>[number]>();
  for (const building of input.buildings ?? []) {
    if (buildingById.has(building.id)) throw new Error(`duplicate building id: ${building.id}`);
    buildingById.set(building.id, building);
  }

  const activeRooms = (input.rooms ?? []).filter((room) => room.active !== false);
  const roomsProvided = (input.rooms ?? []).length > 0;

  const allConstraints = input.constraints ?? [];
  const hardConstraints = allConstraints.filter((c) => c.nature === 'hard');
  const hardBySession: number[][] = input.sessions.map((session) => {
    const relevant: number[] = [];
    allConstraints.forEach((constraint, constraintIndex) => {
      if (constraint.nature === 'hard' && constraintRelevantToSession(constraint, session)) {
        relevant.push(constraintIndex);
      }
    });
    return relevant;
  });

  const doctorBlocks = new Map<
    string,
    { ownerId: string; day: number; periodStart?: number; periodEnd?: number }[]
  >();
  for (const block of input.doctorUnavailability ?? []) {
    const list = doctorBlocks.get(block.ownerId) ?? [];
    list.push(block);
    doctorBlocks.set(block.ownerId, list);
  }

  const effectiveRoomType: (RoomType | null)[] = [];
  const staticDomainStarts: number[][] = [];
  const staticBlockedReasons: BlockedReason[][][] = [];
  const pinnedStart: (number | null)[] = [];
  const pinnedKind: ('locked' | 'fixed' | null)[] = [];
  const lockedWithoutPlacement: boolean[] = [];
  const invalidPin: boolean[] = [];
  const durationExceedsDay: boolean[] = [];

  input.sessions.forEach((session, index) => {
    const duration = session.durationPeriods;
    const exceeds = !(duration >= 1) || duration > input.periodsPerDay;
    durationExceedsDay.push(exceeds);

    const pin = session.lockedSlot ?? session.fixedSlot ?? null;
    const pinKind: 'locked' | 'fixed' | null = session.lockedSlot
      ? 'locked'
      : session.fixedSlot
        ? 'fixed'
        : null;
    pinnedKind.push(pinKind);
    const withoutPlacement = Boolean(session.locked) && !pin;
    lockedWithoutPlacement.push(withoutPlacement);

    let pinStart: number | null = null;
    let pinInvalid = false;
    if (pin) {
      const dayIndex = dayIndexByDay.get(pin.day);
      if (
        dayIndex === undefined ||
        pin.period < 0 ||
        pin.period + duration > input.periodsPerDay ||
        exceeds
      ) {
        pinInvalid = true;
      } else {
        pinStart = dayIndex * input.periodsPerDay + pin.period;
      }
    }
    invalidPin.push(pinInvalid);
    pinnedStart.push(pinStart);

    const requiredType: RoomType | null =
      session.requiredRoomType ?? (session.kind === 'lab' ? 'lab' : null);
    effectiveRoomType.push(requiredType);
    const roomTypeMissing =
      roomsProvided &&
      requiredType !== null &&
      !activeRooms.some((room) => room.type === requiredType);

    const relevantHard = (hardBySession[index] ?? []).map(
      (constraintIndex) => allConstraints[constraintIndex] as SchedulerConstraint,
    );
    const doctorUnavailableConstraints = relevantHard.filter(
      (c): c is Extract<SchedulerConstraint, { kind: 'doctor_unavailable' }> =>
        c.kind === 'doctor_unavailable',
    );
    const preferredHard = relevantHard.filter(
      (c): c is Extract<SchedulerConstraint, { kind: 'preferred_days' }> =>
        c.kind === 'preferred_days',
    );
    const avoidLateHard = relevantHard.filter(
      (c): c is Extract<SchedulerConstraint, { kind: 'avoid_late_slots' }> =>
        c.kind === 'avoid_late_slots',
    );

    const domain: number[] = [];
    const blockedPerSlot: BlockedReason[][] = [];
    for (const slot of slots) {
      const reasons: BlockedReason[] = [];
      const periods = occupiedPeriods(slot.slotIndex, duration, input.periodsPerDay);
      if (slot.period + duration > input.periodsPerDay || exceeds) {
        reasons.push({
          code: 'duration_overflow',
          params: { day: slot.day, period: slot.period, durationPeriods: duration },
        });
      }
      if (pinInvalid) {
        reasons.push({
          code: pinKind === 'locked' ? 'locked_slot' : 'fixed_slot',
          params: { day: pin?.day ?? slot.day, period: pin?.period ?? slot.period },
        });
      } else if (pinStart !== null && pinStart !== slot.slotIndex) {
        reasons.push({
          code: pinKind === 'locked' ? 'locked_slot' : 'fixed_slot',
          params: {
            day: (pin as NonNullable<typeof pin>).day,
            period: (pin as NonNullable<typeof pin>).period,
          },
        });
      }
      if (withoutPlacement) {
        reasons.push({ code: 'locked_slot', params: { reason: 'locked_without_placement' } });
      }
      if (roomTypeMissing && requiredType) {
        reasons.push({
          code: 'no_suitable_room_type',
          params: { requiredRoomType: requiredType },
        });
      }
      if (session.doctorId) {
        for (const block of doctorBlocks.get(session.doctorId) ?? []) {
          if (
            block.day === slot.day &&
            (block.periodStart === undefined ||
              periods.some(
                (period) =>
                  period >= (block.periodStart as number) && period <= (block.periodEnd as number),
              ))
          ) {
            reasons.push({
              code: 'doctor_unavailable',
              doctorId: session.doctorId,
              params: { day: slot.day, period: slot.period },
            });
            break;
          }
        }
        for (const constraint of doctorUnavailableConstraints) {
          if (
            constraint.day === slot.day &&
            (constraint.periodStart === undefined ||
              periods.some(
                (period) =>
                  period >= (constraint.periodStart as number) &&
                  period <= (constraint.periodEnd as number),
              ))
          ) {
            reasons.push({
              code: 'doctor_unavailable',
              constraintId: constraint.id,
              doctorId: constraint.doctorId,
              params: { day: slot.day, period: slot.period },
            });
          }
        }
      }
      for (const constraint of preferredHard) {
        if (!constraint.days.includes(slot.day)) {
          reasons.push({
            code: 'hard_constraint',
            constraintId: constraint.id,
            params: { day: slot.day, kind: constraint.kind },
          });
        }
      }
      for (const constraint of avoidLateHard) {
        if (periods.some((period) => period > constraint.periodAfter)) {
          reasons.push({
            code: 'hard_constraint',
            constraintId: constraint.id,
            params: { day: slot.day, periodAfter: constraint.periodAfter },
          });
        }
      }
      blockedPerSlot.push(reasons);
      if (reasons.length === 0) domain.push(slot.slotIndex);
    }
    staticDomainStarts.push(domain);
    staticBlockedReasons.push(blockedPerSlot);
  });

  return {
    input,
    periodsPerDay: input.periodsPerDay,
    slots,
    slotIndexByKey,
    dayIndexByDay,
    sessionIndexById,
    doctorById,
    roomById,
    buildingById,
    sessions: input.sessions,
    neighbors,
    degree,
    edgeReasons,
    relatedIndices,
    effectiveRoomType,
    activeRooms,
    roomsProvided,
    staticDomainStarts,
    staticBlockedReasons,
    pinnedStart,
    pinnedKind,
    lockedWithoutPlacement,
    invalidPin,
    durationExceedsDay,
    hardConstraints,
    hardBySession,
    periodLengthMinutes: input.periodLengthMinutes ?? 50,
  };
}

/** Reason a session can never be placed, detected before any search. */
export function initialUnscheduledReason(
  ctx: SolverContext,
  index: number,
): UnscheduledReasonCode | null {
  if (ctx.lockedWithoutPlacement[index]) return 'locked_without_placement';
  if (ctx.invalidPin[index]) return 'fixed_slot_invalid';
  if (ctx.durationExceedsDay[index]) return 'duration_exceeds_day';
  return null;
}

export function hasNeighborOverlap(
  ctx: SolverContext,
  index: number,
  startSlotIndex: number,
  assignment: readonly (number | null)[],
): boolean {
  const duration = ctx.sessions[index]?.durationPeriods ?? 1;
  for (const neighbor of ctx.neighbors[index] ?? []) {
    const neighborStart = assignment[neighbor];
    if (neighborStart === null || neighborStart === undefined) continue;
    const neighborDuration = ctx.sessions[neighbor]?.durationPeriods ?? 1;
    if (intervalsOverlap(startSlotIndex, duration, neighborStart, neighborDuration)) {
      return true;
    }
  }
  return false;
}

export interface HardBlock {
  constraintId?: string;
  code: string;
  params: Record<string, string | number>;
}

function relatedAssignedForScope(
  ctx: SolverContext,
  index: number,
  assignment: readonly (number | null)[],
  inScope: (otherIndex: number) => boolean,
): { otherIndex: number; start: number }[] {
  const result: { otherIndex: number; start: number }[] = [];
  for (const other of ctx.relatedIndices[index] ?? []) {
    const start = assignment[other];
    if (start === null || start === undefined || !inScope(other)) continue;
    result.push({ otherIndex: other, start });
  }
  return result;
}

function scopePredicate(
  ctx: SolverContext,
  scopeKind: 'doctor' | 'group' | 'student',
  scopeId: string,
): (otherIndex: number) => boolean {
  return (otherIndex) => {
    const other = ctx.sessions[otherIndex];
    if (!other) return false;
    if (scopeKind === 'doctor') return other.doctorId === scopeId;
    if (scopeKind === 'group') return other.groupIds.includes(scopeId);
    return (other.studentIds ?? []).includes(scopeId);
  };
}

/**
 * Hard custom constraints (plus the hard exam config) that a candidate
 * start would violate given the other assignments. The candidate session
 * itself is ignored in `assignment`.
 */
export function hardBlocksForStart(
  ctx: SolverContext,
  index: number,
  startSlotIndex: number,
  assignment: readonly (number | null)[],
): HardBlock[] {
  const session = ctx.sessions[index];
  if (!session) return [];
  const slot = ctx.slots[startSlotIndex];
  if (!slot) return [];
  const allConstraints = ctx.input.constraints ?? [];
  const hardIndexes = ctx.hardBySession[index] ?? [];
  const examConfig = ctx.input.examConfig;
  const examHardApplies =
    examConfig !== undefined && (session.kind === 'exam' || ctx.input.mode === 'exam');
  if (hardIndexes.length === 0 && !examHardApplies) return [];

  const blocks: HardBlock[] = [];
  const duration = session.durationPeriods;
  const candidatePeriods = occupiedPeriods(startSlotIndex, duration, ctx.periodsPerDay);
  const candidateHours = (duration * ctx.periodLengthMinutes) / 60;
  const sameDay = (start: number): boolean => ctx.slots[start]?.day === slot.day;

  for (const constraintIndex of hardIndexes) {
    const constraint = allConstraints[constraintIndex];
    if (!constraint) continue;
    switch (constraint.kind) {
      case 'doctor_unavailable':
      case 'room_unavailable':
        break; // static domains / room phase
      case 'preferred_days':
        if (!constraint.days.includes(slot.day)) {
          blocks.push({
            constraintId: constraint.id,
            code: 'preferred_days',
            params: { day: slot.day, scopeId: constraint.scopeId },
          });
        }
        break;
      case 'avoid_late_slots':
        if (candidatePeriods.some((period) => period > constraint.periodAfter)) {
          blocks.push({
            constraintId: constraint.id,
            code: 'avoid_late_slots',
            params: { day: slot.day, periodAfter: constraint.periodAfter },
          });
        }
        break;
      case 'max_sessions_per_day': {
        const related = relatedAssignedForScope(
          ctx,
          index,
          assignment,
          scopePredicate(ctx, constraint.scope, constraint.scopeId),
        ).filter((entry) => sameDay(entry.start));
        if (related.length + 1 > constraint.maxSessions) {
          blocks.push({
            constraintId: constraint.id,
            code: 'max_sessions_per_day',
            params: {
              day: slot.day,
              scopeId: constraint.scopeId,
              maxSessions: constraint.maxSessions,
            },
          });
        }
        break;
      }
      case 'max_hours_per_day': {
        const related = relatedAssignedForScope(
          ctx,
          index,
          assignment,
          scopePredicate(ctx, 'doctor', constraint.doctorId),
        ).filter((entry) => sameDay(entry.start));
        const hours = related.reduce(
          (sum, entry) =>
            sum +
            ((ctx.sessions[entry.otherIndex]?.durationPeriods ?? 1) * ctx.periodLengthMinutes) / 60,
          candidateHours,
        );
        if (hours > constraint.maxHours + 1e-9) {
          blocks.push({
            constraintId: constraint.id,
            code: 'max_hours_per_day',
            params: { day: slot.day, doctorId: constraint.doctorId, maxHours: constraint.maxHours },
          });
        }
        break;
      }
      case 'max_consecutive_periods': {
        const related = relatedAssignedForScope(
          ctx,
          index,
          assignment,
          scopePredicate(ctx, constraint.scope, constraint.scopeId),
        ).filter((entry) => sameDay(entry.start));
        const occupied = new Set<number>(candidatePeriods);
        for (const entry of related) {
          for (const period of occupiedPeriods(
            entry.start,
            ctx.sessions[entry.otherIndex]?.durationPeriods ?? 1,
            ctx.periodsPerDay,
          )) {
            occupied.add(period);
          }
        }
        let longest = 0;
        let run = 0;
        let previous = -2;
        for (const period of [...occupied].sort((a, b) => a - b)) {
          run = period === previous + 1 ? run + 1 : 1;
          longest = Math.max(longest, run);
          previous = period;
        }
        if (longest > constraint.maxConsecutive) {
          blocks.push({
            constraintId: constraint.id,
            code: 'max_consecutive_periods',
            params: {
              day: slot.day,
              scopeId: constraint.scopeId,
              maxConsecutive: constraint.maxConsecutive,
            },
          });
        }
        break;
      }
      case 'exam_max_per_day': {
        if (session.kind !== 'exam') break;
        const related = relatedAssignedForScope(
          ctx,
          index,
          assignment,
          scopePredicate(ctx, constraint.scope, constraint.scopeId),
        ).filter(
          (entry) => ctx.sessions[entry.otherIndex]?.kind === 'exam' && sameDay(entry.start),
        );
        if (related.length + 1 > constraint.maxExams) {
          blocks.push({
            constraintId: constraint.id,
            code: 'exam_max_per_day',
            params: { day: slot.day, scopeId: constraint.scopeId, maxExams: constraint.maxExams },
          });
        }
        break;
      }
      case 'exam_min_gap_slots': {
        if (session.kind !== 'exam') break;
        const related = relatedAssignedForScope(
          ctx,
          index,
          assignment,
          scopePredicate(ctx, constraint.scope, constraint.scopeId),
        ).filter((entry) => ctx.sessions[entry.otherIndex]?.kind === 'exam');
        for (const entry of related) {
          const otherDuration = ctx.sessions[entry.otherIndex]?.durationPeriods ?? 1;
          const gap =
            startSlotIndex >= entry.start + otherDuration
              ? startSlotIndex - (entry.start + otherDuration)
              : entry.start - (startSlotIndex + duration);
          if (gap < constraint.minGapSlots) {
            blocks.push({
              constraintId: constraint.id,
              code: 'exam_min_gap_slots',
              params: {
                minGapSlots: constraint.minGapSlots,
                otherSessionId: ctx.sessions[entry.otherIndex]?.id ?? '',
              },
            });
          }
        }
        break;
      }
      default:
        break;
    }
  }

  if (
    examHardApplies &&
    (examConfig?.maxExamsPerDay !== undefined || examConfig?.minGapSlots !== undefined)
  ) {
    const groupPredicates = [
      ...session.groupIds.map((groupId) => ({ kind: 'group' as const, id: groupId })),
      ...(session.studentIds ?? []).map((studentId) => ({
        kind: 'student' as const,
        id: studentId,
      })),
    ];
    for (const scope of groupPredicates) {
      const related = relatedAssignedForScope(
        ctx,
        index,
        assignment,
        scopePredicate(ctx, scope.kind, scope.id),
      ).filter(
        (entry) => ctx.sessions[entry.otherIndex]?.kind === 'exam' || ctx.input.mode === 'exam',
      );
      if (examConfig.maxExamsPerDay !== undefined) {
        const sameDayCount = related.filter((entry) => sameDay(entry.start)).length;
        if (sameDayCount + 1 > examConfig.maxExamsPerDay) {
          blocks.push({
            code: 'exam_max_per_day',
            params: { day: slot.day, scopeId: scope.id, maxExams: examConfig.maxExamsPerDay },
          });
        }
      }
      if (examConfig.minGapSlots !== undefined) {
        for (const entry of related) {
          const otherDuration = ctx.sessions[entry.otherIndex]?.durationPeriods ?? 1;
          const gap =
            startSlotIndex >= entry.start + otherDuration
              ? startSlotIndex - (entry.start + otherDuration)
              : entry.start - (startSlotIndex + duration);
          if (gap < examConfig.minGapSlots) {
            blocks.push({
              code: 'exam_min_gap_slots',
              params: {
                minGapSlots: examConfig.minGapSlots,
                scopeId: scope.id,
                otherSessionId: ctx.sessions[entry.otherIndex]?.id ?? '',
              },
            });
          }
        }
      }
    }
  }

  return blocks;
}

/** Starts in the static domain that are feasible against `assignment`. */
export function feasibleStarts(
  ctx: SolverContext,
  index: number,
  assignment: readonly (number | null)[],
): number[] {
  const result: number[] = [];
  for (const start of ctx.staticDomainStarts[index] ?? []) {
    if (hasNeighborOverlap(ctx, index, start, assignment)) continue;
    if (hardBlocksForStart(ctx, index, start, assignment).length > 0) continue;
    result.push(start);
  }
  return result;
}

export function isFeasibleStart(
  ctx: SolverContext,
  index: number,
  startSlotIndex: number,
  assignment: readonly (number | null)[],
): boolean {
  if (!(ctx.staticDomainStarts[index] ?? []).includes(startSlotIndex)) return false;
  if (hasNeighborOverlap(ctx, index, startSlotIndex, assignment)) return false;
  return hardBlocksForStart(ctx, index, startSlotIndex, assignment).length === 0;
}
