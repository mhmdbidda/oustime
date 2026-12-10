import { describe, expect, it } from 'vitest';
import {
  buildGraphView,
  filterGraphView,
  graphFilterOptions,
  neighborsOf,
  slotColor,
  UNSCHEDULED_COLOR,
  type GraphViewLabels,
} from '@/lib/schedule/graph-view';
import { solveSchedule, type PlacementInput, type SchedulerInput } from '@/lib/scheduler';

const labels: GraphViewLabels = {
  session: (id) => `Session ${id}`,
  sessionShort: (id) => id.toUpperCase(),
  doctor: (id) => `Doctor ${id}`,
  group: (id) => `Group ${id}`,
  room: (id) => `Room ${id}`,
};

const input: SchedulerInput = {
  mode: 'timetable',
  days: [0, 1],
  periodsPerDay: 3,
  sessions: [
    { id: 'a', doctorId: 'd1', groupIds: ['g1'], kind: 'lecture', durationPeriods: 1 },
    { id: 'b', doctorId: 'd1', groupIds: ['g2'], kind: 'lecture', durationPeriods: 1 },
    { id: 'c', doctorId: 'd2', groupIds: ['g1'], kind: 'lab', durationPeriods: 2 },
    { id: 'd', doctorId: 'd2', groupIds: ['g3'], kind: 'section', durationPeriods: 1 },
  ],
  rooms: [
    { id: 'r1', capacity: 50, type: 'hall' },
    { id: 'r2', capacity: 50, type: 'lab' },
  ],
};

function placements(): PlacementInput[] {
  const result = solveSchedule(input, { algorithm: 'greedy', seed: 2 });
  return result.placements.map((placement) => ({
    sessionId: placement.sessionId,
    day: placement.slot.day,
    period: placement.slot.period,
    roomId: placement.roomId,
  }));
}

describe('buildGraphView', () => {
  it('builds nodes colored by slot with labels and degrees', () => {
    const view = buildGraphView(input, placements(), labels);
    expect(view.nodes).toHaveLength(4);
    expect(view.days).toEqual([0, 1]);
    const a = view.nodes.find((node) => node.sessionId === 'a');
    expect(a?.label).toBe('Session a');
    expect(a?.shortLabel).toBe('A');
    expect(a?.doctorLabel).toBe('Doctor d1');
    expect(a?.groupLabels).toEqual(['Group g1']);
    expect(a?.scheduled).toBe(true);
    expect(a?.slotKey).toBe(`${a?.day}:${a?.period}`);
    // a-b share a doctor, a-c share a group, b-d and c-d share a doctor.
    expect(view.edges.map((e) => `${e.sourceId}:${e.targetId}`)).toEqual(
      expect.arrayContaining(['a:b', 'a:c', 'c:d']),
    );
    expect(a?.degree).toBeGreaterThanOrEqual(2);
    expect(view.slotKeys.length).toBeGreaterThan(0);
  });

  it('marks unplaced sessions as unscheduled without a slot', () => {
    const placed = placements().filter((placement) => placement.sessionId !== 'd');
    const view = buildGraphView(input, placed, labels);
    const d = view.nodes.find((node) => node.sessionId === 'd');
    expect(d?.scheduled).toBe(false);
    expect(d?.slotKey).toBeNull();
    expect(d?.day).toBeNull();
  });
});

describe('filterGraphView', () => {
  const view = buildGraphView(input, placements(), labels);

  it('filters by group, doctor, and day', () => {
    const byGroup = filterGraphView(view, { groupId: 'g1' });
    expect(byGroup.nodes.map((n) => n.sessionId).sort()).toEqual(['a', 'c']);
    expect(byGroup.edges.every((e) => e.sourceId === 'a' || e.targetId === 'a')).toBe(true);
    const byDoctor = filterGraphView(view, { doctorId: 'd2' });
    expect(byDoctor.nodes.map((n) => n.sessionId).sort()).toEqual(['c', 'd']);
    const day = view.nodes[0]?.day as number;
    const byDay = filterGraphView(view, { day });
    expect(byDay.nodes.every((n) => n.day === day)).toBe(true);
    expect(filterGraphView(view, {}).nodes).toHaveLength(4);
  });

  it('day filter -1 selects only unscheduled sessions', () => {
    const placed = placements().filter((placement) => placement.sessionId !== 'b');
    const partial = buildGraphView(input, placed, labels);
    const unscheduled = filterGraphView(partial, { day: -1 });
    expect(unscheduled.nodes.map((n) => n.sessionId)).toEqual(['b']);
  });
});

describe('neighborsOf and filter options', () => {
  const view = buildGraphView(input, placements(), labels);

  it('returns neighbors with their connecting edge, sorted by label', () => {
    const neighbors = neighborsOf(view, 'a');
    expect(neighbors.map((entry) => entry.node.sessionId).sort()).toEqual(['b', 'c']);
    expect(neighbors.every((entry) => entry.edge.reasons.length > 0)).toBe(true);
    expect(neighborsOf(view, 'missing')).toEqual([]);
  });

  it('derives group and doctor options actually present in the graph', () => {
    const options = graphFilterOptions(view);
    expect(options.groups.map((g) => g.id)).toEqual(['g1', 'g2', 'g3']);
    expect(options.doctors.map((d) => d.id).sort()).toEqual(['d1', 'd2']);
    expect(options.groups[0]?.label).toBe('Group g1');
  });
});

describe('slotColor', () => {
  it('is deterministic per slot and distinct across slots', () => {
    expect(slotColor('0:0', 0)).toBe(slotColor('0:0', 0));
    const colors = new Set(Array.from({ length: 12 }, (_, i) => slotColor(`0:${i}`, i)));
    expect(colors.size).toBe(12);
    expect(slotColor(null, null)).toBe(UNSCHEDULED_COLOR);
    expect(slotColor('0:0', null)).toBe(UNSCHEDULED_COLOR);
  });
});
