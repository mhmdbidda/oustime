/**
 * Pure helpers for the Phase 6 conflict-graph visualizer.
 *
 * Builds the serializable node/edge view model from a scheduler input
 * and a placement set, applies the group/doctor/day filters, and maps
 * slots to deterministic colors. The canvas component consumes only
 * this model; no UI or database imports live here.
 */
import { buildConflictGraph, buildSlots } from '@/lib/scheduler/graph';
import type {
  ConflictReasonDetail,
  PlacementInput,
  SchedulerInput,
  SessionKind,
} from '@/lib/scheduler/types';

export interface GraphNodeView {
  sessionId: string;
  label: string;
  shortLabel: string;
  kind: SessionKind;
  doctorId: string | null;
  doctorLabel: string;
  groupIds: string[];
  groupLabels: string[];
  durationPeriods: number;
  scheduled: boolean;
  day: number | null;
  period: number | null;
  slotIndex: number | null;
  /** `${day}:${period}` for placed sessions, null when unscheduled. */
  slotKey: string | null;
  roomId: string | null;
  roomLabel: string;
  degree: number;
  neighborIds: string[];
}

export interface GraphEdgeView {
  sourceId: string;
  targetId: string;
  reasons: ConflictReasonDetail[];
}

export interface GraphViewData {
  nodes: GraphNodeView[];
  edges: GraphEdgeView[];
  /** Distinct occupied start-slot keys, in slot order. */
  slotKeys: string[];
  days: number[];
  periodsPerDay: number;
}

export interface GraphViewLabels {
  /** sessionId -> full display label */
  session: (sessionId: string) => string;
  sessionShort: (sessionId: string) => string;
  doctor: (doctorId: string) => string;
  group: (groupId: string) => string;
  room: (roomId: string) => string;
}

export interface GraphFilters {
  groupId?: string | null;
  doctorId?: string | null;
  day?: number | null;
}

export interface GraphOption {
  id: string;
  label: string;
}

export function buildGraphView(
  input: SchedulerInput,
  placements: readonly PlacementInput[],
  labels: GraphViewLabels,
): GraphViewData {
  const graph = buildConflictGraph(input);
  const slots = buildSlots(input.days, input.periodsPerDay);
  const slotIndexByKey = new Map(
    slots.map((slot) => [`${slot.day}:${slot.period}`, slot.slotIndex]),
  );
  const placementBySession = new Map(
    placements.map((placement) => [placement.sessionId, placement]),
  );
  const neighborBySession = new Map(graph.nodes.map((node) => [node.sessionId, node]));

  const nodes: GraphNodeView[] = input.sessions.map((session) => {
    const placement = placementBySession.get(session.id);
    const slotIndex =
      placement !== undefined
        ? (slotIndexByKey.get(`${placement.day}:${placement.period}`) ?? null)
        : null;
    const graphNode = neighborBySession.get(session.id);
    const doctorId = session.doctorId ?? null;
    return {
      sessionId: session.id,
      label: labels.session(session.id),
      shortLabel: labels.sessionShort(session.id),
      kind: session.kind,
      doctorId,
      doctorLabel: doctorId ? labels.doctor(doctorId) : '',
      groupIds: [...session.groupIds],
      groupLabels: session.groupIds.map((groupId) => labels.group(groupId)),
      durationPeriods: session.durationPeriods,
      scheduled: placement !== undefined && slotIndex !== null,
      day: placement?.day ?? null,
      period: placement?.period ?? null,
      slotIndex,
      slotKey:
        placement !== undefined && slotIndex !== null
          ? `${placement.day}:${placement.period}`
          : null,
      roomId: placement?.roomId ?? null,
      roomLabel: placement?.roomId ? labels.room(placement.roomId) : '',
      degree: graphNode?.degree ?? 0,
      neighborIds: graphNode ? [...graphNode.neighborIds] : [],
    };
  });

  const slotKeySet = new Map<string, number>();
  for (const slot of slots) slotKeySet.set(`${slot.day}:${slot.period}`, slot.slotIndex);
  const usedSlotKeys = [
    ...new Set(nodes.flatMap((node) => (node.slotKey ? [node.slotKey] : []))),
  ].sort((a, b) => (slotKeySet.get(a) ?? 0) - (slotKeySet.get(b) ?? 0));

  return {
    nodes,
    edges: graph.edges.map((edge) => ({
      sourceId: edge.sessionAId,
      targetId: edge.sessionBId,
      reasons: edge.reasons.map((reason) => ({ ...reason })),
    })),
    slotKeys: usedSlotKeys,
    days: [...input.days],
    periodsPerDay: input.periodsPerDay,
  };
}

export function nodeMatchesFilters(node: GraphNodeView, filters: GraphFilters): boolean {
  if (filters.groupId && !node.groupIds.includes(filters.groupId)) return false;
  if (filters.doctorId && node.doctorId !== filters.doctorId) return false;
  // Day filter -1 is the "unscheduled" sentinel used by the visualizer.
  if (filters.day === -1 && node.scheduled) return false;
  if (
    filters.day !== null &&
    filters.day !== undefined &&
    filters.day !== -1 &&
    node.day !== filters.day
  ) {
    return false;
  }
  return true;
}

export function filterGraphView(
  data: GraphViewData,
  filters: GraphFilters,
): { nodes: GraphNodeView[]; edges: GraphEdgeView[] } {
  const nodes = data.nodes.filter((node) => nodeMatchesFilters(node, filters));
  const visible = new Set(nodes.map((node) => node.sessionId));
  const edges = data.edges.filter(
    (edge) => visible.has(edge.sourceId) && visible.has(edge.targetId),
  );
  return { nodes, edges };
}

export function neighborsOf(
  data: GraphViewData,
  sessionId: string,
): { node: GraphNodeView; edge: GraphEdgeView }[] {
  const byId = new Map(data.nodes.map((node) => [node.sessionId, node]));
  const result: { node: GraphNodeView; edge: GraphEdgeView }[] = [];
  for (const edge of data.edges) {
    const otherId =
      edge.sourceId === sessionId
        ? edge.targetId
        : edge.targetId === sessionId
          ? edge.sourceId
          : null;
    if (otherId === null) continue;
    const node = byId.get(otherId);
    if (node) result.push({ node, edge });
  }
  return result.sort((a, b) => a.node.label.localeCompare(b.node.label));
}

/**
 * Deterministic slot palette (40 timetable slots + exam extras). Colors
 * are picked from a fixed qualitative list first, then by golden-angle
 * hue steps, so the same slot always gets the same color in a session.
 */
const SLOT_PALETTE: readonly string[] = [
  '#2563eb',
  '#16a34a',
  '#d97706',
  '#dc2626',
  '#7c3aed',
  '#0891b2',
  '#db2777',
  '#65a30d',
  '#4f46e5',
  '#0d9488',
  '#b45309',
  '#be185d',
  '#15803d',
  '#1d4ed8',
  '#a21caf',
  '#0f766e',
  '#c2410c',
  '#4338ca',
  '#059669',
  '#9333ea',
  '#ea580c',
  '#0284c7',
  '#84cc16',
  '#e11d48',
  '#6366f1',
  '#14b8a6',
  '#f59e0b',
  '#64748b',
  '#8b5cf6',
  '#06b6d4',
  '#f43f5e',
  '#22c55e',
  '#3b82f6',
  '#f97316',
  '#a855f7',
  '#10b981',
  '#ef4444',
  '#eab308',
  '#6366f1',
  '#0ea5e9',
];

export const UNSCHEDULED_COLOR = '#94a3b8';

export function slotColor(slotKey: string | null, slotIndex: number | null): string {
  if (slotKey === null || slotIndex === null) return UNSCHEDULED_COLOR;
  const fromPalette = SLOT_PALETTE[slotIndex % SLOT_PALETTE.length];
  if (fromPalette) return fromPalette;
  return `hsl(${(slotIndex * 137) % 360} 65% 50%)`;
}

/** Distinct group/doctor filter options actually present in a graph. */
export function graphFilterOptions(data: GraphViewData): {
  groups: GraphOption[];
  doctors: GraphOption[];
} {
  const groups = new Map<string, string>();
  const doctors = new Map<string, string>();
  for (const node of data.nodes) {
    node.groupIds.forEach((groupId, index) => {
      if (!groups.has(groupId)) groups.set(groupId, node.groupLabels[index] ?? groupId);
    });
    if (node.doctorId && !doctors.has(node.doctorId)) {
      doctors.set(node.doctorId, node.doctorLabel || node.doctorId);
    }
  }
  const byLabel = (a: GraphOption, b: GraphOption): number => a.label.localeCompare(b.label);
  return {
    groups: [...groups.entries()].map(([id, label]) => ({ id, label })).sort(byLabel),
    doctors: [...doctors.entries()].map(([id, label]) => ({ id, label })).sort(byLabel),
  };
}
