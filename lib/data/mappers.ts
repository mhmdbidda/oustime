import type { DataEntity } from '@/lib/data/types';

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === 'string' ? value.trim() : '';
}

function optionalText(formData: FormData, key: string): string | undefined {
  const value = text(formData, key);
  return value ? value : undefined;
}

function numberValue(formData: FormData, key: string): number | undefined {
  const value = text(formData, key);

  if (!value) {
    return undefined;
  }

  return Number(value);
}

function booleanValue(formData: FormData, key: string): boolean {
  const value = formData.get(key);
  return value === 'on' || value === 'true';
}

function listValue(formData: FormData, key: string): string[] {
  return formData
    .getAll(key)
    .filter((entry): entry is string => typeof entry === 'string')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function commaList(formData: FormData, key: string): string[] {
  return text(formData, key)
    .split(/[,;\n]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function splitCommaList(value: string): string[] {
  return value
    .split(/[,;\n]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/**
 * Reads form fields (named with the snake_case entity field names) into the
 * camelCase shape expected by the entity schemas.
 * Empty optional fields become undefined so schema defaults apply.
 */
export function readEntityForm(entity: DataEntity, formData: FormData): Record<string, unknown> {
  switch (entity) {
    case 'buildings':
      return {
        name: text(formData, 'name'),
        nameAr: optionalText(formData, 'name_ar'),
        code: text(formData, 'code'),
        campus: optionalText(formData, 'campus'),
        latitude: numberValue(formData, 'latitude'),
        longitude: numberValue(formData, 'longitude'),
      };

    case 'rooms':
      return {
        name: text(formData, 'name'),
        nameAr: optionalText(formData, 'name_ar'),
        code: text(formData, 'code'),
        buildingId: optionalText(formData, 'building_id'),
        capacity: numberValue(formData, 'capacity'),
        type: text(formData, 'type'),
        floor: numberValue(formData, 'floor'),
        equipment: commaList(formData, 'equipment'),
        notes: optionalText(formData, 'notes'),
        active: booleanValue(formData, 'active'),
      };

    case 'doctors':
      return {
        fullName: text(formData, 'full_name'),
        fullNameAr: optionalText(formData, 'full_name_ar'),
        email: optionalText(formData, 'email'),
        phone: optionalText(formData, 'phone'),
        department: optionalText(formData, 'department'),
        maxHoursPerDay: numberValue(formData, 'max_hours_per_day'),
        maxSessionsPerDay: numberValue(formData, 'max_sessions_per_day'),
        preferredDays: listValue(formData, 'preferred_days').map(Number),
        active: booleanValue(formData, 'active'),
      };

    case 'student_groups':
      return {
        name: text(formData, 'name'),
        nameAr: optionalText(formData, 'name_ar'),
        code: text(formData, 'code'),
        level: numberValue(formData, 'level'),
        size: numberValue(formData, 'size'),
        department: optionalText(formData, 'department'),
      };

    case 'students':
      return {
        fullName: text(formData, 'full_name'),
        studentNumber: text(formData, 'student_number'),
        email: optionalText(formData, 'email'),
        groupId: optionalText(formData, 'group_id'),
      };

    case 'courses':
      return {
        code: text(formData, 'code'),
        name: text(formData, 'name'),
        nameAr: optionalText(formData, 'name_ar'),
        type: text(formData, 'type'),
        hours: numberValue(formData, 'hours'),
        level: numberValue(formData, 'level'),
        department: optionalText(formData, 'department'),
        requiresLab: booleanValue(formData, 'requires_lab'),
      };

    case 'sessions':
      return {
        courseId: text(formData, 'course_id'),
        doctorId: optionalText(formData, 'doctor_id'),
        kind: text(formData, 'kind'),
        durationPeriods: numberValue(formData, 'duration_periods'),
        expectedStudents: numberValue(formData, 'expected_students'),
        requiredRoomType: optionalText(formData, 'required_room_type'),
        locked: booleanValue(formData, 'locked'),
        fixedDay: numberValue(formData, 'fixed_day'),
        fixedPeriod: numberValue(formData, 'fixed_period'),
        groupIds: listValue(formData, 'group_ids'),
        notes: optionalText(formData, 'notes'),
      };

    case 'enrollments':
      return {
        courseId: text(formData, 'course_id'),
        groupId: optionalText(formData, 'group_id'),
        studentId: optionalText(formData, 'student_id'),
      };

    case 'doctor_unavailability':
      return {
        doctorId: text(formData, 'doctor_id'),
        weekday: numberValue(formData, 'weekday'),
        specificDate: optionalText(formData, 'specific_date'),
        periodStart: numberValue(formData, 'period_start'),
        periodEnd: numberValue(formData, 'period_end'),
        reason: optionalText(formData, 'reason'),
      };

    case 'room_unavailability':
      return {
        roomId: text(formData, 'room_id'),
        weekday: numberValue(formData, 'weekday'),
        specificDate: optionalText(formData, 'specific_date'),
        periodStart: numberValue(formData, 'period_start'),
        periodEnd: numberValue(formData, 'period_end'),
        reason: optionalText(formData, 'reason'),
      };
  }
}

/** Converts database rows back into the form value shape used by the edit dialog. */
export function rowToFormValues(
  entity: DataEntity,
  row: Record<string, unknown>,
): Record<string, string | number | boolean | string[] | null> {
  const string = (key: string): string | null => {
    const value = row[key];
    return typeof value === 'string' ? value : null;
  };
  const number = (key: string): number | null => {
    const value = row[key];
    return typeof value === 'number' ? value : null;
  };
  const boolean = (key: string): boolean => row[key] === true;

  switch (entity) {
    case 'buildings':
      return {
        name: string('name') ?? '',
        name_ar: string('name_ar') ?? '',
        code: string('code') ?? '',
        campus: string('campus') ?? '',
        latitude: number('latitude'),
        longitude: number('longitude'),
      };

    case 'rooms':
      return {
        name: string('name') ?? '',
        name_ar: string('name_ar') ?? '',
        code: string('code') ?? '',
        building_id: string('building_id') ?? '',
        capacity: number('capacity') ?? 30,
        type: string('type') ?? 'hall',
        floor: number('floor'),
        equipment: Array.isArray(row['equipment'])
          ? (row['equipment'] as string[]).join(', ')
          : '',
        notes: string('notes') ?? '',
        active: boolean('active'),
      };

    case 'doctors':
      return {
        full_name: string('full_name') ?? '',
        full_name_ar: string('full_name_ar') ?? '',
        email: string('email') ?? '',
        phone: string('phone') ?? '',
        department: string('department') ?? '',
        max_hours_per_day: number('max_hours_per_day') ?? 6,
        max_sessions_per_day: number('max_sessions_per_day') ?? 6,
        preferred_days: Array.isArray(row['preferred_days'])
          ? (row['preferred_days'] as number[]).map((day) => String(day))
          : [],
        active: boolean('active'),
      };

    case 'student_groups':
      return {
        name: string('name') ?? '',
        name_ar: string('name_ar') ?? '',
        code: string('code') ?? '',
        level: number('level') ?? 1,
        size: number('size') ?? 30,
        department: string('department') ?? '',
      };

    case 'students':
      return {
        full_name: string('full_name') ?? '',
        student_number: string('student_number') ?? '',
        email: string('email') ?? '',
        group_id: string('group_id') ?? '',
      };

    case 'courses':
      return {
        code: string('code') ?? '',
        name: string('name') ?? '',
        name_ar: string('name_ar') ?? '',
        type: string('type') ?? 'lecture',
        hours: number('hours') ?? 3,
        level: number('level'),
        department: string('department') ?? '',
        requires_lab: boolean('requires_lab'),
      };

    case 'sessions':
      return {
        course_id: string('course_id') ?? '',
        doctor_id: string('doctor_id') ?? '',
        kind: string('kind') ?? 'lecture',
        duration_periods: number('duration_periods') ?? 1,
        expected_students: number('expected_students'),
        required_room_type: string('required_room_type') ?? '',
        locked: boolean('locked'),
        fixed_day: number('fixed_day'),
        fixed_period: number('fixed_period'),
        group_ids: Array.isArray(row['group_ids'])
          ? (row['group_ids'] as string[])
          : [],
        notes: string('notes') ?? '',
      };

    case 'enrollments':
      return {
        course_id: string('course_id') ?? '',
        group_id: string('group_id') ?? '',
        student_id: string('student_id') ?? '',
      };

    case 'doctor_unavailability':
      return {
        doctor_id: string('doctor_id') ?? '',
        weekday: number('weekday'),
        specific_date: string('specific_date') ?? '',
        period_start: number('period_start'),
        period_end: number('period_end'),
        reason: string('reason') ?? '',
      };

    case 'room_unavailability':
      return {
        room_id: string('room_id') ?? '',
        weekday: number('weekday'),
        specific_date: string('specific_date') ?? '',
        period_start: number('period_start'),
        period_end: number('period_end'),
        reason: string('reason') ?? '',
      };
  }
}
