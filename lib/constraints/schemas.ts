/**
 * Constraint editor model and zod validation.
 *
 * The database stores constraints generically (`constraint_type`, `scope`,
 * `nature`, `weight`, `params`). The editor exposes one typed form, and both
 * the client and the server validate the same payload before any row is
 * written. Supported engine kinds mirror `lib/scheduler/types.ts`; the extra
 * `room_type_required` kind is translated by the generation mapper into a
 * per-session `requiredRoomType`.
 */
import { z } from 'zod';
import type { ConstraintNature, RoomType } from '@/lib/scheduler/types';
import type { Database, Json } from '@/types/database';

export const CONSTRAINT_TYPES = [
  'doctor_unavailable',
  'room_unavailable',
  'max_sessions_per_day',
  'max_hours_per_day',
  'max_consecutive_periods',
  'preferred_days',
  'avoid_late_slots',
  'exam_max_per_day',
  'exam_min_gap_slots',
  'room_type_required',
] as const;

export type ConstraintType = (typeof CONSTRAINT_TYPES)[number];

export const CONSTRAINT_SCOPES = [
  'organization',
  'doctor',
  'group',
  'student',
  'course',
  'session',
  'room',
] as const;

export type ConstraintScope = (typeof CONSTRAINT_SCOPES)[number];

export type ConstraintTargetKind = 'doctor' | 'group' | 'student' | 'course' | 'session' | 'room';

export interface ConstraintTypeMeta {
  natures: readonly ConstraintNature[];
  scopes: readonly ConstraintScope[];
  defaultScope: ConstraintScope;
  target: ConstraintTargetKind | null;
}

export const CONSTRAINT_TYPE_META: Record<ConstraintType, ConstraintTypeMeta> = {
  doctor_unavailable: {
    natures: ['hard'],
    scopes: ['doctor'],
    defaultScope: 'doctor',
    target: 'doctor',
  },
  room_unavailable: {
    natures: ['hard'],
    scopes: ['room'],
    defaultScope: 'room',
    target: 'room',
  },
  max_sessions_per_day: {
    natures: ['hard', 'soft'],
    scopes: ['doctor', 'group'],
    defaultScope: 'doctor',
    target: 'doctor',
  },
  max_hours_per_day: {
    natures: ['hard', 'soft'],
    scopes: ['doctor'],
    defaultScope: 'doctor',
    target: 'doctor',
  },
  max_consecutive_periods: {
    natures: ['hard', 'soft'],
    scopes: ['doctor', 'group'],
    defaultScope: 'doctor',
    target: 'doctor',
  },
  preferred_days: {
    natures: ['hard', 'soft'],
    scopes: ['doctor', 'group', 'student'],
    defaultScope: 'doctor',
    target: 'doctor',
  },
  avoid_late_slots: {
    natures: ['hard', 'soft'],
    scopes: ['doctor', 'group', 'student'],
    defaultScope: 'group',
    target: 'group',
  },
  exam_max_per_day: {
    natures: ['hard', 'soft'],
    scopes: ['group', 'student'],
    defaultScope: 'group',
    target: 'group',
  },
  exam_min_gap_slots: {
    natures: ['hard', 'soft'],
    scopes: ['group', 'student'],
    defaultScope: 'group',
    target: 'group',
  },
  room_type_required: {
    natures: ['hard'],
    scopes: ['organization', 'course', 'session'],
    defaultScope: 'organization',
    target: null,
  },
};

export const CONSTRAINT_NATURES = ['hard', 'soft'] as const;
export const ROOM_TYPES = ['hall', 'lab', 'seminar', 'online'] as const;

export interface ConstraintFormValues {
  id: string | null;
  name: string;
  type: ConstraintType;
  nature: ConstraintNature;
  weight: number;
  scope: ConstraintScope;
  targetId: string | null;
  active: boolean;
  day: number | null;
  periodStart: number | null;
  periodEnd: number | null;
  days: number[];
  maxSessions: number | null;
  maxHours: number | null;
  maxConsecutive: number | null;
  periodAfter: number | null;
  maxExams: number | null;
  minGapSlots: number | null;
  roomType: RoomType | null;
}

const nullablePeriodSchema = z.number().int('integer').min(0, 'numberRange').max(20, 'numberRange').nullable();
const nullableNumber = (min: number, max: number) =>
  z.number().min(min, 'numberRange').max(max, 'numberRange').nullable();

export const constraintFormSchema = z
  .object({
    id: z.string().uuid('generic').nullable().optional(),
    name: z.string().trim().min(1, 'required').max(160, 'tooLong'),
    type: z.enum(CONSTRAINT_TYPES),
    nature: z.enum(CONSTRAINT_NATURES),
    weight: z.number().min(0, 'numberRange').max(100, 'numberRange'),
    scope: z.enum(CONSTRAINT_SCOPES),
    targetId: z.string().uuid('generic').nullable(),
    active: z.boolean(),
    day: z.number().int('integer').min(0, 'numberRange').max(6, 'numberRange').nullable(),
    periodStart: nullablePeriodSchema,
    periodEnd: nullablePeriodSchema,
    days: z.array(z.number().int('integer').min(0, 'numberRange').max(6, 'numberRange')).max(7, 'maxItems'),
    maxSessions: nullableNumber(1, 50),
    maxHours: nullableNumber(0.5, 24),
    maxConsecutive: nullableNumber(1, 20),
    periodAfter: nullablePeriodSchema,
    maxExams: nullableNumber(1, 10),
    minGapSlots: nullableNumber(0, 20),
    roomType: z.enum(ROOM_TYPES).nullable(),
  })
  .superRefine((value, ctx) => {
    const meta = CONSTRAINT_TYPE_META[value.type];

    if (!meta.natures.includes(value.nature)) {
      ctx.addIssue({ code: 'custom', path: ['nature'], message: 'invalidValue' });
    }
    if (!meta.scopes.includes(value.scope)) {
      ctx.addIssue({ code: 'custom', path: ['scope'], message: 'invalidValue' });
    }

    const needsTarget =
      value.type !== 'room_type_required' || value.scope === 'course' || value.scope === 'session';
    if (needsTarget && !value.targetId) {
      ctx.addIssue({ code: 'custom', path: ['targetId'], message: 'required' });
    }
    if (value.type === 'room_type_required' && value.scope === 'organization' && value.targetId) {
      ctx.addIssue({ code: 'custom', path: ['targetId'], message: 'invalidValue' });
    }

    if (value.periodStart !== null && value.periodEnd !== null) {
      if (value.periodEnd < value.periodStart) {
        ctx.addIssue({ code: 'custom', path: ['periodEnd'], message: 'periodRange' });
      }
    }

    switch (value.type) {
      case 'doctor_unavailable':
      case 'room_unavailable':
        if (value.day === null) {
          ctx.addIssue({ code: 'custom', path: ['day'], message: 'required' });
        }
        break;
      case 'max_sessions_per_day':
        if (value.maxSessions === null) {
          ctx.addIssue({ code: 'custom', path: ['maxSessions'], message: 'required' });
        }
        break;
      case 'max_hours_per_day':
        if (value.maxHours === null) {
          ctx.addIssue({ code: 'custom', path: ['maxHours'], message: 'required' });
        }
        break;
      case 'max_consecutive_periods':
        if (value.maxConsecutive === null) {
          ctx.addIssue({ code: 'custom', path: ['maxConsecutive'], message: 'required' });
        }
        break;
      case 'preferred_days':
        if (value.days.length === 0) {
          ctx.addIssue({ code: 'custom', path: ['days'], message: 'required' });
        }
        break;
      case 'avoid_late_slots':
        if (value.periodAfter === null) {
          ctx.addIssue({ code: 'custom', path: ['periodAfter'], message: 'required' });
        }
        break;
      case 'exam_max_per_day':
        if (value.maxExams === null) {
          ctx.addIssue({ code: 'custom', path: ['maxExams'], message: 'required' });
        }
        break;
      case 'exam_min_gap_slots':
        if (value.minGapSlots === null) {
          ctx.addIssue({ code: 'custom', path: ['minGapSlots'], message: 'required' });
        }
        break;
      case 'room_type_required':
        if (value.roomType === null) {
          ctx.addIssue({ code: 'custom', path: ['roomType'], message: 'required' });
        }
        break;
    }
  });

export type ConstraintFormInput = z.infer<typeof constraintFormSchema>;

const TARGET_PARAM_KEY: Record<ConstraintTargetKind, string> = {
  doctor: 'doctorId',
  group: 'groupId',
  student: 'studentId',
  course: 'courseId',
  session: 'sessionId',
  room: 'roomId',
};

export interface ConstraintRowValues {
  name: string;
  constraint_type: ConstraintType;
  scope: ConstraintScope;
  nature: ConstraintNature;
  weight: number;
  params: Json;
  active: boolean;
}

function compactParams(params: Record<string, Json | undefined>): Json {
  return Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== null && value !== undefined),
  ) as Json;
}

export function constraintRowValues(input: ConstraintFormInput): ConstraintRowValues {
  const meta = CONSTRAINT_TYPE_META[input.type];
  const params: Record<string, Json | undefined> = {};

  if (meta.target && input.targetId) {
    params[TARGET_PARAM_KEY[meta.target]] = input.targetId;
  }
  if (input.day !== null) {
    params.day = input.day;
  }
  if (input.periodStart !== null) {
    params.periodStart = input.periodStart;
  }
  if (input.periodEnd !== null) {
    params.periodEnd = input.periodEnd;
  }
  if (input.days.length > 0) {
    params.days = [...new Set(input.days)].sort((a, b) => a - b);
  }
  if (input.maxSessions !== null) {
    params.maxSessions = input.maxSessions;
  }
  if (input.maxHours !== null) {
    params.maxHours = input.maxHours;
  }
  if (input.maxConsecutive !== null) {
    params.maxConsecutive = input.maxConsecutive;
  }
  if (input.periodAfter !== null) {
    params.periodAfter = input.periodAfter;
  }
  if (input.maxExams !== null) {
    params.maxExams = input.maxExams;
  }
  if (input.minGapSlots !== null) {
    params.minGapSlots = input.minGapSlots;
  }
  if (input.roomType !== null) {
    params.roomType = input.roomType;
  }

  return {
    name: input.name.trim(),
    constraint_type: input.type,
    scope: input.scope,
    nature: input.nature,
    weight: input.nature === 'hard' ? 1 : input.weight,
    params: compactParams(params),
    active: input.active,
  };
}

function record(value: Json): Record<string, Json | undefined> {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, Json | undefined>;
  }
  return {};
}

function paramString(params: Record<string, Json | undefined>, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = params[key];
    if (typeof value === 'string' && value.trim().length > 0) return value.trim();
  }
  return null;
}

function paramNumber(params: Record<string, Json | undefined>, keys: readonly string[]): number | null {
  for (const key of keys) {
    const value = params[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() !== '') {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

function paramDays(params: Record<string, Json | undefined>): number[] {
  const value = params.days;
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => (typeof entry === 'number' ? entry : Number(entry)))
    .filter((entry) => Number.isInteger(entry) && entry >= 0 && entry <= 6);
}

function normalizeType(value: string): string {
  return value.trim().toLowerCase().replace(/-/g, '_');
}

export function isConstraintType(value: string): value is ConstraintType {
  return (CONSTRAINT_TYPES as readonly string[]).includes(value);
}

export function defaultConstraintFormValues(): ConstraintFormValues {
  return {
    id: null,
    name: '',
    type: 'max_sessions_per_day',
    nature: 'hard',
    weight: 1,
    scope: 'doctor',
    targetId: null,
    active: true,
    day: null,
    periodStart: null,
    periodEnd: null,
    days: [],
    maxSessions: 4,
    maxHours: null,
    maxConsecutive: 2,
    periodAfter: 4,
    maxExams: 1,
    minGapSlots: 1,
    roomType: null,
  };
}

/**
 * Convert a stored constraint row into editable form values. Unknown or
 * malformed rows return null; the query layer skips them with a warning.
 */
export function constraintFormFromRow(
  row: Database['public']['Tables']['constraints']['Row'],
): ConstraintFormValues | null {
  const type = normalizeType(row.constraint_type);
  if (!isConstraintType(type)) return null;

  const meta = CONSTRAINT_TYPE_META[type];
  const params = record(row.params);
  const rawScope = normalizeType(row.scope);
  const scope = meta.scopes.find((candidate) => candidate === rawScope) ?? meta.defaultScope;
  const targetId = meta.target
    ? paramString(params, [
        TARGET_PARAM_KEY[meta.target],
        `${meta.target}Id`,
        `${meta.target}_id`,
        'scopeId',
        'scope_id',
        'targetId',
      ])
    : null;

  const nature = meta.natures.includes(row.nature) ? row.nature : meta.natures[0] ?? 'hard';
  const roomTypeRaw = paramString(params, ['roomType', 'room_type', 'requiredRoomType']);

  return {
    id: row.id,
    name: row.name,
    type,
    nature,
    weight: Number.isFinite(row.weight) ? Number(row.weight) : 1,
    scope,
    targetId,
    active: row.active,
    day: paramNumber(params, ['day', 'weekday']),
    periodStart: paramNumber(params, ['periodStart', 'period_start']),
    periodEnd: paramNumber(params, ['periodEnd', 'period_end']),
    days: paramDays(params),
    maxSessions: paramNumber(params, ['maxSessions', 'max_sessions', 'max']),
    maxHours: paramNumber(params, ['maxHours', 'max_hours', 'max']),
    maxConsecutive: paramNumber(params, ['maxConsecutive', 'max_consecutive', 'max']),
    periodAfter: paramNumber(params, ['periodAfter', 'period_after', 'afterPeriod']),
    maxExams: paramNumber(params, ['maxExams', 'max_exams', 'max']),
    minGapSlots: paramNumber(params, ['minGapSlots', 'min_gap_slots', 'minGap']),
    roomType: (ROOM_TYPES as readonly string[]).includes(roomTypeRaw ?? '')
      ? (roomTypeRaw as RoomType)
      : null,
  };
}

/**
 * Server-side target validation mapping. The caller checks that the id
 * exists in the organization's table before persisting.
 */
export function constraintTargetTable(
  input: ConstraintFormInput,
): 'doctors' | 'student_groups' | 'students' | 'courses' | 'sessions' | 'rooms' | null {
  const meta = CONSTRAINT_TYPE_META[input.type];
  if (!meta.target) return null;
  switch (meta.target) {
    case 'doctor':
      return 'doctors';
    case 'group':
      return 'student_groups';
    case 'student':
      return 'students';
    case 'course':
      return 'courses';
    case 'session':
      return 'sessions';
    case 'room':
      return 'rooms';
  }
}
