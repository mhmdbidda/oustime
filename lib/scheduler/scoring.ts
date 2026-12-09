import { buildContext, occupiedPeriods, resolveSoftWeights, type SolverContext } from './context';
import { intervalsOverlap } from './graph';
import type {
  ConstraintViolation,
  PlacementInput,
  ScheduleValidationResult,
  SchedulerConstraint,
  SchedulerInput,
  SoftWeights,
} from './types';

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (degrees: number): number => (degrees * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}

interface ViolationDraft {
  constraintId?: string;
  kind: string;
  nature: 'hard' | 'soft';
  weight: number;
  penalty: number;
  code: string;
  params: Record<string, string | number>;
  sessionIds: string[];
}

interface EntityDayEntry {
  index: number;
  start: number;
}

function scopeMembers(
  ctx: SolverContext,
  scopeKind: 'doctor' | 'group' | 'student',
  scopeId: string,
): number[] {
  const members: number[] = [];
  ctx.sessions.forEach((session, index) => {
    const matches =
      scopeKind === 'doctor'
        ? session.doctorId === scopeId
        : scopeKind === 'group'
          ? session.groupIds.includes(scopeId)
          : (session.studentIds ?? []).includes(scopeId);
    if (matches) members.push(index);
  });
  return members;
}

function maxRunLength(occupied: ReadonlySet<number>): number {
  let longest = 0;
  let run = 0;
  let previous = -2;
  for (const period of [...occupied].sort((a, b) => a - b)) {
    run = period === previous + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = period;
  }
  return longest;
}

export interface EvaluationResult {
  score: number;
  violations: ConstraintViolation[];
}

/**
 * Evaluate slot assignments (and optional room assignments) against all
 * hard constraints and the weighted soft penalties. Hard violations have
 * penalty 0 and are reported separately; `score` sums soft penalties only.
 * When `roomBySession` is null, room checks and walking are skipped.
 */
export function evaluateAssignments(
  ctx: SolverContext,
  assignment: readonly (number | null)[],
  roomBySession: ReadonlyMap<number, string | null> | null,
  softWeights: SoftWeights,
): EvaluationResult {
  const drafts: ViolationDraft[] = [];
  const sessions = ctx.sessions;
  const sessionId = (index: number): string => sessions[index]?.id ?? String(index);
  const assignedIndexes: number[] = [];
  assignment.forEach((start, index) => {
    if (start !== null && start !== undefined) assignedIndexes.push(index);
  });

  // Hard: pairwise neighbor overlap.
  for (const index of assignedIndexes) {
    const start = assignment[index] as number;
    for (const neighbor of ctx.neighbors[index] ?? []) {
      if (neighbor <= index) continue;
      const neighborStart = assignment[neighbor];
      if (neighborStart === null || neighborStart === undefined) continue;
      if (
        intervalsOverlap(
          start,
          sessions[index]?.durationPeriods ?? 1,
          neighborStart,
          sessions[neighbor]?.durationPeriods ?? 1,
        )
      ) {
        drafts.push({
          kind: 'conflict_overlap',
          nature: 'hard',
          weight: 1,
          penalty: 0,
          code: 'neighbor_conflict',
          params: { sessionAId: sessionId(index), sessionBId: sessionId(neighbor) },
          sessionIds: [sessionId(index), sessionId(neighbor)],
        });
      }
    }
  }

  // Hard: static domain (fixed/locked, unavailability, overflow, ...).
  for (const index of assignedIndexes) {
    const start = assignment[index] as number;
    if ((ctx.staticDomainStarts[index] ?? []).includes(start)) continue;
    const reasons = ctx.staticBlockedReasons[index]?.[start] ?? [];
    const seenCodes = new Set<string>();
    for (const reason of reasons) {
      const key = `${reason.code}:${reason.constraintId ?? ''}`;
      if (seenCodes.has(key)) continue;
      seenCodes.add(key);
      drafts.push({
        constraintId: reason.constraintId,
        kind: 'slot_blocked',
        nature: 'hard',
        weight: 1,
        penalty: 0,
        code: reason.code,
        params: { sessionId: sessionId(index), ...reason.params },
        sessionIds: [sessionId(index)],
      });
    }
    if (reasons.length === 0) {
      drafts.push({
        kind: 'slot_blocked',
        nature: 'hard',
        weight: 1,
        penalty: 0,
        code: 'slot_outside_domain',
        params: { sessionId: sessionId(index) },
        sessionIds: [sessionId(index)],
      });
    }
  }

  // Hard/soft custom constraints.
  const constraints = ctx.input.constraints ?? [];
  const entityDayEntries = (indexes: readonly number[]): Map<string, EntityDayEntry[]> => {
    const byDay = new Map<string, EntityDayEntry[]>();
    for (const index of indexes) {
      const start = assignment[index];
      if (start === null || start === undefined) continue;
      const day = ctx.slots[start]?.day ?? -1;
      const key = String(day);
      const list = byDay.get(key) ?? [];
      list.push({ index, start });
      byDay.set(key, list);
    }
    return byDay;
  };

  const evaluateMaximum = (
    constraint: SchedulerConstraint & { nature: 'hard' | 'soft'; weight: number },
    scopeKind: 'doctor' | 'group',
    scopeId: string,
    metric: 'sessions' | 'hours' | 'consecutive',
    limit: number,
  ): void => {
    const members = scopeMembers(ctx, scopeKind, scopeId);
    for (const [dayKey, entries] of entityDayEntries(members)) {
      const day = Number(dayKey);
      let value = 0;
      let penalty = 0;
      if (metric === 'sessions') {
        value = entries.length;
        if (value > limit) penalty = (value - limit) * constraint.weight;
      } else if (metric === 'hours') {
        value = round3(
          entries.reduce(
            (sum, entry) =>
              sum + ((sessions[entry.index]?.durationPeriods ?? 1) * ctx.periodLengthMinutes) / 60,
            0,
          ),
        );
        if (value > limit + 1e-9) penalty = (value - limit) * constraint.weight;
      } else {
        const occupied = new Set<number>();
        for (const entry of entries) {
          for (const period of occupiedPeriods(
            entry.start,
            sessions[entry.index]?.durationPeriods ?? 1,
            ctx.periodsPerDay,
          )) {
            occupied.add(period);
          }
        }
        value = maxRunLength(occupied);
        if (value > limit) penalty = (value - limit) * constraint.weight;
      }
      if (value > limit) {
        drafts.push({
          constraintId: constraint.id,
          kind: constraint.kind,
          nature: constraint.nature,
          weight: constraint.weight,
          penalty: constraint.nature === 'soft' ? round3(penalty) : 0,
          code: constraint.kind,
          params: { scopeId, day, value, limit },
          sessionIds: entries.map((entry) => sessionId(entry.index)).sort(),
        });
      }
    }
  };

  const evaluateExamMaximum = (
    constraintId: string | undefined,
    nature: 'hard' | 'soft',
    weight: number,
    scopeKind: 'group' | 'student',
    scopeId: string,
    maxExams: number,
  ): void => {
    const members = scopeMembers(ctx, scopeKind, scopeId).filter(
      (index) => sessions[index]?.kind === 'exam' || ctx.input.mode === 'exam',
    );
    for (const [dayKey, entries] of entityDayEntries(members)) {
      if (entries.length > maxExams) {
        drafts.push({
          constraintId,
          kind: 'exam_max_per_day',
          nature,
          weight,
          penalty: nature === 'soft' ? round3((entries.length - maxExams) * weight) : 0,
          code: 'exam_max_per_day',
          params: { scopeId, day: Number(dayKey), value: entries.length, limit: maxExams },
          sessionIds: entries.map((entry) => sessionId(entry.index)).sort(),
        });
      }
    }
  };

  const evaluateExamGap = (
    constraintId: string | undefined,
    nature: 'hard' | 'soft',
    weight: number,
    scopeKind: 'group' | 'student',
    scopeId: string,
    minGapSlots: number,
  ): void => {
    const members = scopeMembers(ctx, scopeKind, scopeId)
      .filter((index) => sessions[index]?.kind === 'exam' || ctx.input.mode === 'exam')
      .filter((index) => assignment[index] !== null && assignment[index] !== undefined)
      .sort((a, b) => (assignment[a] as number) - (assignment[b] as number));
    for (let i = 0; i < members.length; i += 1) {
      for (let j = i + 1; j < members.length; j += 1) {
        const a = members[i] as number;
        const b = members[j] as number;
        const aStart = assignment[a] as number;
        const bStart = assignment[b] as number;
        const aEnd = aStart + (sessions[a]?.durationPeriods ?? 1);
        const gap = bStart - aEnd;
        if (gap < minGapSlots) {
          const shortage = minGapSlots - gap;
          drafts.push({
            constraintId,
            kind: 'exam_min_gap_slots',
            nature,
            weight,
            penalty: nature === 'soft' ? round3(shortage * weight) : 0,
            code: 'exam_min_gap_slots',
            params: {
              scopeId,
              minGapSlots,
              gapSlots: Math.max(gap, 0),
              sessionAId: sessionId(a),
              sessionBId: sessionId(b),
            },
            sessionIds: [sessionId(a), sessionId(b)],
          });
        }
      }
    }
  };

  for (const constraint of constraints) {
    if (constraint.kind === 'doctor_unavailable' || constraint.kind === 'room_unavailable') {
      continue; // covered by static domains / room checks
    }
    if (constraint.kind === 'max_sessions_per_day') {
      evaluateMaximum(
        constraint,
        constraint.scope,
        constraint.scopeId,
        'sessions',
        constraint.maxSessions,
      );
    } else if (constraint.kind === 'max_hours_per_day') {
      evaluateMaximum(constraint, 'doctor', constraint.doctorId, 'hours', constraint.maxHours);
    } else if (constraint.kind === 'max_consecutive_periods') {
      evaluateMaximum(
        constraint,
        constraint.scope,
        constraint.scopeId,
        'consecutive',
        constraint.maxConsecutive,
      );
    } else if (constraint.kind === 'preferred_days') {
      const members = scopeMembers(ctx, constraint.scope, constraint.scopeId);
      const violating = members.filter((index) => {
        const start = assignment[index];
        if (start === null || start === undefined) return false;
        const day = ctx.slots[start]?.day;
        return day !== undefined && !constraint.days.includes(day);
      });
      if (violating.length > 0) {
        drafts.push({
          constraintId: constraint.id,
          kind: constraint.kind,
          nature: constraint.nature,
          weight: constraint.weight,
          penalty: constraint.nature === 'soft' ? round3(violating.length * constraint.weight) : 0,
          code: 'preferred_days_violated',
          params: { scopeId: constraint.scopeId, count: violating.length },
          sessionIds: violating.map(sessionId).sort(),
        });
      }
    } else if (constraint.kind === 'avoid_late_slots') {
      const members = scopeMembers(ctx, constraint.scope, constraint.scopeId);
      const violating: number[] = [];
      let excessPeriods = 0;
      for (const index of members) {
        const start = assignment[index];
        if (start === null || start === undefined) continue;
        const late = occupiedPeriods(
          start,
          sessions[index]?.durationPeriods ?? 1,
          ctx.periodsPerDay,
        ).filter((period) => period > constraint.periodAfter).length;
        if (late > 0) {
          violating.push(index);
          excessPeriods += late;
        }
      }
      if (violating.length > 0) {
        drafts.push({
          constraintId: constraint.id,
          kind: constraint.kind,
          nature: constraint.nature,
          weight: constraint.weight,
          penalty: constraint.nature === 'soft' ? round3(excessPeriods * constraint.weight) : 0,
          code: 'avoid_late_slots_violated',
          params: {
            scopeId: constraint.scopeId,
            periodAfter: constraint.periodAfter,
            excessPeriods,
          },
          sessionIds: violating.map(sessionId).sort(),
        });
      }
    } else if (constraint.kind === 'exam_max_per_day') {
      evaluateExamMaximum(
        constraint.id,
        constraint.nature,
        constraint.weight,
        constraint.scope,
        constraint.scopeId,
        constraint.maxExams,
      );
    } else if (constraint.kind === 'exam_min_gap_slots') {
      evaluateExamGap(
        constraint.id,
        constraint.nature,
        constraint.weight,
        constraint.scope,
        constraint.scopeId,
        constraint.minGapSlots,
      );
    }
  }

  if (
    ctx.input.examConfig?.maxExamsPerDay !== undefined ||
    ctx.input.examConfig?.minGapSlots !== undefined
  ) {
    const scopes = new Set<string>();
    for (const session of sessions) {
      for (const groupId of session.groupIds) scopes.add(`group:${groupId}`);
      for (const studentId of session.studentIds ?? []) scopes.add(`student:${studentId}`);
    }
    for (const scope of [...scopes].sort()) {
      const [kind, ...rest] = scope.split(':') as ['group' | 'student', string];
      const scopeId = rest.join(':');
      if (ctx.input.examConfig.maxExamsPerDay !== undefined) {
        evaluateExamMaximum(
          undefined,
          'hard',
          1,
          kind,
          scopeId,
          ctx.input.examConfig.maxExamsPerDay,
        );
      }
      if (ctx.input.examConfig.minGapSlots !== undefined) {
        evaluateExamGap(undefined, 'hard', 1, kind, scopeId, ctx.input.examConfig.minGapSlots);
      }
    }
  }

  // Built-in soft: gaps, walking, doctor overload (doctor/group days).
  const doctorDays = new Map<string, EntityDayEntry[]>();
  const groupDays = new Map<string, EntityDayEntry[]>();
  const addToDayMap = (
    map: Map<string, EntityDayEntry[]>,
    key: string,
    entry: EntityDayEntry,
  ): void => {
    const list = map.get(key) ?? [];
    list.push(entry);
    map.set(key, list);
  };
  for (const index of assignedIndexes) {
    const start = assignment[index] as number;
    const slot = ctx.slots[start];
    if (!slot) continue;
    const session = sessions[index];
    if (!session) continue;
    if (session.doctorId) {
      addToDayMap(doctorDays, `${session.doctorId}|${slot.day}`, { index, start });
    }
    for (const groupId of session.groupIds) {
      addToDayMap(groupDays, `${groupId}|${slot.day}`, { index, start });
    }
  }

  const evaluateEntityDays = (
    kind: 'doctor' | 'group',
    dayMap: Map<string, EntityDayEntry[]>,
  ): void => {
    for (const key of [...dayMap.keys()].sort()) {
      const entries = dayMap.get(key) as EntityDayEntry[];
      const [entityId = '', dayString = '0'] = key.split('|');
      const occupied = new Set<number>();
      for (const entry of entries) {
        for (const period of occupiedPeriods(
          entry.start,
          sessions[entry.index]?.durationPeriods ?? 1,
          ctx.periodsPerDay,
        )) {
          occupied.add(period);
        }
      }
      const sortedPeriods = [...occupied].sort((a, b) => a - b);
      const first = sortedPeriods[0] ?? 0;
      const last = sortedPeriods[sortedPeriods.length - 1] ?? first;
      const idle = Math.max(0, last - first + 1 - occupied.size);
      if (idle > 0 && softWeights.gapPerIdlePeriod !== 0) {
        drafts.push({
          kind: `${kind}_gap`,
          nature: 'soft',
          weight: softWeights.gapPerIdlePeriod,
          penalty: round3(idle * softWeights.gapPerIdlePeriod),
          code: 'idle_gap',
          params: { entityId, day: Number(dayString), idlePeriods: idle },
          sessionIds: entries.map((entry) => sessionId(entry.index)).sort(),
        });
      }

      if (roomBySession && entries.length > 1) {
        const ordered = [...entries].sort((a, b) => a.start - b.start || a.index - b.index);
        let totalPenalty = 0;
        let changes = 0;
        let totalDistance = 0;
        for (let i = 1; i < ordered.length; i += 1) {
          const previous = ordered[i - 1] as EntityDayEntry;
          const current = ordered[i] as EntityDayEntry;
          const previousRoomId = roomBySession.get(previous.index);
          const currentRoomId = roomBySession.get(current.index);
          if (!previousRoomId || !currentRoomId) continue;
          const previousBuilding = ctx.roomById.get(previousRoomId)?.buildingId ?? null;
          const currentBuilding = ctx.roomById.get(currentRoomId)?.buildingId ?? null;
          if (!previousBuilding || !currentBuilding || previousBuilding === currentBuilding) {
            continue;
          }
          changes += 1;
          const previousCoords = ctx.buildingById.get(previousBuilding);
          const currentCoords = ctx.buildingById.get(currentBuilding);
          if (
            previousCoords &&
            currentCoords &&
            typeof previousCoords.latitude === 'number' &&
            typeof previousCoords.longitude === 'number' &&
            typeof currentCoords.latitude === 'number' &&
            typeof currentCoords.longitude === 'number'
          ) {
            const distance = haversineKm(
              previousCoords.latitude,
              previousCoords.longitude,
              currentCoords.latitude,
              currentCoords.longitude,
            );
            totalDistance += distance;
            totalPenalty += distance * softWeights.buildingWalkPerKm;
          } else {
            totalPenalty += softWeights.buildingChangeFlat;
          }
        }
        if (changes > 0 && totalPenalty > 0) {
          drafts.push({
            kind: 'building_walk',
            nature: 'soft',
            weight: softWeights.buildingWalkPerKm,
            penalty: round3(totalPenalty),
            code: 'building_change',
            params: {
              entityId,
              day: Number(dayString),
              buildingChanges: changes,
              distanceKm: round3(totalDistance),
            },
            sessionIds: entries.map((entry) => sessionId(entry.index)).sort(),
          });
        }
      }
    }
  };
  evaluateEntityDays('doctor', doctorDays);
  evaluateEntityDays('group', groupDays);

  // Built-in soft: late periods per session.
  if (softWeights.latePerPeriod !== 0) {
    for (const index of assignedIndexes) {
      const start = assignment[index] as number;
      const latePeriods = occupiedPeriods(
        start,
        sessions[index]?.durationPeriods ?? 1,
        ctx.periodsPerDay,
      ).filter((period) => period > softWeights.latePeriodThreshold).length;
      if (latePeriods > 0) {
        drafts.push({
          kind: 'late_slot',
          nature: 'soft',
          weight: softWeights.latePerPeriod,
          penalty: round3(latePeriods * softWeights.latePerPeriod),
          code: 'late_periods',
          params: {
            sessionId: sessionId(index),
            latePeriods,
            latePeriodThreshold: softWeights.latePeriodThreshold,
          },
          sessionIds: [sessionId(index)],
        });
      }
    }
  }

  // Built-in soft: doctor overload against soft daily targets.
  for (const [key, entries] of [...doctorDays.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const [doctorId = '', dayString = '0'] = key.split('|');
    const doctor = ctx.doctorById.get(doctorId);
    if (!doctor) continue;
    const dayEntries = entries as EntityDayEntry[];
    if (doctor.maxHoursPerDay !== null && doctor.maxHoursPerDay !== undefined) {
      const hours = round3(
        dayEntries.reduce(
          (sum, entry) =>
            sum + ((sessions[entry.index]?.durationPeriods ?? 1) * ctx.periodLengthMinutes) / 60,
          0,
        ),
      );
      if (hours > doctor.maxHoursPerDay + 1e-9 && softWeights.doctorOverloadPerHour !== 0) {
        drafts.push({
          kind: 'doctor_overload',
          nature: 'soft',
          weight: softWeights.doctorOverloadPerHour,
          penalty: round3((hours - doctor.maxHoursPerDay) * softWeights.doctorOverloadPerHour),
          code: 'doctor_hours_exceeded',
          params: {
            doctorId,
            day: Number(dayString),
            actualHours: hours,
            maxHoursPerDay: doctor.maxHoursPerDay,
          },
          sessionIds: dayEntries.map((entry) => sessionId(entry.index)).sort(),
        });
      }
    }
    if (
      doctor.maxSessionsPerDay !== null &&
      doctor.maxSessionsPerDay !== undefined &&
      dayEntries.length > doctor.maxSessionsPerDay &&
      softWeights.doctorOverloadPerSession !== 0
    ) {
      drafts.push({
        kind: 'doctor_overload',
        nature: 'soft',
        weight: softWeights.doctorOverloadPerSession,
        penalty: round3(
          (dayEntries.length - doctor.maxSessionsPerDay) * softWeights.doctorOverloadPerSession,
        ),
        code: 'doctor_sessions_exceeded',
        params: {
          doctorId,
          day: Number(dayString),
          actualSessions: dayEntries.length,
          maxSessionsPerDay: doctor.maxSessionsPerDay,
        },
        sessionIds: dayEntries.map((entry) => sessionId(entry.index)).sort(),
      });
    }
  }

  // Built-in soft: several exams for one group/student on the same day.
  if (ctx.input.mode === 'exam') {
    const examIndexes = assignedIndexes.filter(
      (index) => sessions[index]?.kind === 'exam' || ctx.input.mode === 'exam',
    );
    const groupExamDays = new Map<string, EntityDayEntry[]>();
    const studentExamDays = new Map<string, EntityDayEntry[]>();
    for (const index of examIndexes) {
      const start = assignment[index] as number;
      const day = ctx.slots[start]?.day ?? -1;
      const session = sessions[index];
      if (!session) continue;
      for (const groupId of session.groupIds) {
        addToDayMap(groupExamDays, `${groupId}|${day}`, { index, start });
      }
      for (const studentId of session.studentIds ?? []) {
        addToDayMap(studentExamDays, `${studentId}|${day}`, { index, start });
      }
    }
    const emitSameDay = (
      kind: string,
      weight: number,
      dayMap: Map<string, EntityDayEntry[]>,
    ): void => {
      if (weight === 0) return;
      for (const key of [...dayMap.keys()].sort()) {
        const entries = dayMap.get(key) as EntityDayEntry[];
        if (entries.length < 2) continue;
        const [entityId = '', dayString = '0'] = key.split('|');
        drafts.push({
          kind,
          nature: 'soft',
          weight,
          penalty: round3((entries.length - 1) * weight),
          code: 'exams_same_day',
          params: { entityId, day: Number(dayString), examCount: entries.length },
          sessionIds: entries.map((entry) => sessionId(entry.index)).sort(),
        });
      }
    };
    emitSameDay('exam_same_day', softWeights.examSameDayGroup, groupExamDays);
    emitSameDay('exam_same_day', softWeights.examSameDayStudent, studentExamDays);
  }

  // Hard: room suitability and double booking (when rooms are evaluated).
  if (roomBySession) {
    const roomOccupancy = new Map<string, { index: number; start: number }[]>();
    for (const index of assignedIndexes) {
      const roomId = roomBySession.get(index);
      if (roomId === null || roomId === undefined) continue;
      const room = ctx.roomById.get(roomId);
      const session = sessions[index];
      const start = assignment[index] as number;
      const slot = ctx.slots[start];
      if (!room || !session || !slot) {
        drafts.push({
          kind: 'room_unsuitable',
          nature: 'hard',
          weight: 1,
          penalty: 0,
          code: 'unknown_room',
          params: { sessionId: sessionId(index), roomId },
          sessionIds: [sessionId(index)],
        });
        continue;
      }
      if (room.active === false) {
        drafts.push({
          kind: 'room_unsuitable',
          nature: 'hard',
          weight: 1,
          penalty: 0,
          code: 'room_inactive',
          params: { sessionId: sessionId(index), roomId },
          sessionIds: [sessionId(index)],
        });
      }
      const requiredType = ctx.effectiveRoomType[index];
      if (requiredType && room.type !== requiredType) {
        drafts.push({
          kind: 'room_unsuitable',
          nature: 'hard',
          weight: 1,
          penalty: 0,
          code: 'room_type_mismatch',
          params: {
            sessionId: sessionId(index),
            roomId,
            requiredRoomType: requiredType,
            actualRoomType: room.type,
          },
          sessionIds: [sessionId(index)],
        });
      }
      if (
        session.expectedStudents !== null &&
        session.expectedStudents !== undefined &&
        room.capacity < session.expectedStudents
      ) {
        drafts.push({
          kind: 'room_unsuitable',
          nature: 'hard',
          weight: 1,
          penalty: 0,
          code: 'room_capacity_exceeded',
          params: {
            sessionId: sessionId(index),
            roomId,
            capacity: room.capacity,
            expectedStudents: session.expectedStudents,
          },
          sessionIds: [sessionId(index)],
        });
      }
      const occupied = occupiedPeriods(start, session.durationPeriods, ctx.periodsPerDay);
      let roomBlocked = false;
      for (const block of ctx.input.roomUnavailability ?? []) {
        if (
          block.ownerId === roomId &&
          block.day === slot.day &&
          (block.periodStart === undefined ||
            occupied.some(
              (period) =>
                period >= (block.periodStart as number) && period <= (block.periodEnd as number),
            ))
        ) {
          roomBlocked = true;
          break;
        }
      }
      if (!roomBlocked) {
        for (const constraint of constraints) {
          if (
            constraint.kind === 'room_unavailable' &&
            constraint.roomId === roomId &&
            constraint.day === slot.day &&
            (constraint.periodStart === undefined ||
              occupied.some(
                (period) =>
                  period >= (constraint.periodStart as number) &&
                  period <= (constraint.periodEnd as number),
              ))
          ) {
            roomBlocked = true;
            break;
          }
        }
      }
      if (roomBlocked) {
        drafts.push({
          kind: 'room_unsuitable',
          nature: 'hard',
          weight: 1,
          penalty: 0,
          code: 'room_unavailable',
          params: { sessionId: sessionId(index), roomId, day: slot.day },
          sessionIds: [sessionId(index)],
        });
      }
      const list = roomOccupancy.get(roomId) ?? [];
      list.push({ index, start });
      roomOccupancy.set(roomId, list);
    }

    for (const roomId of [...roomOccupancy.keys()].sort()) {
      const entries = roomOccupancy.get(roomId) as { index: number; start: number }[];
      const ordered = [...entries].sort((a, b) => a.start - b.start || a.index - b.index);
      for (let i = 0; i < ordered.length; i += 1) {
        for (let j = i + 1; j < ordered.length; j += 1) {
          const a = ordered[i] as { index: number; start: number };
          const b = ordered[j] as { index: number; start: number };
          if (
            intervalsOverlap(
              a.start,
              sessions[a.index]?.durationPeriods ?? 1,
              b.start,
              sessions[b.index]?.durationPeriods ?? 1,
            )
          ) {
            drafts.push({
              kind: 'room_conflict',
              nature: 'hard',
              weight: 1,
              penalty: 0,
              code: 'room_double_booked',
              params: { roomId, sessionAId: sessionId(a.index), sessionBId: sessionId(b.index) },
              sessionIds: [sessionId(a.index), sessionId(b.index)],
            });
          }
        }
      }
    }
  }

  const violations: ConstraintViolation[] = drafts.map((draft, position) => ({
    id: `v${position + 1}`,
    ...draft,
  }));
  const score = round3(
    violations
      .filter((violation) => violation.nature === 'soft')
      .reduce((sum, v) => sum + v.penalty, 0),
  );
  return { score, violations };
}

/** Validate a hand-made placement list (manual edits, Phase 5) against an input. */
export function validateSchedule(
  input: SchedulerInput,
  placements: readonly PlacementInput[],
  options?: { softWeights?: Partial<SoftWeights> },
): ScheduleValidationResult {
  const ctx = buildContext(input);
  const softWeights = resolveSoftWeights(options?.softWeights, input.periodsPerDay);
  const assignment: (number | null)[] = new Array<number | null>(ctx.sessions.length).fill(null);
  const roomBySession = new Map<number, string | null>();
  const drafts: ConstraintViolation[] = [];
  let counter = 0;
  const extra = (
    code: string,
    params: Record<string, string | number>,
    sessionId: string,
  ): void => {
    counter += 1;
    drafts.push({
      id: `vx${counter}`,
      kind: 'invalid_placement',
      nature: 'hard',
      weight: 1,
      penalty: 0,
      code,
      params,
      sessionIds: [sessionId],
    });
  };

  const seen = new Set<string>();
  for (const placement of placements) {
    const index = ctx.sessionIndexById.get(placement.sessionId);
    if (index === undefined) {
      extra('unknown_session', { sessionId: placement.sessionId }, placement.sessionId);
      continue;
    }
    if (seen.has(placement.sessionId)) {
      extra('duplicate_placement', { sessionId: placement.sessionId }, placement.sessionId);
      continue;
    }
    seen.add(placement.sessionId);
    const slotIndex = ctx.slotIndexByKey.get(`${placement.day}:${placement.period}`);
    if (slotIndex === undefined) {
      extra(
        'invalid_slot',
        { sessionId: placement.sessionId, day: placement.day, period: placement.period },
        placement.sessionId,
      );
      continue;
    }
    assignment[index] = slotIndex;
    roomBySession.set(index, placement.roomId ?? null);
  }

  const evaluation = evaluateAssignments(
    ctx,
    assignment,
    placements.some((placement) => placement.roomId !== undefined) ? roomBySession : null,
    softWeights,
  );
  const violations = [...drafts, ...evaluation.violations];
  const hardViolations = violations.filter((violation) => violation.nature === 'hard');
  const softViolations = violations.filter((violation) => violation.nature === 'soft');
  return {
    valid: hardViolations.length === 0,
    score: evaluation.score,
    violations,
    hardViolations,
    softViolations,
  };
}
