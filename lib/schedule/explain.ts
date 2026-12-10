/**
 * Pure helpers for the Phase 6 "Explain Why" panel.
 *
 * Explanations are never stored with a schedule: the engine recomputes
 * them on demand (`explainSessionPlacement` in `lib/scheduler`) from the
 * scheduler input and the current placements. This module shapes that
 * raw engine data into the serializable panel payload and the small
 * summaries the UI renders (blocked-slot counts by reason, feasible
 * alternatives sorted by estimated cost, room eligibility counts).
 * No UI or database imports.
 */
import { explainSessionPlacement, type ExplainedSession } from '@/lib/scheduler/explain';
import type { PlacementInput, SchedulerInput, SlotDescriptor } from '@/lib/scheduler/types';

export type { ExplainedSession };

export interface ExplanationLabels {
  /** sessionId -> display label */
  sessions: Record<string, string>;
  /** roomId -> display label */
  rooms: Record<string, string>;
  /** doctorId -> display label */
  doctors: Record<string, string>;
  /** groupId -> display label */
  groups: Record<string, string>;
}

/** Everything the Explain Why panel needs, in one serializable object. */
export interface ExplainPanelData {
  sessionId: string;
  sessionLabel: string;
  scheduled: boolean;
  chosenSlot: SlotDescriptor | null;
  blockedSlots: ExplainedSession['blockedSlots'];
  conflictingNeighbors: ExplainedSession['conflictingNeighbors'];
  constraintHits: ExplainedSession['constraintHits'];
  alternatives: ExplainedSession['alternatives'];
  room?: ExplainedSession['room'];
  /** Stored engine unscheduled-reason codes (empty when placed). */
  unscheduledReasons: string[];
  dayLabels: Record<string, string>;
  periodLabels: string[];
  labels: ExplanationLabels;
}

export interface ExplainPanelMeta {
  sessionLabel: string;
  dayLabels: Record<number, string>;
  periodLabels: string[];
  labels: ExplanationLabels;
  unscheduledReasons?: string[];
}

/**
 * Build the panel payload locally from a scheduler input and the
 * current placements (the editor path: recomputes instantly against
 * live entries). Returns null when the session is not in the input.
 */
export function buildExplainPanelData(
  input: SchedulerInput,
  placements: readonly PlacementInput[],
  sessionId: string,
  meta: ExplainPanelMeta,
): ExplainPanelData | null {
  const explained = explainSessionPlacement(input, placements, sessionId);
  if (!explained) return null;
  const dayLabels: Record<string, string> = {};
  for (const [day, label] of Object.entries(meta.dayLabels)) dayLabels[day] = label;
  return {
    sessionId: explained.sessionId,
    sessionLabel: meta.sessionLabel,
    scheduled: explained.scheduled,
    chosenSlot: explained.chosenSlot,
    blockedSlots: explained.blockedSlots,
    conflictingNeighbors: explained.conflictingNeighbors,
    constraintHits: explained.constraintHits,
    alternatives: explained.alternatives,
    ...(explained.room ? { room: explained.room } : {}),
    unscheduledReasons: explained.scheduled ? [] : [...(meta.unscheduledReasons ?? [])],
    dayLabels,
    periodLabels: [...meta.periodLabels],
    labels: meta.labels,
  };
}

export function slotLabelFrom(
  dayLabels: Record<string, string>,
  periodLabels: readonly string[],
  slot: SlotDescriptor,
): string {
  const day = dayLabels[String(slot.day)] ?? String(slot.day);
  const period = periodLabels[slot.period] ?? String(slot.period + 1);
  return `${day} · ${period}`;
}

export interface BlockedSlotSummary {
  totalBlocked: number;
  /** Blocked slots carries no reasons (only possible for the chosen slot). */
  unexplained: number;
  feasibleCount: number;
  /** Reason code -> number of blocked slots carrying that code. */
  byCode: Record<string, number>;
  /** Total neighbor blockers across all blocked slots. */
  neighborBlockerCount: number;
}

export function summarizeBlockedSlots(explanation: ExplainedSession): BlockedSlotSummary {
  const byCode: Record<string, number> = {};
  let neighborBlockerCount = 0;
  let unexplained = 0;
  for (const blocked of explanation.blockedSlots) {
    neighborBlockerCount += blocked.blockedByNeighbors.length;
    if (blocked.reasons.length === 0) unexplained += 1;
    const codes = new Set(blocked.reasons.map((reason) => reason.code));
    for (const code of codes) byCode[code] = (byCode[code] ?? 0) + 1;
  }
  const feasibleCount = explanation.alternatives.filter(
    (alternative) => alternative.feasible,
  ).length;
  return {
    totalBlocked: explanation.blockedSlots.length,
    unexplained,
    feasibleCount,
    byCode,
    neighborBlockerCount,
  };
}

/** Feasible alternatives first (cheapest first), then blocked by cost. */
export function sortedAlternatives(
  explanation: ExplainedSession,
): ExplainedSession['alternatives'] {
  return [...explanation.alternatives].sort((a, b) => {
    if (a.feasible !== b.feasible) return a.feasible ? -1 : 1;
    if (a.estimatedPenalty !== b.estimatedPenalty) {
      return a.estimatedPenalty - b.estimatedPenalty;
    }
    return a.slot.slotIndex - b.slot.slotIndex;
  });
}

export function feasibleAlternatives(
  explanation: ExplainedSession,
): ExplainedSession['alternatives'] {
  return sortedAlternatives(explanation).filter((alternative) => alternative.feasible);
}

export function constraintHitTotal(explanation: ExplainedSession): number {
  return explanation.constraintHits.reduce((sum, hit) => sum + hit.penalty, 0);
}

/** Neighbors whose occupied range overlaps the chosen slot. */
export function blockingNeighbors(
  explanation: ExplainedSession,
): ExplainedSession['conflictingNeighbors'] {
  return explanation.conflictingNeighbors.filter((neighbor) => neighbor.overlapsChosen);
}

export interface RoomEligibilitySummary {
  hasRooms: boolean;
  assignedRoomId: string | null;
  eligibleCount: number;
  rejectedCount: number;
  /** Rejection code -> number of rejected rooms carrying that code. */
  byCode: Record<string, number>;
}

export function summarizeRoomEligibility(explanation: ExplainedSession): RoomEligibilitySummary {
  if (!explanation.room) {
    return {
      hasRooms: false,
      assignedRoomId: null,
      eligibleCount: 0,
      rejectedCount: 0,
      byCode: {},
    };
  }
  const byCode: Record<string, number> = {};
  for (const rejected of explanation.room.rejectedRooms) {
    for (const code of new Set(rejected.codes)) byCode[code] = (byCode[code] ?? 0) + 1;
  }
  return {
    hasRooms: true,
    assignedRoomId: explanation.room.roomId,
    eligibleCount: explanation.room.eligibleRoomIds.length,
    rejectedCount: explanation.room.rejectedRooms.length,
    byCode,
  };
}
