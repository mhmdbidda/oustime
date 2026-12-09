/**
 * Plain input/output types for the scheduling engine.
 *
 * These types are deliberately independent of database rows: Phase 4 maps
 * Supabase rows into {@link SchedulerInput} and maps {@link ScheduleResult}
 * back to `schedule_entries`. Nothing in `lib/scheduler` may import UI or
 * database code, so the engine can run in a Web Worker or on the server.
 *
 * Slot model: a "color" is one period slot. A start slot is identified by
 * `{ day, period }` where `day` is an entry of `input.days` (a weekday such
 * as 0..6 in timetable mode, or a day offset 0..n in exam mode) and `period`
 * is 0-based within the day. Internally slots are flattened to
 * `dayIndex * periodsPerDay + period`, which keeps occupied ranges of a
 * multi-period session contiguous.
 */

export type SchedulerMode = 'timetable' | 'exam';

export type AlgorithmId = 'greedy' | 'dsatur' | 'backtracking' | 'auto';

/** An algorithm that actually ran (never `'auto'`). */
export type ResolvedAlgorithm = Exclude<AlgorithmId, 'auto'>;

export type SessionKind = 'lecture' | 'lab' | 'section' | 'exam';

export type RoomType = 'hall' | 'lab' | 'seminar' | 'online';

export type ConstraintNature = 'hard' | 'soft';

/** A single period cell of the timetable/exam grid. */
export interface SlotDescriptor {
  /** Flattened index: `dayIndex * periodsPerDay + period`. */
  slotIndex: number;
  /** Entry of `days` (weekday 0..6 in timetable mode, day offset in exam mode). */
  day: number;
  /** 0-based period within the day. */
  period: number;
}

export interface FixedSlot {
  day: number;
  period: number;
}

/** A previously chosen placement that a locked session must keep. */
export interface LockedSlot extends FixedSlot {
  roomId?: string | null;
}

export interface SchedulerSessionInput {
  id: string;
  courseId?: string | null;
  doctorId?: string | null;
  /** Student groups attending. Shared groups create conflict edges. */
  groupIds: readonly string[];
  /** Individual student ids (anonymized). Shared students create edges. */
  studentIds?: readonly string[];
  kind: SessionKind;
  /** Number of consecutive periods occupied (>= 1). */
  durationPeriods: number;
  expectedStudents?: number | null;
  /**
   * Required room type. When omitted, `kind: 'lab'` implies `'lab'`
   * (lab-only rooms are a hard constraint); other kinds accept any type.
   */
  requiredRoomType?: RoomType | null;
  /** Must be placed at this start slot. */
  fixedSlot?: FixedSlot | null;
  /**
   * Already placed; the engine must keep this slot (and room, if given).
   * Implies locked even when `locked` is false. A session with
   * `locked: true` but neither `lockedSlot` nor `fixedSlot` cannot be
   * placed and is reported unscheduled (`locked_without_placement`).
   */
  lockedSlot?: LockedSlot | null;
  locked?: boolean;
}

export interface SchedulerDoctorInput {
  id: string;
  /**
   * Soft daily targets. Exceeding them adds soft `doctor_overload`
   * penalties; encode a hard limit as an explicit `max_hours_per_day` /
   * `max_sessions_per_day` constraint instead.
   */
  maxHoursPerDay?: number | null;
  maxSessionsPerDay?: number | null;
  preferredDays?: readonly number[];
}

export interface SchedulerGroupInput {
  id: string;
  size?: number | null;
}

export interface SchedulerRoomInput {
  id: string;
  capacity: number;
  type: RoomType;
  buildingId?: string | null;
  active?: boolean;
}

export interface SchedulerBuildingInput {
  id: string;
  /** Coordinates used by the soft building-walking penalty. Optional. */
  latitude?: number | null;
  longitude?: number | null;
}

/**
 * An unavailability window. `day` matches slot days; `periodStart` /
 * `periodEnd` are inclusive period bounds, both omitted means the whole day.
 */
export interface UnavailabilityBlock {
  ownerId: string;
  day: number;
  periodStart?: number;
  periodEnd?: number;
}

export interface ExplicitConflict {
  sessionAId: string;
  sessionBId: string;
  reason?: string;
}

export type ConstraintScopeKind = 'doctor' | 'group' | 'student';

export type SchedulerConstraint =
  | {
      id: string;
      kind: 'doctor_unavailable';
      nature: 'hard';
      weight?: number;
      doctorId: string;
      day: number;
      periodStart?: number;
      periodEnd?: number;
    }
  | {
      id: string;
      kind: 'room_unavailable';
      nature: 'hard';
      weight?: number;
      roomId: string;
      day: number;
      periodStart?: number;
      periodEnd?: number;
    }
  | {
      id: string;
      kind: 'max_sessions_per_day';
      nature: ConstraintNature;
      weight: number;
      scope: 'doctor' | 'group';
      scopeId: string;
      maxSessions: number;
    }
  | {
      id: string;
      kind: 'max_hours_per_day';
      nature: ConstraintNature;
      weight: number;
      doctorId: string;
      maxHours: number;
    }
  | {
      id: string;
      kind: 'max_consecutive_periods';
      nature: ConstraintNature;
      weight: number;
      scope: 'doctor' | 'group';
      scopeId: string;
      maxConsecutive: number;
    }
  | {
      id: string;
      kind: 'preferred_days';
      nature: ConstraintNature;
      weight: number;
      scope: ConstraintScopeKind;
      scopeId: string;
      days: readonly number[];
    }
  | {
      id: string;
      kind: 'avoid_late_slots';
      nature: ConstraintNature;
      weight: number;
      scope: ConstraintScopeKind;
      scopeId: string;
      /** Last acceptable occupied period. */
      periodAfter: number;
    }
  | {
      id: string;
      kind: 'exam_max_per_day';
      nature: ConstraintNature;
      weight: number;
      scope: 'group' | 'student';
      scopeId: string;
      maxExams: number;
    }
  | {
      id: string;
      kind: 'exam_min_gap_slots';
      nature: ConstraintNature;
      weight: number;
      scope: 'group' | 'student';
      scopeId: string;
      minGapSlots: number;
    };

export interface ExamConfigInput {
  /** Hard: max exams per group/student per day. */
  maxExamsPerDay?: number;
  /** Hard: minimum empty slots between two exams of the same group/student. */
  minGapSlots?: number;
}

export interface SchedulerInput {
  mode: SchedulerMode;
  /** Days in slot order, e.g. `[0,1,2,3,4]` or exam offsets `[0..13]`. */
  days: readonly number[];
  periodsPerDay: number;
  periodLengthMinutes?: number;
  examConfig?: ExamConfigInput;
  sessions: readonly SchedulerSessionInput[];
  doctors?: readonly SchedulerDoctorInput[];
  groups?: readonly SchedulerGroupInput[];
  rooms?: readonly SchedulerRoomInput[];
  buildings?: readonly SchedulerBuildingInput[];
  doctorUnavailability?: readonly UnavailabilityBlock[];
  roomUnavailability?: readonly UnavailabilityBlock[];
  explicitConflicts?: readonly ExplicitConflict[];
  constraints?: readonly SchedulerConstraint[];
}

/**
 * Weights for the built-in soft penalties. Positive score is worse.
 * Built-ins always apply (unless the weight is 0):
 * idle gaps inside a doctor/group day, late periods, doctor overload
 * against the soft targets on {@link SchedulerDoctorInput}, building
 * walking between consecutive same-day sessions, and (exam mode)
 * several exams of one group/student on the same day.
 */
export interface SoftWeights {
  gapPerIdlePeriod: number;
  latePerPeriod: number;
  /** First penalized period index. Default `periodsPerDay - 2`. */
  latePeriodThreshold: number;
  doctorOverloadPerHour: number;
  doctorOverloadPerSession: number;
  /** Per kilometre between consecutive different-building sessions. */
  buildingWalkPerKm: number;
  /** Flat penalty for a building change when coordinates are missing. */
  buildingChangeFlat: number;
  examSameDayGroup: number;
  examSameDayStudent: number;
}

export const DEFAULT_SOFT_WEIGHTS: SoftWeights = {
  gapPerIdlePeriod: 1,
  latePerPeriod: 1,
  latePeriodThreshold: 4,
  doctorOverloadPerHour: 2,
  doctorOverloadPerSession: 2,
  buildingWalkPerKm: 5,
  buildingChangeFlat: 1,
  examSameDayGroup: 3,
  examSameDayStudent: 3,
};

export interface SolveOptions {
  algorithm?: AlgorithmId;
  /** Deterministic seed. Default 1. */
  seed?: number;
  /** Backtracking (and optimization) budget. Default 30000. */
  timeoutMs?: number;
  /** Backtracking node budget. Default 200000. */
  maxNodes?: number;
  /** Run the local-search/simulated-annealing soft optimization pass. */
  optimize?: boolean;
  /** Optimization iterations. Default scales with problem size. */
  optimizationIterations?: number;
  softWeights?: Partial<SoftWeights>;
  signal?: AbortSignal;
}

export interface SchedulerStats {
  /** Algorithm that produced the placements. */
  algorithm: ResolvedAlgorithm;
  /** Algorithm requested by the caller (`'auto'` when auto-selected). */
  requestedAlgorithm: AlgorithmId;
  seed: number;
  runtimeMs: number;
  nodesExplored: number;
  backtracks: number;
  /**
   * Distinct occupied period slots across all placements
   * (a 2-period session contributes 2). `distinctStartSlots` counts
   * distinct start slots instead.
   */
  colorsUsed: number;
  distinctStartSlots: number;
  sessionsScheduled: number;
  sessionsUnscheduled: number;
  roomsAssigned: number;
  timedOut: boolean;
  hitNodeLimit: boolean;
  aborted: boolean;
  optimizations?: OptimizationStats;
  /** Set for incremental re-solves. */
  incremental?: IncrementalStats;
}

export interface OptimizationStats {
  iterations: number;
  acceptedMoves: number;
  initialScore: number;
  finalScore: number;
}

export interface IncrementalStats {
  changedSessionIds: string[];
  reSolvedSessionIds: string[];
  reusedSessionIds: string[];
}

/** Why two sessions can never share an occupied period slot. */
export type ConflictReasonKind =
  'same_doctor' | 'same_group' | 'shared_students' | 'explicit_conflict';

export interface ConflictReasonDetail {
  kind: ConflictReasonKind;
  doctorId?: string;
  groupIds?: string[];
  studentIds?: string[];
  /** Free-form reason from an explicit conflict (passed in, not generated). */
  detail?: string;
}

export interface ConflictEdge {
  sessionAId: string;
  sessionBId: string;
  reasons: ConflictReasonDetail[];
}

export interface ConflictNeighborExplanation {
  sessionId: string;
  reasons: ConflictReasonDetail[];
  /** Neighbor's start slot, or null when the neighbor is unscheduled. */
  neighborSlot: SlotDescriptor | null;
  /** True when the neighbor's occupied range overlaps the chosen range. */
  overlapsChosen: boolean;
}

export type BlockedReasonCode =
  | 'doctor_unavailable'
  | 'fixed_slot'
  | 'locked_slot'
  | 'duration_overflow'
  | 'neighbor_conflict'
  | 'hard_constraint'
  | 'no_room_available'
  | 'no_suitable_room_type';

export interface BlockedReason {
  code: BlockedReasonCode | string;
  constraintId?: string;
  doctorId?: string;
  neighborSessionId?: string;
  /** Machine-readable parameters for Phase 6/7 localization. */
  params: Record<string, string | number>;
}

export interface BlockedSlotExplanation {
  slot: SlotDescriptor;
  /** Neighbor sessions whose occupied range overlaps this slot. */
  blockedByNeighbors: {
    sessionId: string;
    reasons: ConflictReasonDetail[];
  }[];
  reasons: BlockedReason[];
}

/**
 * A soft (or violated hard) constraint evaluated for one placement.
 * `penalty` is the marginal penalty of the chosen slot given the other
 * placements; the authoritative total is {@link ScheduleResult.score},
 * de-duplicated in `violations` (gap/overload hits are attributed to
 * every session of the day in explanations but counted once in `score`).
 */
export interface ConstraintHit {
  /** Absent for built-in penalties. */
  constraintId?: string;
  kind: string;
  nature: ConstraintNature;
  weight: number;
  penalty: number;
  code: string;
  params: Record<string, string | number>;
}

export interface SlotAlternativeExplanation {
  slot: SlotDescriptor;
  feasible: boolean;
  /** Marginal soft penalty estimate for this slot (excludes walking). */
  estimatedPenalty: number;
  blockedByCount: number;
}

export interface RoomRejectionExplanation {
  roomId: string;
  codes: string[];
  /** Sessions occupying this room over the chosen range. */
  occupiedBySessionIds: string[];
}

export interface RoomExplanation {
  roomId: string | null;
  eligibleRoomIds: string[];
  rejectedRooms: RoomRejectionExplanation[];
}

export interface PlacementExplanation {
  chosenSlot: SlotDescriptor;
  /** Every non-chosen slot, with why it cannot (or could) be used. */
  blockedSlots: BlockedSlotExplanation[];
  conflictingNeighbors: ConflictNeighborExplanation[];
  constraintHits: ConstraintHit[];
  alternatives: SlotAlternativeExplanation[];
  room?: RoomExplanation;
}

export interface ScheduledPlacement {
  sessionId: string;
  /** Start slot. */
  slot: SlotDescriptor;
  /** Every occupied period slot, start first. */
  occupiedSlots: SlotDescriptor[];
  roomId: string | null;
  explanation: PlacementExplanation;
}

export type UnscheduledReasonCode =
  | 'no_feasible_slot'
  | 'no_suitable_room'
  | 'locked_without_placement'
  | 'locked_conflict'
  | 'fixed_slot_invalid'
  | 'duration_exceeds_day'
  | 'timed_out'
  | 'node_limit'
  | 'aborted';

export interface UnscheduledSession {
  sessionId: string;
  reasons: UnscheduledReasonCode[];
  /** Slot attempted by the slot solver, when it got that far. */
  attemptedSlot: SlotDescriptor | null;
  explanation: {
    blockedSlots: BlockedSlotExplanation[];
    conflictingNeighbors: ConflictNeighborExplanation[];
    constraintHits: ConstraintHit[];
    alternatives: SlotAlternativeExplanation[];
    room?: RoomExplanation;
  };
}

export interface ConstraintViolation {
  /** Deterministic id within one evaluation. */
  id: string;
  constraintId?: string;
  kind: string;
  nature: ConstraintNature;
  weight: number;
  penalty: number;
  code: string;
  params: Record<string, string | number>;
  sessionIds: string[];
}

export interface ScheduleResult {
  mode: SchedulerMode;
  seed: number;
  slots: SlotDescriptor[];
  placements: ScheduledPlacement[];
  unscheduled: UnscheduledSession[];
  violations: ConstraintViolation[];
  /** Total soft penalty (lower is better). Hard violations are never scored. */
  score: number;
  stats: SchedulerStats;
}

export interface PlacementInput {
  sessionId: string;
  day: number;
  period: number;
  roomId?: string | null;
}

export interface ScheduleValidationResult {
  valid: boolean;
  score: number;
  violations: ConstraintViolation[];
  hardViolations: ConstraintViolation[];
  softViolations: ConstraintViolation[];
}

/** Serializable conflict graph returned by the builder (Phase 6 visualizer). */
export interface ConflictGraph {
  nodes: {
    sessionId: string;
    index: number;
    degree: number;
    neighborIds: string[];
  }[];
  edges: ConflictEdge[];
}
