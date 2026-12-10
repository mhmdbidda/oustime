/**
 * Pure helpers shared by the interactive schedule editor and its server
 * actions (Phase 5).
 *
 * The engine remains the source of truth: every drop is checked with
 * `validateSchedule`, and re-optimisation feeds the current placements back
 * into the incremental solver. This module has no database or UI imports.
 */
import {
  buildSlots,
  validateSchedule,
  type ConstraintViolation,
  type PlacementInput,
  type ScheduleResult,
  type ScheduleValidationResult,
  type SchedulerInput,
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
    return { valid: true, issues: [] };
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

  return { valid: issues.length === 0, issues };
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
