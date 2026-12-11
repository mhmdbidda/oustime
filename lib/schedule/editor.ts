/**
 * Pure helpers shared by the interactive schedule editor and its server
 * actions (Phase 5).
 *
 * The engine remains the source of truth: every drop is checked with
 * `validateSchedule`, and re-optimisation feeds the current placements back
 * into the incremental solver. This module has no database or UI imports.
 */
import {
  buildConflictGraph,
  buildSlots,
  intervalsOverlap,
  validateSchedule,
  type ConstraintViolation,
  type PlacementInput,
  type RoomType,
  type ScheduleResult,
  type ScheduleValidationResult,
  type SchedulerInput,
  type SchedulerRoomInput,
  type SchedulerSessionInput,
  type SlotDescriptor,
} from '@/lib/scheduler';

export interface ScheduleEditorEntry {
  sessionId: string;
  day: number;
  period: number;
  roomId: string | null;
  locked: boolean;
}

export interface DropTarget {
  day: number;
  period: number;
  /** Omit to keep the current room; pass null to clear it. */
  roomId?: string | null;
}

export interface DropIssue {
  code: string;
  constraintId?: string;
  params: Record<string, string | number>;
  sessionIds: string[];
}

export interface DropValidation {
  valid: boolean;
  issues: DropIssue[];
  /**
   * Full validation of the candidate entries when it was computed, so
   * callers (the server actions) can reuse it instead of validating twice.
   */
  candidateValidation?: ScheduleValidationResult;
}

export interface EditorValidationSummary {
  valid: boolean;
  score: number;
  hardCount: number;
  softCount: number;
  violations: Array<{
    code: string;
    nature: 'hard' | 'soft';
    penalty: number;
    sessionIds: string[];
    params: Record<string, string | number>;
  }>;
}

/** Compact, serializable validation summary for client components. */
export function summarizeValidation(
  validation: ScheduleValidationResult,
): EditorValidationSummary {
  return {
    valid: validation.valid,
    score: validation.score,
    hardCount: validation.hardViolations.length,
    softCount: validation.softViolations.length,
    violations: validation.violations.map((violation) => ({
      code: violation.code,
      nature: violation.nature,
      penalty: violation.penalty,
      sessionIds: violation.sessionIds,
      params: violation.params,
    })),
  };
}

export function entryKey(day: number, period: number): string {
  return `${day}:${period}`;
}

export function placementsFromEntries(
  entries: readonly ScheduleEditorEntry[],
): PlacementInput[] {
  return entries.map((entry) => ({
    sessionId: entry.sessionId,
    day: entry.day,
    period: entry.period,
    roomId: entry.roomId,
  }));
}

/**
 * Make schedule-entry locks authoritative for an editor/re-optimise run.
 *
 * The academic `sessions.locked`/fixed-slot fields remain in the input as
 * `fixedSlot`; an entry lock always wins and is expressed as `lockedSlot`
 * (including the locked room). Unlocked entries clear the engine lock so a
 * scheduler can deliberately move a session that was locked in the data
 * workspace. Sessions without an entry stay unlocked and can be placed.
 */
export function applyEntryLocks(
  input: SchedulerInput,
  entries: readonly ScheduleEditorEntry[],
): SchedulerInput {
  const bySessionId = new Map(entries.map((entry) => [entry.sessionId, entry]));
  return {
    ...input,
    sessions: input.sessions.map((session) => {
      const entry = bySessionId.get(session.id);
      if (entry?.locked) {
        return {
          ...session,
          locked: true,
          lockedSlot: {
            day: entry.day,
            period: entry.period,
            roomId: entry.roomId,
          },
        };
      }
      return {
        ...session,
        locked: false,
        lockedSlot: null,
      };
    }),
  };
}

export function candidateEntries(
  entries: readonly ScheduleEditorEntry[],
  sessionId: string,
  target: DropTarget,
): ScheduleEditorEntry[] {
  const existing = entries.find((entry) => entry.sessionId === sessionId);
  const roomId = target.roomId === undefined ? (existing?.roomId ?? null) : target.roomId;
  const next: ScheduleEditorEntry = {
    sessionId,
    day: target.day,
    period: target.period,
    roomId,
    locked: existing?.locked ?? false,
  };
  if (!existing) return [...entries, next];
  return entries.map((entry) => (entry.sessionId === sessionId ? next : entry));
}

function violationKey(violation: ConstraintViolation): string {
  const params = Object.keys(violation.params)
    .sort()
    .map((key) => `${key}=${String(violation.params[key])}`)
    .join('&');
  return [
    violation.code,
    violation.constraintId ?? '',
    [...violation.sessionIds].sort().join(','),
    params,
  ].join('|');
}

function toIssue(violation: ConstraintViolation): DropIssue {
  return {
    code: violation.code,
    ...(violation.constraintId ? { constraintId: violation.constraintId } : {}),
    params: { ...violation.params },
    sessionIds: [...violation.sessionIds],
  };
}

/**
 * Validate a candidate drop. Existing hard violations in the base schedule
 * (for example a conflict the workspace already had) do not block unrelated
 * moves; only new hard violations that involve the dragged session do.
 */
export function validateDrop(
  input: SchedulerInput,
  entries: readonly ScheduleEditorEntry[],
  sessionId: string,
  target: DropTarget,
  options: { baseValidation?: ScheduleValidationResult } = {},
): DropValidation {
  const existing = entries.find((entry) => entry.sessionId === sessionId);
  if (
    existing &&
    existing.day === target.day &&
    existing.period === target.period &&
    (target.roomId === undefined || existing.roomId === target.roomId)
  ) {
    return { valid: true, issues: [], candidateValidation: options.baseValidation };
  }

  const base =
    options.baseValidation ?? validateSchedule(input, placementsFromEntries(entries));
  const candidate = candidateEntries(entries, sessionId, target);
  const candidateValidation = validateSchedule(input, placementsFromEntries(candidate));
  const baseKeys = new Set(base.hardViolations.map(violationKey));

  const issues = candidateValidation.hardViolations
    .filter((violation) => !baseKeys.has(violationKey(violation)))
    .filter((violation) => violation.sessionIds.includes(sessionId))
    .map(toIssue);

  return { valid: issues.length === 0, issues, candidateValidation };
}

/**
 * Prebuilt lookups for `assessDropTarget`: the conflict-graph adjacency
 * (built once per drag) plus session/room indexes. Building the graph is
 * roughly one full validation's cost, after which each target check is
 * O(degree + entries-in-room) instead of a full re-validation.
 */
export interface QuickDropContext {
  neighborsBySession: Map<string, readonly string[]>;
  sessionsById: Map<string, SchedulerSessionInput>;
  roomsById: Map<string, SchedulerRoomInput>;
}

export function buildQuickDropContext(input: SchedulerInput): QuickDropContext {
  const graph = buildConflictGraph(input);
  return {
    neighborsBySession: new Map(graph.nodes.map((node) => [node.sessionId, node.neighborIds])),
    sessionsById: new Map(input.sessions.map((session) => [session.id, session])),
    roomsById: new Map((input.rooms ?? []).map((room) => [room.id, room])),
  };
}

function requiredRoomTypeFor(session: SchedulerSessionInput): RoomType | null {
  return session.requiredRoomType ?? (session.kind === 'lab' ? 'lab' : null);
}

function rangesOverlap(
  dayA: number,
  startA: number,
  durationA: number,
  dayB: number,
  startB: number,
  durationB: number,
): boolean {
  return dayA === dayB && intervalsOverlap(startA, durationA, startB, durationB);
}

function blockOverlaps(
  blocks: SchedulerInput['doctorUnavailability'],
  ownerId: string,
  day: number,
  period: number,
  duration: number,
): boolean {
  for (const block of blocks ?? []) {
    if (block.ownerId !== ownerId || block.day !== day) continue;
    const start = block.periodStart ?? Number.NEGATIVE_INFINITY;
    const end = block.periodEnd ?? Number.POSITIVE_INFINITY;
    if (period <= end && period + duration - 1 >= start) return true;
  }
  return false;
}

/**
 * Fast targeted drop assessment for drag feedback: checks the moved
 * session against its conflict neighbors, doctor/room unavailability,
 * pins, duration fit, and the resolved room's type/capacity/bookings.
 * This is advisory UI feedback only — committing a move always runs the
 * full engine-backed `validateDrop` on the client and again on the
 * server, so hard custom constraints are still enforced authoritatively.
 */
export function assessDropTarget(
  input: SchedulerInput,
  entries: readonly ScheduleEditorEntry[],
  sessionId: string,
  target: DropTarget,
  context: QuickDropContext = buildQuickDropContext(input),
): DropValidation {
  const issue = (code: string): DropValidation => ({
    valid: false,
    issues: [{ code, params: {}, sessionIds: [sessionId] }],
  });
  const session = context.sessionsById.get(sessionId);
  if (!session) return issue('invalidSession');
  const duration = Math.max(1, session.durationPeriods);
  if (!input.days.includes(target.day)) return issue('slot_outside_domain');
  if (target.period < 0 || target.period + duration > input.periodsPerDay) {
    return issue('duration_overflow');
  }
  const pin = session.lockedSlot ?? session.fixedSlot;
  if (pin && (pin.day !== target.day || pin.period !== target.period)) {
    return issue('locked_slot');
  }
  if (
    session.doctorId &&
    blockOverlaps(input.doctorUnavailability, session.doctorId, target.day, target.period, duration)
  ) {
    return issue('doctor_unavailable');
  }

  const entryBySession = new Map(entries.map((entry) => [entry.sessionId, entry]));
  for (const neighborId of context.neighborsBySession.get(sessionId) ?? []) {
    const neighborEntry = entryBySession.get(neighborId);
    if (!neighborEntry || neighborId === sessionId) continue;
    const neighborSession = context.sessionsById.get(neighborId);
    const neighborDuration = Math.max(1, neighborSession?.durationPeriods ?? 1);
    if (
      rangesOverlap(
        target.day,
        target.period,
        duration,
        neighborEntry.day,
        neighborEntry.period,
        neighborDuration,
      )
    ) {
      return issue('neighbor_conflict');
    }
  }

  const existing = entryBySession.get(sessionId);
  const roomId = target.roomId === undefined ? (existing?.roomId ?? null) : target.roomId;
  if (roomId !== null) {
    const room = context.roomsById.get(roomId);
    if (!room) return issue('unknown_room');
    if (room.active === false) return issue('room_inactive');
    const requiredType = requiredRoomTypeFor(session);
    if (requiredType && room.type !== requiredType) return issue('room_type_mismatch');
    if (
      session.expectedStudents != null &&
      session.expectedStudents > 0 &&
      room.capacity < session.expectedStudents
    ) {
      return issue('room_capacity_exceeded');
    }
    if (blockOverlaps(input.roomUnavailability, roomId, target.day, target.period, duration)) {
      return issue('room_unavailable');
    }
    for (const entry of entries) {
      if (entry.sessionId === sessionId || entry.roomId !== roomId) continue;
      const other = context.sessionsById.get(entry.sessionId);
      const otherDuration = Math.max(1, other?.durationPeriods ?? 1);
      if (
        rangesOverlap(target.day, target.period, duration, entry.day, entry.period, otherDuration)
      ) {
        return issue('room_double_booked');
      }
    }
  }

  return { valid: true, issues: [] };
}

function occupiedSlots(
  slotsByKey: Map<string, SlotDescriptor>,
  day: number,
  period: number,
  durationPeriods: number,
): SlotDescriptor[] {
  const occupied: SlotDescriptor[] = [];
  for (let offset = 0; offset < Math.max(1, durationPeriods); offset += 1) {
    const slot = slotsByKey.get(entryKey(day, period + offset));
    if (!slot) break;
    occupied.push(slot);
  }
  return occupied;
}

/**
 * Build the `ScheduleResult` shape `resolveAffected` expects from stored
 * editor entries. Explanations are intentionally empty: incremental
 * re-solving only reads placements, rooms, unscheduled sessions, and the
 * previous algorithm/seed.
 */
export function buildPreviousResult(
  input: SchedulerInput,
  entries: readonly ScheduleEditorEntry[],
  unscheduled?: readonly { sessionId: string; reasons: readonly string[] }[],
): ScheduleResult {
  const slots = buildSlots(input.days, input.periodsPerDay);
  const slotsByKey = new Map(slots.map((slot) => [entryKey(slot.day, slot.period), slot]));
  const sessionsById = new Map(input.sessions.map((session) => [session.id, session]));

  const placements: ScheduleResult['placements'] = [];
  for (const entry of entries) {
    const session = sessionsById.get(entry.sessionId);
    const slot = slotsByKey.get(entryKey(entry.day, entry.period));
    if (!session || !slot) continue;
    const occupied = occupiedSlots(slotsByKey, entry.day, entry.period, session.durationPeriods);
    if (occupied.length < Math.max(1, session.durationPeriods)) continue;
    placements.push({
      sessionId: entry.sessionId,
      slot,
      occupiedSlots: occupied,
      roomId: entry.roomId,
      explanation: {
        chosenSlot: slot,
        blockedSlots: [],
        conflictingNeighbors: [],
        constraintHits: [],
        alternatives: [],
      },
    });
  }

  const placed = new Set(placements.map((placement) => placement.sessionId));
  const unscheduledById = new Map((unscheduled ?? []).map((entry) => [entry.sessionId, entry]));
  const unscheduledSessions: ScheduleResult['unscheduled'] = input.sessions
    .filter((session) => !placed.has(session.id))
    .map((session) => ({
      sessionId: session.id,
      reasons: (unscheduledById.get(session.id)?.reasons ?? ['no_feasible_slot']).filter(
        (reason): reason is ScheduleResult['unscheduled'][number]['reasons'][number] =>
          typeof reason === 'string',
      ),
      attemptedSlot: null,
      explanation: {
        blockedSlots: [],
        conflictingNeighbors: [],
        constraintHits: [],
        alternatives: [],
      },
    }));

  const occupiedKeys = new Set<string>();
  for (const placement of placements) {
    for (const slot of placement.occupiedSlots) {
      occupiedKeys.add(entryKey(slot.day, slot.period));
    }
  }

  return {
    mode: input.mode,
    seed: 1,
    slots,
    placements,
    unscheduled: unscheduledSessions,
    violations: [],
    score: 0,
    stats: {
      algorithm: 'greedy',
      requestedAlgorithm: 'auto',
      seed: 1,
      runtimeMs: 0,
      nodesExplored: 0,
      backtracks: 0,
      colorsUsed: occupiedKeys.size,
      distinctStartSlots: placements.length,
      sessionsScheduled: placements.length,
      sessionsUnscheduled: unscheduledSessions.length,
      roomsAssigned: placements.filter((placement) => placement.roomId !== null).length,
      timedOut: false,
      hitNodeLimit: false,
      aborted: false,
    },
  };
}

/** Snapshot entries for a version diff. */
export function snapshotEntries(
  entries: readonly ScheduleEditorEntry[],
): Array<{
  sessionId: string;
  day: number;
  period: number;
  roomId: string | null;
  locked: boolean;
}> {
  return entries.map((entry) => ({
    sessionId: entry.sessionId,
    day: entry.day,
    period: entry.period,
    roomId: entry.roomId,
    locked: entry.locked,
  }));
}
