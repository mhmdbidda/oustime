import { describe, expect, it } from 'vitest';
import {
  BinaryHeap,
  buildConflictGraph,
  buildSlots,
  createRng,
  graphComponents,
  intervalsOverlap,
  occupiedMask,
  popcountMask,
  type SchedulerInput,
  type SchedulerSessionInput,
} from '@/lib/scheduler';

function session(
  id: string,
  overrides: Partial<SchedulerSessionInput> = {},
): SchedulerSessionInput {
  return {
    id,
    groupIds: [],
    kind: 'lecture',
    durationPeriods: 1,
    locked: false,
    ...overrides,
  };
}

function inputWith(
  sessions: SchedulerSessionInput[],
  extra: Partial<SchedulerInput> = {},
): SchedulerInput {
  return {
    mode: 'timetable',
    days: [0, 1],
    periodsPerDay: 3,
    sessions,
    ...extra,
  };
}

describe('BinaryHeap', () => {
  it('pops in priority order', () => {
    const heap = new BinaryHeap<number>((a, b) => b - a);
    for (const value of [3, 1, 4, 1, 5, 9, 2, 6]) heap.push(value);
    const popped: number[] = [];
    while (heap.size > 0) popped.push(heap.pop() as number);
    expect(popped).toEqual([9, 6, 5, 4, 3, 2, 1, 1]);
    expect(heap.pop()).toBeUndefined();
  });
});

describe('createRng', () => {
  it('is deterministic for the same seed', () => {
    const first = createRng(42);
    const second = createRng(42);
    const sequence = Array.from({ length: 8 }, () => first.next());
    const repeated = Array.from({ length: 8 }, () => second.next());
    expect(repeated).toEqual(sequence);
    expect(sequence.every((value) => value >= 0 && value < 1)).toBe(true);
  });

  it('produces different streams for different seeds', () => {
    expect(createRng(1).next()).not.toBe(createRng(2).next());
  });
});

describe('slot helpers', () => {
  it('builds day-major slots', () => {
    expect(buildSlots([0, 2], 2)).toEqual([
      { slotIndex: 0, day: 0, period: 0 },
      { slotIndex: 1, day: 0, period: 1 },
      { slotIndex: 2, day: 2, period: 0 },
      { slotIndex: 3, day: 2, period: 1 },
    ]);
  });

  it('computes occupied masks and popcounts', () => {
    expect(popcountMask(occupiedMask(2, 3))).toBe(3);
    expect(popcountMask(occupiedMask(0, 1))).toBe(1);
    expect(intervalsOverlap(2, 2, 4, 1)).toBe(false);
    expect(intervalsOverlap(2, 2, 3, 1)).toBe(true);
    expect(intervalsOverlap(2, 2, 0, 2)).toBe(false);
  });
});

describe('buildConflictGraph', () => {
  it('links same-doctor, same-group, shared-student, and explicit conflicts', () => {
    const input = inputWith(
      [
        session('a', { doctorId: 'd1', groupIds: ['g1'], studentIds: ['s1'] }),
        session('b', { doctorId: 'd1', groupIds: ['g2'] }),
        session('c', { doctorId: 'd2', groupIds: ['g1'], studentIds: ['s1', 's2'] }),
        session('d', { doctorId: 'd3', groupIds: ['g3'] }),
      ],
      {
        explicitConflicts: [{ sessionAId: 'a', sessionBId: 'd', reason: 'shared equipment' }],
      },
    );

    const graph = buildConflictGraph(input);
    const edgeKinds = new Map(
      graph.edges.map((edge) => [
        `${edge.sessionAId}:${edge.sessionBId}`,
        edge.reasons.map((r) => r.kind),
      ]),
    );
    expect(edgeKinds.get('a:b')).toEqual(['same_doctor']);
    expect(edgeKinds.get('a:c')).toEqual(expect.arrayContaining(['same_group', 'shared_students']));
    expect(edgeKinds.get('a:d')).toEqual(['explicit_conflict']);
    expect(graph.edges.some((edge) => edge.sessionAId === 'b' && edge.sessionBId === 'c')).toBe(
      false,
    );
    expect(graph.edges.some((edge) => edge.sessionAId === 'b' && edge.sessionBId === 'd')).toBe(
      false,
    );

    const nodeA = graph.nodes.find((node) => node.sessionId === 'a');
    expect(nodeA?.degree).toBe(3);
    expect(nodeA?.neighborIds.sort()).toEqual(['b', 'c', 'd']);
  });

  it('throws on duplicate session ids', () => {
    expect(() => buildConflictGraph(inputWith([session('x'), session('x')]))).toThrow(
      'duplicate session id',
    );
  });

  it('finds connected components', () => {
    const input = inputWith([
      session('a', { groupIds: ['g1'] }),
      session('b', { groupIds: ['g1'] }),
      session('c', { doctorId: 'd1' }),
      session('d', { doctorId: 'd1' }),
      session('e'),
    ]);
    const components = graphComponents(buildConflictGraph(input), input.sessions.length).map(
      (component) => component.map((index) => input.sessions[index]?.id),
    );
    expect(components).toEqual([['a', 'b'], ['c', 'd'], ['e']]);
  });
});
