import type { createClient } from '@/lib/supabase/server';
import type { DataEntity, RecordValues } from '@/lib/data/types';
import { invalidateMappedInputCache } from '@/lib/generation/mapped-input-cache';

type SupabaseClient = Awaited<ReturnType<typeof createClient>>;

export type PersistResult =
  | { ok: true }
  | { ok: false; code: string; field?: string; dbCode?: string; dbMessage?: string };

const COLUMNS: Record<DataEntity, string[]> = {
  buildings: ['name', 'name_ar', 'code', 'campus', 'latitude', 'longitude'],
  rooms: [
    'name', 'name_ar', 'code', 'building_id', 'capacity', 'type', 'floor',
    'equipment', 'notes', 'active',
  ],
  doctors: [
    'full_name', 'full_name_ar', 'email', 'phone', 'department',
    'max_hours_per_day', 'max_sessions_per_day', 'preferred_days', 'active',
  ],
  student_groups: ['name', 'name_ar', 'code', 'level', 'size', 'department'],
  students: ['full_name', 'student_number', 'email', 'group_id'],
  courses: [
    'code', 'name', 'name_ar', 'type', 'hours', 'level', 'department', 'requires_lab',
  ],
  sessions: [
    'course_id', 'doctor_id', 'kind', 'duration_periods', 'expected_students',
    'required_room_type', 'locked', 'fixed_day', 'fixed_period', 'notes',
  ],
  enrollments: ['course_id', 'group_id', 'student_id'],
  doctor_unavailability: [
    'doctor_id', 'weekday', 'specific_date', 'period_start', 'period_end', 'reason',
  ],
  room_unavailability: [
    'room_id', 'weekday', 'specific_date', 'period_start', 'period_end', 'reason',
  ],
};

const REFERENCES: Partial<Record<DataEntity, Record<string, string>>> = {
  rooms: { building_id: 'buildings' },
  students: { group_id: 'student_groups' },
  enrollments: {
    course_id: 'courses',
    group_id: 'student_groups',
    student_id: 'students',
  },
  doctor_unavailability: { doctor_id: 'doctors' },
  room_unavailability: { room_id: 'rooms' },
};

function snakeKey(key: string): string {
  return key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
}

/** Converts camelCase schema input into snake_case database values. */
export function toSnakeValues(input: Record<string, unknown>): RecordValues {
  const result: RecordValues = {};

  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) {
      result[snakeKey(key)] = null;
    } else if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      result[snakeKey(key)] = value;
    } else if (Array.isArray(value)) {
      result[snakeKey(key)] = value.map((entry) => String(entry)) as unknown as RecordValues[string];
      if (value.length > 0 && typeof value[0] === 'number') {
        result[snakeKey(key)] = value as unknown as RecordValues[string];
      }
    }
  }

  return result;
}

async function existsInOrg(
  supabase: SupabaseClient,
  table: string,
  id: string,
  organizationId: string,
): Promise<boolean> {
  const { count, error } = await supabase
    .from(table as 'buildings')
    .select('*', { count: 'exact', head: true })
    .eq('id', id)
    .eq('organization_id', organizationId);

  return !error && (count ?? 0) > 0;
}

async function validateReferences(
  supabase: SupabaseClient,
  organizationId: string,
  entity: DataEntity,
  values: RecordValues,
): Promise<PersistResult | null> {
  const refs = REFERENCES[entity] ?? {};

  for (const [column, table] of Object.entries(refs)) {
    const value = values[column];
    if (typeof value === 'string' && value) {
      if (!(await existsInOrg(supabase, table, value, organizationId))) {
        return { ok: false, code: 'invalidReference', field: column };
      }
    }
  }

  if (entity === 'sessions') {
    const courseId = values['course_id'];
    if (typeof courseId === 'string' && !(await existsInOrg(supabase, 'courses', courseId, organizationId))) {
      return { ok: false, code: 'invalidReference', field: 'course_id' };
    }
    const doctorId = values['doctor_id'];
    if (typeof doctorId === 'string' && doctorId && !(await existsInOrg(supabase, 'doctors', doctorId, organizationId))) {
      return { ok: false, code: 'invalidReference', field: 'doctor_id' };
    }
    const groupIds = Array.isArray(values['group_ids']) ? (values['group_ids'] as string[]) : [];
    for (const groupId of groupIds) {
      if (!(await existsInOrg(supabase, 'student_groups', groupId, organizationId))) {
        return { ok: false, code: 'invalidReference', field: 'group_ids' };
      }
    }
  }

  return null;
}

function buildRow(entity: DataEntity, values: RecordValues): Record<string, unknown> {
  const row: Record<string, unknown> = {};

  for (const column of COLUMNS[entity]) {
    const value = values[column];
    row[column] = value === undefined ? null : value;
  }

  if (entity === 'rooms' && !Array.isArray(row['equipment'])) {
    row['equipment'] = [];
  }
  if (entity === 'doctors' && !Array.isArray(row['preferred_days'])) {
    row['preferred_days'] = [];
  }

  return row;
}

export async function persistEntity(
  supabase: SupabaseClient,
  organizationId: string,
  entity: DataEntity,
  values: RecordValues,
  id: string | null,
): Promise<PersistResult> {
  const referenceError = await validateReferences(supabase, organizationId, entity, values);
  if (referenceError) {
    return referenceError;
  }

  if (entity === 'sessions') {
    const groupIds = Array.isArray(values['group_ids']) ? (values['group_ids'] as string[]) : [];
    const { error } = await supabase.rpc('save_session', {
      p_session_id: id,
      p_organization_id: organizationId,
      p_course_id: String(values['course_id'] ?? ''),
      p_doctor_id: typeof values['doctor_id'] === 'string' && values['doctor_id'] ? values['doctor_id'] : null,
      p_kind: (values['kind'] as 'lecture') ?? 'lecture',
      p_duration_periods: Number(values['duration_periods'] ?? 1),
      p_locked: values['locked'] === true,
      p_fixed_day: typeof values['fixed_day'] === 'number' ? values['fixed_day'] : null,
      p_fixed_period: typeof values['fixed_period'] === 'number' ? values['fixed_period'] : null,
      p_required_room_type:
        typeof values['required_room_type'] === 'string' && values['required_room_type']
          ? (values['required_room_type'] as 'hall')
          : null,
      p_expected_students:
        typeof values['expected_students'] === 'number' ? values['expected_students'] : null,
      p_notes: typeof values['notes'] === 'string' ? values['notes'] : null,
      p_group_ids: groupIds,
    });

    if (error) {
      const message = error.message ?? '';
      if (message.includes('invalid_reference')) {
        return { ok: false, code: 'invalidReference', field: 'course_id' };
      }
      if (message.includes('groups_required')) {
        return { ok: false, code: 'invalidInput', field: 'group_ids' };
      }
      if (message.includes('not_found')) {
        return { ok: false, code: 'notFound' };
      }
      return { ok: false, code: 'generic', dbCode: error.code, dbMessage: message };
    }

    invalidateMappedInputCache(organizationId);
    return { ok: true };
  }

  const row = buildRow(entity, values);
  const payload = { ...row, organization_id: organizationId };

  if (id) {
    const { error, count } = await supabase
      .from(entity)
      .update(payload as never, { count: 'exact' })
      .eq('id', id)
      .eq('organization_id', organizationId);

    if (error) {
      return { ok: false, code: 'generic', dbCode: error.code, dbMessage: error.message };
    }
    if ((count ?? 0) === 0) {
      return { ok: false, code: 'notFound' };
    }
    invalidateMappedInputCache(organizationId);
    return { ok: true };
  }

  const { error } = await supabase.from(entity).insert(
    payload as never,
  );

  if (error) {
    return { ok: false, code: 'generic', dbCode: error.code, dbMessage: error.message };
  }

  invalidateMappedInputCache(organizationId);
  return { ok: true };
}
