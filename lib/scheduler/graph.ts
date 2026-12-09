import type {
  ConflictEdge,
  ConflictGraph,
  ConflictReasonDetail,
  SchedulerInput,
  SlotDescriptor,
} from './types';

/** All period slots of the grid, in day-major order. */
export function buildSlots(days: readonly number[], periodsPerDay: number): SlotDescriptor[] {
  const slots: SlotDescriptor[] = [];
  days.forEach((day, dayIndex) => {
    for (let period = 0; period < periodsPerDay; period += 1) {
      slots.push({ slotIndex: dayIndex * periodsPerDay + period, day, period });
    }
  });
  return slots;
}

export function slotKey(day: number, period: number): string {
  return `${day}:${period}`;
}

/** Bitmask (bigint) of the occupied period slots of a start slot. */
export function occupiedMask(startSlotIndex: number, durationPeriods: number): bigint {
  let mask = 0n;
  for (let i = 0; i < durationPeriods; i += 1) {
    mask |= 1n << BigInt(startSlotIndex + i);
  }
  return mask;
}

/** True when two occupied ranges `[start, start+duration)` intersect. */
export function intervalsOverlap(
  aStart: number,
  aDuration: number,
  bStart: number,
  bDuration: number,
): boolean {
  return aStart < bStart + bDuration && bStart < aStart + aDuration;
}

/** Number of set bits in a slot-availability mask. */
export function popcountMask(mask: bigint): number {
  let remaining = mask;
  let count = 0;
  while (remaining !== 0n) {
    remaining &= remaining - 1n;
    count += 1;
  }
  return count;
}

function sortedStrings(values: Iterable<string>): string[] {
  return [...values].sort();
}

interface EdgeAccumulator {
  reasons: ConflictReasonDetail[];
  doctorIds: Set<string>;
  groupIds: Set<string>;
  studentIds: Set<string>;
  explicit: string[];
}

/**
 * Build the conflict graph: an edge links two sessions that share a
 * doctor, a student group, an individual student, or an explicit
 * conflict pair. Uses hash maps/sets keyed by doctor/group/student so
 * construction is roughly linear in the number of shared memberships.
 */
export function buildConflictGraph(input: SchedulerInput): ConflictGraph {
  const sessions = input.sessions;
  const indexById = new Map<string, number>();
  sessions.forEach((session, index) => {
    if (indexById.has(session.id)) {
      throw new Error(`duplicate session id: ${session.id}`);
    }
    indexById.set(session.id, index);
  });

  const accumulators = new Map<string, EdgeAccumulator>();
  const keyFor = (a: number, b: number): string => (a < b ? `${a}:${b}` : `${b}:${a}`);
  const accumulatorFor = (a: number, b: number): EdgeAccumulator => {
    const key = keyFor(a, b);
    let acc = accumulators.get(key);
    if (!acc) {
      acc = {
        reasons: [],
        doctorIds: new Set(),
        groupIds: new Set(),
        studentIds: new Set(),
        explicit: [],
      };
      accumulators.set(key, acc);
    }
    return acc;
  };

  const linkShared = (
    owners: Map<string, number[]>,
    register: (acc: EdgeAccumulator, ownerId: string) => void,
  ): void => {
    for (const [ownerId, members] of owners) {
      for (let i = 0; i < members.length; i += 1) {
        for (let j = i + 1; j < members.length; j += 1) {
          const a = members[i] as number;
          const b = members[j] as number;
          if (a === b) continue;
          register(accumulatorFor(a, b), ownerId);
        }
      }
    }
  };

  const byDoctor = new Map<string, number[]>();
  const byGroup = new Map<string, number[]>();
  const byStudent = new Map<string, number[]>();
  sessions.forEach((session, index) => {
    if (session.doctorId) {
      const list = byDoctor.get(session.doctorId) ?? [];
      list.push(index);
      byDoctor.set(session.doctorId, list);
    }
    for (const groupId of session.groupIds) {
      const list = byGroup.get(groupId) ?? [];
      list.push(index);
      byGroup.set(groupId, list);
    }
    for (const studentId of session.studentIds ?? []) {
      const list = byStudent.get(studentId) ?? [];
      list.push(index);
      byStudent.set(studentId, list);
    }
  });

  linkShared(byDoctor, (acc, doctorId) => {
    acc.doctorIds.add(doctorId);
  });
  linkShared(byGroup, (acc, groupId) => {
    acc.groupIds.add(groupId);
  });
  linkShared(byStudent, (acc, studentId) => {
    acc.studentIds.add(studentId);
  });

  for (const conflict of input.explicitConflicts ?? []) {
    const a = indexById.get(conflict.sessionAId);
    const b = indexById.get(conflict.sessionBId);
    if (a === undefined || b === undefined || a === b) continue;
    accumulatorFor(a, b).explicit.push(conflict.reason ?? '');
  }

  const edges: ConflictEdge[] = [];
  const neighborSets: Set<string>[] = sessions.map(() => new Set<string>());
  const sortedKeys = [...accumulators.keys()].sort((left, right) => {
    const [la, lb] = left.split(':').map(Number);
    const [ra, rb] = right.split(':').map(Number);
    return (la as number) - (ra as number) || (lb as number) - (rb as number);
  });

  for (const key of sortedKeys) {
    const acc = accumulators.get(key) as EdgeAccumulator;
    const [a, b] = key.split(':').map(Number) as [number, number];
    const reasons: ConflictReasonDetail[] = [];
    for (const doctorId of sortedStrings(acc.doctorIds)) {
      reasons.push({ kind: 'same_doctor', doctorId });
    }
    const sharedGroups = sortedStrings(acc.groupIds);
    if (sharedGroups.length > 0) reasons.push({ kind: 'same_group', groupIds: sharedGroups });
    const sharedStudents = sortedStrings(acc.studentIds);
    if (sharedStudents.length > 0) {
      reasons.push({ kind: 'shared_students', studentIds: sharedStudents });
    }
    for (const detail of acc.explicit) {
      reasons.push(detail ? { kind: 'explicit_conflict', detail } : { kind: 'explicit_conflict' });
    }
    const sessionA = sessions[a] as (typeof sessions)[number];
    const sessionB = sessions[b] as (typeof sessions)[number];
    edges.push({ sessionAId: sessionA.id, sessionBId: sessionB.id, reasons });
    (neighborSets[a] as Set<string>).add(sessionB.id);
    (neighborSets[b] as Set<string>).add(sessionA.id);
  }

  return {
    nodes: sessions.map((session, index) => ({
      sessionId: session.id,
      index,
      degree: (neighborSets[index] as Set<string>).size,
      neighborIds: sortedStrings(neighborSets[index] as Set<string>),
    })),
    edges,
  };
}

/** Connected components of the conflict graph, as session indices. */
export function graphComponents(graph: ConflictGraph, sessionCount: number): number[][] {
  const indexById = new Map<string, number>();
  for (const node of graph.nodes) indexById.set(node.sessionId, node.index);
  const adjacency: number[][] = Array.from({ length: sessionCount }, () => []);
  for (const node of graph.nodes) {
    for (const neighborId of node.neighborIds) {
      const neighborIndex = indexById.get(neighborId);
      if (neighborIndex !== undefined) (adjacency[node.index] as number[]).push(neighborIndex);
    }
  }

  const visited = new Array<boolean>(sessionCount).fill(false) as boolean[];
  const components: number[][] = [];
  for (let start = 0; start < sessionCount; start += 1) {
    if (visited[start]) continue;
    const component: number[] = [];
    const stack = [start];
    visited[start] = true;
    while (stack.length > 0) {
      const current = stack.pop() as number;
      component.push(current);
      for (const next of adjacency[current] as number[]) {
        if (!visited[next]) {
          visited[next] = true;
          stack.push(next);
        }
      }
    }
    component.sort((a, b) => a - b);
    components.push(component);
  }
  return components;
}
