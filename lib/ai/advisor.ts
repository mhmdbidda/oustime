/**
 * Conflict-resolution advisor candidates (pure).
 *
 * Candidates are computed deterministically with the scheduling engine:
 * every candidate placement (change slot, change room, or swap two
 * sessions) is checked through `validateSchedule` and only candidates
 * with no *new* hard violations involving the moved sessions survive —
 * the same rule the schedule editor's drop validation uses. AI
 * (in the service layer) only ranks/explains these candidates; it can
 * never invent a placement. Applying a suggestion re-runs
 * `applyPlacementChanges` on the server before anything is persisted.
 */
import { explainSessionPlacement } from '@/lib/scheduler/explain';
import { validateSchedule } from '@/lib/scheduler/scoring';
import type {
  ConstraintViolation,
  PlacementInput,
  RoomType,
  ScheduleValidationResult,
  SchedulerInput,
} from '@/lib/scheduler/types';
import {
  candidateEntries,
  placementsFromEntries,
  type ScheduleEditorEntry,
} from '@/lib/schedule/editor';
import { feasibleAlternatives } from '@/lib/schedule/explain';

export type AdvisorCandidateKind = 'slot' | 'room' | 'swap';

export interface AdvisorPlacementChange {
  sessionId: string;
  day: number;
  period: number;
  roomId: string | null;
}

export interface AdvisorCandidate {
  id: string;
  kind: AdvisorCandidateKind;
  sessionId: string;
  otherSessionId: string | null;
  /** Placements to apply (1 for slot/room, 2 for swap). */
  changes: AdvisorPlacementChange[];
  /** Candidate soft score minus current soft score (lower is better). */
  scoreDelta: number;
  /** Candidate hard-violation total minus current total. */
  hardDelta: number;
  day: number;
  period: number;
  roomId: string | null;
}

export interface PlacementChangeIssue {
  code: string;
  sessionIds: string[];
}

export interface PlacementChangeResult {
  valid: boolean;
  issues: PlacementChangeIssue[];
  nextEntries: ScheduleEditorEntry[];
  validation: ScheduleValidationResult;
}

const MAX_SLOT_CHECKS = 14;
const MAX_ROOM_CHECKS_PER_SLOT = 10;
const MAX_SWAP_PARTNERS = 40;
const MAX_SWAP_SLOT_CHECKS = 6;
const MAX_CANDIDATES = 8;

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

function placementChangesFromCandidateEntries(
  sessionId: string,
  day: number,
  period: number,
  roomId: string | null,
): AdvisorPlacementChange[] {
  return [{ sessionId, day, period, roomId }];
}

function candidateIdFor(
  kind: AdvisorCandidateKind,
  changes: readonly AdvisorPlacementChange[],
): string {
  return changes
    .map(
      (change) =>
        `${kind}:${change.sessionId}:${change.day}:${change.period}:${change.roomId ?? 'none'}`,
    )
    .join('|');
}

/**
 * Apply placement changes and validate them with the engine. Only new
 * hard violations involving a changed session block the change, so a
 * pre-existing workspace conflict never freezes unrelated edits (the
 * editor's rule). Used both by candidate generation and by the
 * server-side apply action.
 */
export function applyPlacementChanges(
  input: SchedulerInput,
  entries: readonly ScheduleEditorEntry[],
  changes: readonly AdvisorPlacementChange[],
): PlacementChangeResult {
  const validation = validateSchedule(input, placementsFromEntries(entries));
  const issues: PlacementChangeIssue[] = [];
  const sessionIds = new Set(input.sessions.map((session) => session.id));
  const roomIds = new Set((input.rooms ?? []).map((room) => room.id));
  const daySet = new Set(input.days);
  const sessionsById = new Map(input.sessions.map((session) => [session.id, session]));
  const seen = new Set<string>();

  for (const change of changes) {
    if (!sessionIds.has(change.sessionId)) {
      issues.push({ code: 'invalidSession', sessionIds: [change.sessionId] });
      continue;
    }
    if (seen.has(change.sessionId)) {
      issues.push({ code: 'duplicatePlacement', sessionIds: [change.sessionId] });
      continue;
    }
    seen.add(change.sessionId);
    const session = sessionsById.get(change.sessionId);
    const duration = session?.durationPeriods ?? 1;
    if (
      !daySet.has(change.day) ||
      change.period < 0 ||
      change.period + Math.max(1, duration) > input.periodsPerDay
    ) {
      issues.push({ code: 'invalidSlot', sessionIds: [change.sessionId] });
      continue;
    }
    if (change.roomId !== null && !roomIds.has(change.roomId)) {
      issues.push({ code: 'invalidRoom', sessionIds: [change.sessionId] });
    }
  }

  let nextEntries = [...entries];
  for (const change of changes) {
    nextEntries = candidateEntries(nextEntries, change.sessionId, {
      day: change.day,
      period: change.period,
      roomId: change.roomId,
    });
  }

  const candidateValidation = validateSchedule(input, placementsFromEntries(nextEntries));
  const baseKeys = new Set(validation.hardViolations.map(violationKey));
  const changedIds = new Set(changes.map((change) => change.sessionId));
  for (const violation of candidateValidation.hardViolations) {
    if (baseKeys.has(violationKey(violation))) continue;
    if (!violation.sessionIds.some((id) => changedIds.has(id))) continue;
    issues.push({ code: violation.code, sessionIds: [...violation.sessionIds] });
  }

  return {
    valid: issues.length === 0,
    issues,
    nextEntries,
    validation: candidateValidation,
  };
}

function requiredRoomTypeFor(input: SchedulerInput, sessionId: string): RoomType | null {
  const session = input.sessions.find((entry) => entry.id === sessionId);
  if (!session) return null;
  if (session.requiredRoomType) return session.requiredRoomType;
  return session.kind === 'lab' ? 'lab' : null;
}

function fittingRooms(input: SchedulerInput, sessionId: string): string[] {
  const rooms = input.rooms ?? [];
  if (rooms.length === 0) return [];
  const session = input.sessions.find((entry) => entry.id === sessionId);
  const requiredType = requiredRoomTypeFor(input, sessionId);
  const expected = session?.expectedStudents ?? 0;
  return rooms
    .filter((room) => room.active !== false)
    .filter((room) => (requiredType ? room.type === requiredType : true))
    .filter((room) => room.capacity >= expected)
    .sort((a, b) => a.capacity - b.capacity)
    .map((room) => room.id);
}

interface EvaluatedCandidate {
  candidate: AdvisorCandidate;
}

function evaluateChanges(
  input: SchedulerInput,
  entries: readonly ScheduleEditorEntry[],
  base: ScheduleValidationResult,
  baseKeys: Set<string>,
  kind: AdvisorCandidateKind,
  changes: AdvisorPlacementChange[],
): EvaluatedCandidate | null {
  let nextEntries = [...entries];
  for (const change of changes) {
    nextEntries = candidateEntries(nextEntries, change.sessionId, {
      day: change.day,
      period: change.period,
      roomId: change.roomId,
    });
  }
  const validation: ScheduleValidationResult = validateSchedule(
    input,
    placementsFromEntries(nextEntries),
  );
  const changedIds = new Set(changes.map((change) => change.sessionId));
  const hasNewHard = validation.hardViolations.some(
    (violation) =>
      !baseKeys.has(violationKey(violation)) &&
      violation.sessionIds.some((id) => changedIds.has(id)),
  );
  if (hasNewHard) return null;

  const primary = changes[0];
  if (!primary) return null;
  return {
    candidate: {
      id: candidateIdFor(kind, changes),
      kind,
      sessionId: primary.sessionId,
      otherSessionId: changes[1]?.sessionId ?? null,
      changes,
      scoreDelta: validation.score - base.score,
      hardDelta: validation.hardViolations.length - base.hardViolations.length,
      day: primary.day,
      period: primary.period,
      roomId: primary.roomId,
    },
  };
}

function kindRank(kind: AdvisorCandidateKind): number {
  if (kind === 'room') return 0;
  if (kind === 'slot') return 1;
  return 2;
}

/**
 * Generate engine-validated fix candidates for one unscheduled session,
 * ranked deterministically (fewest hard violations, then lowest soft
 * score delta, then simplest change). Returns [] when the session is
 * already placed or no valid fix exists within the search caps.
 */
export function generateAdvisorCandidates(
  input: SchedulerInput,
  entries: readonly ScheduleEditorEntry[],
  sessionId: string,
  options: { attemptedSlot?: { day: number; period: number } | null } = {},
): AdvisorCandidate[] {
  const session = input.sessions.find((entry) => entry.id === sessionId);
  if (!session) return [];
  if (entries.some((entry) => entry.sessionId === sessionId)) return [];

  const base = validateSchedule(input, placementsFromEntries(entries));
  const baseKeys = new Set(base.hardViolations.map(violationKey));
  const hasRooms = (input.rooms ?? []).length > 0;
  const fitRooms = fittingRooms(input, sessionId);
  const roomOptionsAt = (slot: { day: number; period: number }): Array<string | null> => {
    void slot;
    return hasRooms ? fitRooms.slice(0, MAX_ROOM_CHECKS_PER_SLOT) : [null];
  };

  const collected: AdvisorCandidate[] = [];
  const seenChanges = new Set<string>();
  const pushCandidate = (candidate: AdvisorCandidate): void => {
    const key = candidate.changes
      .map((c) => `${c.sessionId}:${c.day}:${c.period}:${c.roomId ?? ''}`)
      .sort()
      .join('|');
    if (seenChanges.has(key)) return;
    seenChanges.add(key);
    collected.push(candidate);
  };

  const placements: PlacementInput[] = placementsFromEntries(entries);
  const explained = explainSessionPlacement(input, placements, sessionId);
  const feasible = explained ? feasibleAlternatives(explained) : [];

  // Change room at the attempted slot (session had a slot but no room).
  const attempted = options.attemptedSlot ?? null;
  if (attempted && hasRooms) {
    let roomFixes = 0;
    for (const roomId of fitRooms.slice(0, MAX_ROOM_CHECKS_PER_SLOT)) {
      const evaluated = evaluateChanges(input, entries, base, baseKeys, 'room', [
        { sessionId, day: attempted.day, period: attempted.period, roomId },
      ]);
      if (evaluated) {
        pushCandidate(evaluated.candidate);
        roomFixes += 1;
        if (roomFixes >= 3) break;
      }
    }
  }

  // Change slot to a feasible alternative (best room at that slot).
  for (const alternative of feasible.slice(0, MAX_SLOT_CHECKS)) {
    const { day, period } = alternative.slot;
    const isAttempted = attempted !== null && attempted.day === day && attempted.period === period;
    for (const roomId of roomOptionsAt(alternative.slot)) {
      const evaluated = evaluateChanges(
        input,
        entries,
        base,
        baseKeys,
        isAttempted ? 'room' : 'slot',
        placementChangesFromCandidateEntries(sessionId, day, period, roomId),
      );
      if (evaluated) {
        pushCandidate(evaluated.candidate);
        break;
      }
    }
  }

  // Swap: take another session's slot, move that session elsewhere. The
  // target session keeps the slot but may need a different room than the
  // partner had (e.g. a lab session taking a lecture's slot), so both
  // sessions' fitting rooms are tried.
  const partners = entries
    .filter((entry) => entry.sessionId !== sessionId && !entry.locked)
    .slice(0, MAX_SWAP_PARTNERS);
  const targetFitRooms = fittingRooms(input, sessionId);
  for (const partner of partners) {
    const partnerSession = input.sessions.find((entry) => entry.id === partner.sessionId);
    if (!partnerSession || partnerSession.locked || partnerSession.lockedSlot) continue;

    const withoutPartner = entries.filter((entry) => entry.sessionId !== partner.sessionId);
    const targetRooms: Array<string | null> = hasRooms
      ? [
          ...(partner.roomId && targetFitRooms.includes(partner.roomId) ? [partner.roomId] : []),
          ...targetFitRooms.filter((roomId) => roomId !== partner.roomId),
        ].slice(0, MAX_ROOM_CHECKS_PER_SLOT)
      : [null];
    if (targetRooms.length === 0) continue;

    const withTargetPlaced = candidateEntries(withoutPartner, sessionId, {
      day: partner.day,
      period: partner.period,
      roomId: targetRooms[0] ?? null,
    });
    const partnerExplain = explainSessionPlacement(
      input,
      placementsFromEntries(withTargetPlaced),
      partner.sessionId,
    );
    if (!partnerExplain) continue;
    const partnerFeasible = feasibleAlternatives(partnerExplain).slice(0, MAX_SWAP_SLOT_CHECKS);
    const partnerFitRooms = fittingRooms(input, partner.sessionId);
    const partnerRooms: Array<string | null> = hasRooms
      ? [
          ...(partner.roomId && partnerFitRooms.includes(partner.roomId) ? [partner.roomId] : []),
          ...partnerFitRooms
            .filter((roomId) => roomId !== partner.roomId)
            .slice(0, MAX_ROOM_CHECKS_PER_SLOT - 1),
        ]
      : [null];

    let placed = false;
    for (const targetRoomId of targetRooms) {
      if (placed) break;
      for (const alternative of partnerFeasible) {
        if (placed) break;
        for (const roomId of partnerRooms) {
          const evaluated = evaluateChanges(input, entries, base, baseKeys, 'swap', [
            { sessionId, day: partner.day, period: partner.period, roomId: targetRoomId },
            {
              sessionId: partner.sessionId,
              day: alternative.slot.day,
              period: alternative.slot.period,
              roomId,
            },
          ]);
          if (evaluated) {
            pushCandidate(evaluated.candidate);
            placed = true;
            break;
          }
        }
      }
    }
  }

  return collected
    .sort((a, b) => {
      if (a.hardDelta !== b.hardDelta) return a.hardDelta - b.hardDelta;
      if (a.scoreDelta !== b.scoreDelta) return a.scoreDelta - b.scoreDelta;
      return kindRank(a.kind) - kindRank(b.kind);
    })
    .slice(0, MAX_CANDIDATES);
}
