import { feasibleStarts, occupiedPeriods, type SolverContext } from './context';
import { intervalsOverlap } from './graph';
import type { SchedulerRoomInput } from './types';

export interface ReservedRoomInterval {
  roomId: string;
  startSlotIndex: number;
  durationPeriods: number;
}

export interface RoomAssignmentOutcome {
  roomBySession: Map<number, string | null>;
  /** Sessions that received a slot but no room (only when rooms were provided). */
  unroomed: number[];
}

interface OccupancyEntry {
  index: number;
  start: number;
  duration: number;
}

export function roomBlockedByUnavailability(
  ctx: SolverContext,
  roomId: string,
  startSlotIndex: number,
  duration: number,
): boolean {
  const slot = ctx.slots[startSlotIndex];
  if (!slot) return true;
  const periods = occupiedPeriods(startSlotIndex, duration, ctx.periodsPerDay);
  const overlaps = (periodStart?: number, periodEnd?: number): boolean =>
    periodStart === undefined ||
    periods.some((period) => period >= periodStart && period <= (periodEnd as number));
  for (const block of ctx.input.roomUnavailability ?? []) {
    if (
      block.ownerId === roomId &&
      block.day === slot.day &&
      overlaps(block.periodStart, block.periodEnd)
    ) {
      return true;
    }
  }
  for (const constraint of ctx.input.constraints ?? []) {
    if (
      constraint.kind === 'room_unavailable' &&
      constraint.roomId === roomId &&
      constraint.day === slot.day &&
      overlaps(constraint.periodStart, constraint.periodEnd)
    ) {
      return true;
    }
  }
  return false;
}

/** Rejection codes for a room, ignoring occupancy. Empty means shape-eligible. */
export function roomShapeRejections(
  ctx: SolverContext,
  index: number,
  room: SchedulerRoomInput,
): string[] {
  const session = ctx.sessions[index];
  if (!session) return ['unknown_session'];
  const codes: string[] = [];
  if (room.active === false) codes.push('room_inactive');
  const requiredType = ctx.effectiveRoomType[index];
  if (requiredType && room.type !== requiredType) codes.push('wrong_room_type');
  if (
    session.expectedStudents !== null &&
    session.expectedStudents !== undefined &&
    room.capacity < session.expectedStudents
  ) {
    codes.push('capacity_too_small');
  }
  return codes;
}

/**
 * Second-layer room assignment: locked rooms first, then a best-fit
 * greedy matching in slot order (smallest sufficient capacity, then
 * building, then input order), then a bounded repair pass that moves
 * one or two blocking sessions to other rooms to fit each unroomed
 * session. Occupancy from `reserved` intervals (incremental re-solve)
 * is honored throughout.
 */
export function assignRooms(
  ctx: SolverContext,
  assignment: readonly (number | null)[],
  reserved: readonly ReservedRoomInterval[] = [],
): RoomAssignmentOutcome {
  const roomBySession = new Map<number, string | null>();
  if (!ctx.roomsProvided) {
    ctx.sessions.forEach((_, index) => {
      if (assignment[index] !== null && assignment[index] !== undefined) {
        roomBySession.set(index, null);
      }
    });
    return { roomBySession, unroomed: [] };
  }

  const roomOrder = new Map<string, number>();
  ctx.activeRooms.forEach((room, position) => roomOrder.set(room.id, position));
  const occupancy = new Map<string, OccupancyEntry[]>();
  const addOccupancy = (roomId: string, entry: OccupancyEntry): void => {
    const list = occupancy.get(roomId) ?? [];
    list.push(entry);
    occupancy.set(roomId, list);
  };
  for (const interval of reserved)
    addOccupancy(interval.roomId, {
      index: -1,
      start: interval.startSlotIndex,
      duration: interval.durationPeriods,
    });

  const blockersFor = (
    roomId: string,
    start: number,
    duration: number,
    excludeIndex: number,
  ): OccupancyEntry[] =>
    (occupancy.get(roomId) ?? []).filter(
      (entry) =>
        entry.index !== excludeIndex &&
        intervalsOverlap(start, duration, entry.start, entry.duration),
    );

  const shapeEligible = (index: number, room: SchedulerRoomInput): boolean => {
    if (roomShapeRejections(ctx, index, room).length > 0) return false;
    const start = assignment[index] as number;
    return !roomBlockedByUnavailability(
      ctx,
      room.id,
      start,
      ctx.sessions[index]?.durationPeriods ?? 1,
    );
  };

  const sortBestFit = (rooms: SchedulerRoomInput[], forIndex?: number): SchedulerRoomInput[] =>
    [...rooms].sort((a, b) => {
      // Preserve specialized rooms: a session without a required type
      // should not waste a lab room that a lab session may need.
      if (forIndex !== undefined && !ctx.effectiveRoomType[forIndex]) {
        const labPenalty = (room: SchedulerRoomInput): number => (room.type === 'lab' ? 1 : 0);
        if (labPenalty(a) !== labPenalty(b)) return labPenalty(a) - labPenalty(b);
      }
      if (a.capacity !== b.capacity) return a.capacity - b.capacity;
      const buildingCompare = (a.buildingId ?? '').localeCompare(b.buildingId ?? '');
      if (buildingCompare !== 0) return buildingCompare;
      return (roomOrder.get(a.id) ?? 0) - (roomOrder.get(b.id) ?? 0);
    });

  const assignedIndexes = ctx.sessions
    .map((_, index) => index)
    .filter((index) => assignment[index] !== null && assignment[index] !== undefined);

  // Locked rooms first (input order).
  const lockedRoomIndexes = assignedIndexes.filter((index) => {
    const lockedRoomId = ctx.sessions[index]?.lockedSlot?.roomId;
    return typeof lockedRoomId === 'string' && lockedRoomId.length > 0;
  });
  const lockedSet = new Set(lockedRoomIndexes);
  for (const index of lockedRoomIndexes) {
    const roomId = ctx.sessions[index]?.lockedSlot?.roomId as string;
    const room = ctx.roomById.get(roomId);
    const start = assignment[index] as number;
    const duration = ctx.sessions[index]?.durationPeriods ?? 1;
    if (
      room &&
      shapeEligible(index, room) &&
      blockersFor(roomId, start, duration, index).length === 0
    ) {
      roomBySession.set(index, roomId);
      addOccupancy(roomId, { index, start, duration });
    } else {
      roomBySession.set(index, null);
    }
  }

  const ordered = assignedIndexes
    .filter((index) => !lockedSet.has(index))
    .sort((a, b) => (assignment[a] as number) - (assignment[b] as number) || a - b);

  for (const index of ordered) {
    const start = assignment[index] as number;
    const duration = ctx.sessions[index]?.durationPeriods ?? 1;
    const eligible = sortBestFit(
      ctx.activeRooms.filter(
        (room) =>
          shapeEligible(index, room) && blockersFor(room.id, start, duration, index).length === 0,
      ),
      index,
    );
    const chosen = eligible[0];
    if (chosen) {
      roomBySession.set(index, chosen.id);
      addOccupancy(chosen.id, { index, start, duration });
    } else {
      roomBySession.set(index, null);
    }
  }

  // Repair pass: relocate up to two blocking sessions to fit each unroomed one.
  const unroomed = assignedIndexes.filter((index) => roomBySession.get(index) === null);
  for (const index of unroomed) {
    if (roomBySession.get(index) !== null) continue;
    const start = assignment[index] as number;
    const duration = ctx.sessions[index]?.durationPeriods ?? 1;
    const candidates = sortBestFit(
      ctx.activeRooms.filter((room) => shapeEligible(index, room)),
      index,
    );
    let placed = false;
    for (const candidate of candidates) {
      const blockers = blockersFor(candidate.id, start, duration, index);
      if (blockers.length === 0 || blockers.length > 2) continue;
      if (blockers.some((blocker) => blocker.index < 0)) continue; // reserved: cannot move
      const relocation = new Map<number, string>();
      let feasible = true;
      for (const blocker of blockers) {
        const blockerStart = blocker.start;
        const alternatives = sortBestFit(
          ctx.activeRooms.filter(
            (room) =>
              room.id !== candidate.id &&
              shapeEligible(blocker.index, room) &&
              blockersFor(room.id, blockerStart, blocker.duration, blocker.index).length === 0 &&
              // The incoming session has not taken this room yet in this
              // hypothetical, and other blockers use `relocation`.
              relocation.get(blocker.index) !== room.id,
          ),
          blocker.index,
        );
        const alternative = alternatives[0];
        if (!alternative) {
          feasible = false;
          break;
        }
        // Ensure two relocated blockers do not collide in the same room.
        const clash = [...relocation.entries()].some(
          ([otherIndex, otherRoomId]) =>
            otherRoomId === alternative.id &&
            intervalsOverlap(
              blockerStart,
              blocker.duration,
              assignment[otherIndex] as number,
              ctx.sessions[otherIndex]?.durationPeriods ?? 1,
            ),
        );
        if (clash) {
          feasible = false;
          break;
        }
        relocation.set(blocker.index, alternative.id);
      }
      if (!feasible) continue;
      // Apply relocations.
      for (const blocker of blockers) {
        const currentRoomId = roomBySession.get(blocker.index);
        if (currentRoomId) {
          const list = occupancy.get(currentRoomId) ?? [];
          occupancy.set(
            currentRoomId,
            list.filter((entry) => entry.index !== blocker.index),
          );
        }
        const nextRoomId = relocation.get(blocker.index) as string;
        roomBySession.set(blocker.index, nextRoomId);
        addOccupancy(nextRoomId, {
          index: blocker.index,
          start: blocker.start,
          duration: blocker.duration,
        });
      }
      roomBySession.set(index, candidate.id);
      addOccupancy(candidate.id, { index, start, duration });
      placed = true;
      break;
    }
    void placed;
  }

  return {
    roomBySession,
    unroomed: assignedIndexes.filter((index) => roomBySession.get(index) === null),
  };
}

/**
 * Slot-move repair: a session that received a slot but no room (its
 * slot is overcrowded with rooms) is moved to the earliest alternative
 * start that is slot-feasible against all neighbors and has a free
 * eligible room. Pinned sessions have no alternative by construction.
 */
export function repairUnroomedSessions(
  ctx: SolverContext,
  assignment: readonly (number | null)[],
  outcome: RoomAssignmentOutcome,
  reserved: readonly ReservedRoomInterval[] = [],
): {
  assignment: (number | null)[];
  roomBySession: Map<number, string | null>;
  unroomed: number[];
} {
  const nextAssignment: (number | null)[] = [...assignment];
  const roomBySession = new Map(outcome.roomBySession);
  if (!ctx.roomsProvided || outcome.unroomed.length === 0) {
    return { assignment: nextAssignment, roomBySession, unroomed: [...outcome.unroomed] };
  }

  const occupancy = new Map<string, OccupancyEntry[]>();
  const addOccupancy = (roomId: string, entry: OccupancyEntry): void => {
    const list = occupancy.get(roomId) ?? [];
    list.push(entry);
    occupancy.set(roomId, list);
  };
  for (const interval of reserved) {
    addOccupancy(interval.roomId, {
      index: -1,
      start: interval.startSlotIndex,
      duration: interval.durationPeriods,
    });
  }
  ctx.sessions.forEach((_, index) => {
    const start = nextAssignment[index];
    const roomId = roomBySession.get(index);
    if (start === null || start === undefined || !roomId) return;
    addOccupancy(roomId, { index, start, duration: ctx.sessions[index]?.durationPeriods ?? 1 });
  });

  const roomOrder = new Map<string, number>();
  ctx.activeRooms.forEach((room, position) => roomOrder.set(room.id, position));
  const sortRooms = (rooms: SchedulerRoomInput[], forIndex: number): SchedulerRoomInput[] =>
    [...rooms].sort((a, b) => {
      if (!ctx.effectiveRoomType[forIndex]) {
        const labPenalty = (room: SchedulerRoomInput): number => (room.type === 'lab' ? 1 : 0);
        if (labPenalty(a) !== labPenalty(b)) return labPenalty(a) - labPenalty(b);
      }
      if (a.capacity !== b.capacity) return a.capacity - b.capacity;
      const buildingCompare = (a.buildingId ?? '').localeCompare(b.buildingId ?? '');
      if (buildingCompare !== 0) return buildingCompare;
      return (roomOrder.get(a.id) ?? 0) - (roomOrder.get(b.id) ?? 0);
    });

  const orderedUnroomed = [...outcome.unroomed].sort(
    (a, b) => (nextAssignment[a] ?? 0) - (nextAssignment[b] ?? 0) || a - b,
  );

  for (const index of orderedUnroomed) {
    const originalStart = nextAssignment[index];
    if (originalStart === null || originalStart === undefined) continue;
    const duration = ctx.sessions[index]?.durationPeriods ?? 1;
    nextAssignment[index] = null;
    const candidates = feasibleStarts(ctx, index, nextAssignment);
    let placed: { start: number; roomId: string } | null = null;
    for (const candidateStart of candidates) {
      const freeRooms = sortRooms(
        ctx.activeRooms.filter((room) => {
          if (roomShapeRejections(ctx, index, room).length > 0) return false;
          if (roomBlockedByUnavailability(ctx, room.id, candidateStart, duration)) return false;
          return !(occupancy.get(room.id) ?? []).some(
            (entry) =>
              entry.index !== index &&
              intervalsOverlap(candidateStart, duration, entry.start, entry.duration),
          );
        }),
        index,
      );
      const room = freeRooms[0];
      if (room) {
        placed = { start: candidateStart, roomId: room.id };
        break;
      }
    }
    if (placed) {
      nextAssignment[index] = placed.start;
      roomBySession.set(index, placed.roomId);
      addOccupancy(placed.roomId, { index, start: placed.start, duration });
    } else {
      nextAssignment[index] = originalStart;
    }
  }

  return {
    assignment: nextAssignment,
    roomBySession,
    unroomed: orderedUnroomed.filter((index) => roomBySession.get(index) === null),
  };
}
