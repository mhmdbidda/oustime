import { z } from 'zod';
import { importDefinitions } from '@/lib/data/import-fields';
import type {
  DataEntity,
  ImportNormalizedValues,
  ImportRowError,
  ImportSourceRow,
} from '@/lib/data/types';

export type ImportLookups = {
  buildingsByCode: Map<string, string>;
  roomsByCode: Map<string, string>;
  coursesByCode: Map<string, string>;
  groupsByCode: Map<string, string>;
  studentsByNumber: Map<string, string>;
  doctorsByEmail: Map<string, string>;
  existingKeys: Set<string>;
  enrollmentKeys: Set<string>;
};

export type NormalizedImportRow = {
  index: number;
  values: ImportNormalizedValues;
  summary: string[];
  errors: ImportRowError[];
};

const arabicDigits = /[\u0660-\u0669\u06f0-\u06f9]/g;

export function normalizeDigits(value: string): string {
  return value.replace(arabicDigits, (digit) => {
    const code = digit.charCodeAt(0);

    if (code >= 0x0660 && code <= 0x0669) {
      return String(code - 0x0660);
    }

    return String(code - 0x06f0);
  });
}

export function normalizeHeader(value: string): string {
  return normalizeDigits(value)
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '_')
    .replace(/^_+|_+$/g, '');
}

export function autoMapHeaders(
  entity: DataEntity,
  headers: string[],
): Record<string, string> {
  const mapping: Record<string, string> = {};
  const used = new Set<string>();

  for (const field of importDefinitions[entity]) {
    const normalizedKey = normalizeHeader(field.key);
    const candidates = new Set(
      [field.key, ...field.aliases].map((alias) => normalizeHeader(alias)),
    );

    const match = headers.find((header) => {
      if (used.has(header)) {
        return false;
      }

      const normalizedHeader = normalizeHeader(header);
      return normalizedHeader === normalizedKey || candidates.has(normalizedHeader);
    });

    if (match) {
      mapping[field.key] = match;
      used.add(match);
    }
  }

  return mapping;
}

export function buildMappedRows(
  sourceRows: ImportSourceRow[],
  mapping: Record<string, string>,
  entity: DataEntity,
): ImportSourceRow[] {
  const fields = importDefinitions[entity];

  return sourceRows.map((source) => {
    const mapped: ImportSourceRow = {};

    for (const field of fields) {
      const sourceHeader = mapping[field.key];

      if (sourceHeader && sourceHeader in source) {
        mapped[field.key] = source[sourceHeader] ?? '';
      }
    }

    return mapped;
  });
}

export function splitList(value: string | undefined): string[] {
  if (!value) {
    return [];
  }

  return value
    .split(/[;,\u060C|\n]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

const trueValues = new Set([
  'true',
  'yes',
  'y',
  '1',
  'active',
  'enabled',
  'نعم',
  'صح',
  'مفعل',
  'نشط',
]);

const falseValues = new Set([
  'false',
  'no',
  'n',
  '0',
  'inactive',
  'disabled',
  'لا',
  'خطأ',
  'غير_مفعل',
  'معطل',
]);

export function parseBoolean(value: string | undefined): boolean | undefined {
  if (value === undefined) {
    return undefined;
  }

  const normalized = normalizeDigits(value)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');

  if (trueValues.has(normalized)) {
    return true;
  }

  if (falseValues.has(normalized)) {
    return false;
  }

  return undefined;
}

export function parseNumberValue(value: string | undefined): number | undefined {
  if (value === undefined) {
    return undefined;
  }

  const normalized = normalizeDigits(value)
    .trim()
    .replace(/\s+/g, '')
    .replace(/,/g, '');

  if (!normalized) {
    return undefined;
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : undefined;
}

const weekdayNames: Record<string, number> = {
  sun: 0,
  sunday: 0,
  الأحد: 0,
  الاحد: 0,
  mon: 1,
  monday: 1,
  الاثنين: 1,
  الإثنين: 1,
  tue: 2,
  tuesday: 2,
  الثلاثاء: 2,
  wed: 3,
  wednesday: 3,
  الأربعاء: 3,
  الاربعاء: 3,
  thu: 4,
  thursday: 4,
  الخميس: 4,
  fri: 5,
  friday: 5,
  الجمعة: 5,
  sat: 6,
  saturday: 6,
  السبت: 6,
};

export function parseWeekday(value: string | undefined): number | undefined {
  if (value === undefined) {
    return undefined;
  }

  const trimmed = normalizeDigits(value).trim();
  const numeric = Number(trimmed);

  if (Number.isInteger(numeric) && numeric >= 0 && numeric <= 6) {
    return numeric;
  }

  const normalized = trimmed.toLowerCase().replace(/\s+/g, '');
  return weekdayNames[normalized];
}

const roomTypeSynonyms: Record<string, string> = {
  hall: 'hall',
  lecture_hall: 'hall',
  قاعة: 'hall',
  قاعه: 'hall',
  lab: 'lab',
  laboratory: 'lab',
  مختبر: 'lab',
  seminar: 'seminar',
  seminar_room: 'seminar',
  ندوة: 'seminar',
  online: 'online',
  virtual: 'online',
  عن_بعد: 'online',
  اونلاين: 'online',
};

const courseTypeSynonyms: Record<string, string> = {
  lecture: 'lecture',
  محاضرة: 'lecture',
  lab: 'lab',
  laboratory: 'lab',
  مختبر: 'lab',
  seminar: 'seminar',
  ندوة: 'seminar',
};

const sessionKindSynonyms: Record<string, string> = {
  lecture: 'lecture',
  محاضرة: 'lecture',
  lab: 'lab',
  laboratory: 'lab',
  مختبر: 'lab',
  section: 'section',
  tutorial: 'section',
  شعبة: 'section',
  exam: 'exam',
  امتحان: 'exam',
  اختبار: 'exam',
};

export function parseRoomType(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }

  return roomTypeSynonyms[value.trim().toLowerCase().replace(/\s+/g, '_')];
}

export function parseCourseType(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }

  return courseTypeSynonyms[value.trim().toLowerCase().replace(/\s+/g, '_')];
}

export function parseSessionKind(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }

  return sessionKindSynonyms[value.trim().toLowerCase().replace(/\s+/g, '_')];
}

export function parseDateValue(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }

  const trimmed = normalizeDigits(value).trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);

  if (isoMatch) {
    const [, year, month, day] = isoMatch;
    const date = new Date(Number(year), Number(month) - 1, Number(day));

    if (
      date.getFullYear() === Number(year) &&
      date.getMonth() === Number(month) - 1 &&
      date.getDate() === Number(day)
    ) {
      return trimmed;
    }

    return undefined;
  }

  const shortMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);

  if (!shortMatch) {
    return undefined;
  }

  const [, day, month, year] = shortMatch;
  const date = new Date(Number(year), Number(month) - 1, Number(day));

  if (
    date.getFullYear() !== Number(year) ||
    date.getMonth() !== Number(month) - 1 ||
    date.getDate() !== Number(day)
  ) {
    return undefined;
  }

  return `${year}-${String(Number(month)).padStart(2, '0')}-${String(Number(day)).padStart(2, '0')}`;
}

function text(raw: ImportSourceRow, key: string): string | undefined {
  const value = raw[key];

  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function addError(
  errors: ImportRowError[],
  code: string,
  field?: string,
  value?: string,
): void {
  if (errors.some((error) => error.code === code && error.field === field)) {
    return;
  }

  errors.push({ code, field, value: value?.slice(0, 120) });
}

function addFieldErrorOnce(
  errors: ImportRowError[],
  field: string | undefined,
  code: string,
  value?: string,
): void {
  if (field && errors.some((error) => error.field === field)) {
    return;
  }

  addError(errors, code, field, value);
}

const importCode = z.string().trim().min(1, 'required').max(32, 'code');
const importName = z.string().trim().min(1, 'required').max(200, 'tooLong');
const importOptionalText = (max: number) =>
  z.string().trim().max(max, 'tooLong').optional();
const importOptionalUuid = z.string().uuid('generic').optional();
const importOptionalNumber = (min: number, max: number, integer = true) => {
  const schema = integer ? z.number().int('integer') : z.number();
  return schema.min(min, 'numberRange').max(max, 'numberRange').optional();
};
const importOptionalDay = z.number().int('integer').min(0, 'weekday').max(6, 'weekday');
const importOptionalPeriod = z
  .number()
  .int('integer')
  .min(0, 'numberRange')
  .max(20, 'numberRange');

const buildingImportSchema = z.object({
  code: importCode,
  name: importName.max(160, 'tooLong'),
  name_ar: importOptionalText(160),
  campus: importOptionalText(160),
  latitude: importOptionalNumber(-90, 90, false),
  longitude: importOptionalNumber(-180, 180, false),
});

const roomImportSchema = z.object({
  code: importCode,
  name: importName.max(120, 'tooLong'),
  name_ar: importOptionalText(120),
  building_id: importOptionalUuid,
  capacity: z.number({ invalid_type_error: 'number' }).int('integer').min(1, 'numberRange').max(5000, 'numberRange'),
  type: z.enum(['hall', 'lab', 'seminar', 'online'], { errorMap: () => ({ message: 'invalidValue' }) }),
  floor: importOptionalNumber(-5, 50),
  equipment: z.array(z.string().max(60, 'tooLong')).max(20, 'maxItems').optional(),
  notes: importOptionalText(500),
  active: z.boolean(),
});

const doctorImportSchema = z.object({
  full_name: z.string().trim().min(2, 'nameMin').max(160, 'tooLong'),
  full_name_ar: importOptionalText(160),
  email: z.string().trim().max(254, 'tooLong').email('email').optional(),
  phone: importOptionalText(40),
  department: importOptionalText(120),
  max_hours_per_day: z.number().min(0.5, 'numberRange').max(24, 'numberRange'),
  max_sessions_per_day: z.number().int('integer').min(1, 'numberRange').max(20, 'numberRange'),
  preferred_days: z.array(importOptionalDay).max(7, 'maxItems').optional(),
  active: z.boolean(),
});

const groupImportSchema = z.object({
  code: importCode,
  name: importName.max(120, 'tooLong'),
  name_ar: importOptionalText(120),
  level: z.number().int('integer').min(1, 'numberRange').max(12, 'numberRange'),
  size: z.number().int('integer').min(1, 'numberRange').max(5000, 'numberRange'),
  department: importOptionalText(120),
});

const studentImportSchema = z.object({
  student_number: z.string().trim().min(1, 'required').max(64, 'tooLong'),
  full_name: z.string().trim().min(2, 'nameMin').max(160, 'tooLong'),
  email: z.string().trim().max(254, 'tooLong').email('email').optional(),
  group_id: importOptionalUuid,
});

const courseImportSchema = z.object({
  code: importCode,
  name: importName,
  name_ar: importOptionalText(200),
  type: z.enum(['lecture', 'lab', 'seminar'], { errorMap: () => ({ message: 'invalidValue' }) }),
  hours: z.number().int('integer').min(1, 'numberRange').max(24, 'numberRange'),
  level: importOptionalNumber(1, 12),
  department: importOptionalText(120),
  requires_lab: z.boolean(),
});

const sessionImportSchema = z
  .object({
    course_id: importOptionalUuid,
    doctor_id: importOptionalUuid,
    kind: z.enum(['lecture', 'lab', 'section', 'exam'], { errorMap: () => ({ message: 'invalidValue' }) }),
    duration_periods: z.number().int('integer').min(1, 'numberRange').max(4, 'numberRange'),
    expected_students: importOptionalNumber(1, 5000),
    required_room_type: z
      .enum(['hall', 'lab', 'seminar', 'online'], { errorMap: () => ({ message: 'invalidValue' }) })
      .optional(),
    locked: z.boolean(),
    fixed_day: importOptionalDay.optional(),
    fixed_period: importOptionalPeriod.optional(),
    group_ids: z.array(z.string().uuid('generic')).min(1, 'required').max(30, 'maxItems'),
    notes: importOptionalText(500),
  })
  .refine((value) => (value.fixed_day === undefined) === (value.fixed_period === undefined), {
    path: ['fixed_period'],
    message: 'fixedSlot',
  });

const enrollmentImportSchema = z
  .object({
    course_id: importOptionalUuid,
    group_id: importOptionalUuid,
    student_id: importOptionalUuid,
  })
  .refine((value) => Boolean(value.group_id) !== Boolean(value.student_id), {
    path: ['student_id'],
    message: 'exactlyOne',
  });

const unavailabilityImportSchema = z
  .object({
    weekday: importOptionalDay.optional(),
    specific_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'date')
      .optional(),
    period_start: importOptionalPeriod.optional(),
    period_end: importOptionalPeriod.optional(),
    reason: importOptionalText(300),
  })
  .refine((value) => value.weekday !== undefined || value.specific_date !== undefined, {
    path: ['weekday'],
    message: 'weeklyOrDate',
  })
  .refine((value) => (value.period_start === undefined) === (value.period_end === undefined), {
    path: ['period_end'],
    message: 'periodRange',
  })
  .refine(
    (value) =>
      value.period_start === undefined ||
      value.period_end === undefined ||
      value.period_end >= value.period_start,
    { path: ['period_end'], message: 'periodRange' },
  );

const doctorUnavailabilityImportSchema = unavailabilityImportSchema.and(
  z.object({ doctor_id: importOptionalUuid }),
);

const roomUnavailabilityImportSchema = unavailabilityImportSchema.and(
  z.object({ room_id: importOptionalUuid }),
);

const importSchemas = {
  buildings: buildingImportSchema,
  rooms: roomImportSchema,
  doctors: doctorImportSchema,
  student_groups: groupImportSchema,
  students: studentImportSchema,
  courses: courseImportSchema,
  sessions: sessionImportSchema,
  enrollments: enrollmentImportSchema,
  doctor_unavailability: doctorUnavailabilityImportSchema,
  room_unavailability: roomUnavailabilityImportSchema,
} as const;

function readNumber(
  raw: ImportSourceRow,
  values: ImportNormalizedValues,
  errors: ImportRowError[],
  key: string,
): void {
  const input = text(raw, key);

  if (!input) {
    return;
  }

  const parsed = parseNumberValue(input);

  if (parsed === undefined) {
    addError(errors, 'invalidNumber', key, input);
    return;
  }

  values[key] = parsed;
}

function readBoolean(
  raw: ImportSourceRow,
  values: ImportNormalizedValues,
  errors: ImportRowError[],
  key: string,
  fallback: boolean,
): void {
  const input = text(raw, key);

  if (!input) {
    values[key] = fallback;
    return;
  }

  const parsed = parseBoolean(input);

  if (parsed === undefined) {
    addError(errors, 'invalidBoolean', key, input);
    values[key] = fallback;
    return;
  }

  values[key] = parsed;
}

function readOptionalText(
  raw: ImportSourceRow,
  values: ImportNormalizedValues,
  key: string,
): void {
  const input = text(raw, key);

  if (input) {
    values[key] = input;
  }
}

function readRequiredText(
  raw: ImportSourceRow,
  values: ImportNormalizedValues,
  key: string,
): void {
  const input = text(raw, key);

  if (input) {
    values[key] = input;
  }
}

function readEnum(
  raw: ImportSourceRow,
  values: ImportNormalizedValues,
  errors: ImportRowError[],
  key: string,
  parser: (value: string | undefined) => string | undefined,
  fallback: string,
): void {
  const input = text(raw, key);

  if (!input) {
    values[key] = fallback;
    return;
  }

  const parsed = parser(input);

  if (!parsed) {
    addError(errors, 'invalidValue', key, input);
    values[key] = fallback;
    return;
  }

  values[key] = parsed;
}

function readWeekday(
  raw: ImportSourceRow,
  values: ImportNormalizedValues,
  errors: ImportRowError[],
  key: string,
): void {
  const input = text(raw, key);

  if (!input) {
    return;
  }

  const parsed = parseWeekday(input);

  if (parsed === undefined) {
    addError(errors, 'invalidWeekday', key, input);
    return;
  }

  values[key] = parsed;
}

function readDate(
  raw: ImportSourceRow,
  values: ImportNormalizedValues,
  errors: ImportRowError[],
  key: string,
): void {
  const input = text(raw, key);

  if (!input) {
    return;
  }

  const parsed = parseDateValue(input);

  if (!parsed) {
    addError(errors, 'invalidDate', key, input);
    return;
  }

  values[key] = parsed;
}

function readListValue(
  raw: ImportSourceRow,
  values: ImportNormalizedValues,
  key: string,
): void {
  const input = text(raw, key);

  if (input) {
    values[key] = splitList(input);
  }
}

function resolveReference(
  values: ImportNormalizedValues,
  errors: ImportRowError[],
  options: {
    raw: ImportSourceRow;
    rawKey: string;
    valueKey: string;
    map: Map<string, string>;
    errorCode: string;
    required?: boolean;
  },
): string | undefined {
  const input = text(options.raw, options.rawKey);

  if (!input) {
    if (options.required) {
      addError(errors, 'required', options.rawKey);
    }

    return undefined;
  }

  const resolved = options.map.get(input.toLowerCase());

  if (!resolved) {
    addError(errors, options.errorCode, options.rawKey, input);
    return undefined;
  }

  values[options.valueKey] = resolved;
  return resolved;
}

function summaryFromRaw(entity: DataEntity, raw: ImportSourceRow): string[] {
  const keys: Record<DataEntity, string[]> = {
    buildings: ['code', 'name', 'campus'],
    rooms: ['code', 'name', 'building_code'],
    doctors: ['full_name', 'email', 'department'],
    student_groups: ['code', 'name', 'level'],
    students: ['student_number', 'full_name'],
    courses: ['code', 'name', 'department'],
    sessions: ['course_code', 'doctor_email', 'group_codes'],
    enrollments: ['course_code', 'group_code', 'student_number'],
    doctor_unavailability: ['doctor_email', 'weekday', 'specific_date'],
    room_unavailability: ['room_code', 'weekday', 'specific_date'],
  };

  return keys[entity]
    .map((key) => text(raw, key))
    .filter((value): value is string => Boolean(value))
    .slice(0, 3);
}

function entityUniqueKey(
  entity: DataEntity,
  values: ImportNormalizedValues,
): { key: string; field: string } | null {
  if (
    entity === 'buildings' ||
    entity === 'rooms' ||
    entity === 'student_groups' ||
    entity === 'courses'
  ) {
    const code = values['code'];
    return typeof code === 'string' && code
      ? { key: code.toLowerCase(), field: 'code' }
      : null;
  }

  if (entity === 'students') {
    const number = values['student_number'];
    return typeof number === 'string' && number
      ? { key: number.toLowerCase(), field: 'student_number' }
      : null;
  }

  return null;
}

function validateWithSchema(
  entity: DataEntity,
  values: ImportNormalizedValues,
  errors: ImportRowError[],
): void {
  const schema = importSchemas[entity];
  const result = schema.safeParse(values);

  if (result.success) {
    return;
  }

  for (const issue of result.error.issues) {
    const field = issue.path.length > 0 ? String(issue.path[0]) : undefined;
    addFieldErrorOnce(errors, field, issue.message);
  }
}

export function normalizeImportRow(
  entity: DataEntity,
  index: number,
  raw: ImportSourceRow,
  lookups: ImportLookups,
  usedKeys: Set<string>,
): NormalizedImportRow {
  const values: ImportNormalizedValues = {};
  const errors: ImportRowError[] = [];

  switch (entity) {
    case 'buildings': {
      readRequiredText(raw, values, 'code');
      readRequiredText(raw, values, 'name');
      readOptionalText(raw, values, 'name_ar');
      readOptionalText(raw, values, 'campus');
      readNumber(raw, values, errors, 'latitude');
      readNumber(raw, values, errors, 'longitude');
      break;
    }

    case 'rooms': {
      readRequiredText(raw, values, 'code');
      readRequiredText(raw, values, 'name');
      readOptionalText(raw, values, 'name_ar');
      readNumber(raw, values, errors, 'capacity');
      readEnum(raw, values, errors, 'type', parseRoomType, 'hall');
      readNumber(raw, values, errors, 'floor');
      readListValue(raw, values, 'equipment');
      readOptionalText(raw, values, 'notes');
      readBoolean(raw, values, errors, 'active', true);
      resolveReference(values, errors, {
        raw,
        rawKey: 'building_code',
        valueKey: 'building_id',
        map: lookups.buildingsByCode,
        errorCode: 'unknownBuilding',
      });
      break;
    }

    case 'doctors': {
      readRequiredText(raw, values, 'full_name');
      readOptionalText(raw, values, 'full_name_ar');
      readOptionalText(raw, values, 'email');
      readOptionalText(raw, values, 'phone');
      readOptionalText(raw, values, 'department');
      readNumber(raw, values, errors, 'max_hours_per_day');
      if (values['max_hours_per_day'] === undefined) {
        values['max_hours_per_day'] = 6;
      }
      readNumber(raw, values, errors, 'max_sessions_per_day');
      if (values['max_sessions_per_day'] === undefined) {
        values['max_sessions_per_day'] = 6;
      }
      readListValue(raw, values, 'preferred_days');
      readBoolean(raw, values, errors, 'active', true);
      break;
    }

    case 'student_groups': {
      readRequiredText(raw, values, 'code');
      readRequiredText(raw, values, 'name');
      readOptionalText(raw, values, 'name_ar');
      readNumber(raw, values, errors, 'level');
      readNumber(raw, values, errors, 'size');
      readOptionalText(raw, values, 'department');
      break;
    }

    case 'students': {
      readRequiredText(raw, values, 'student_number');
      readRequiredText(raw, values, 'full_name');
      readOptionalText(raw, values, 'email');
      resolveReference(values, errors, {
        raw,
        rawKey: 'group_code',
        valueKey: 'group_id',
        map: lookups.groupsByCode,
        errorCode: 'unknownGroup',
      });
      break;
    }

    case 'courses': {
      readRequiredText(raw, values, 'code');
      readRequiredText(raw, values, 'name');
      readOptionalText(raw, values, 'name_ar');
      readEnum(raw, values, errors, 'type', parseCourseType, 'lecture');
      readNumber(raw, values, errors, 'hours');
      if (values['hours'] === undefined) {
        values['hours'] = 3;
      }
      readNumber(raw, values, errors, 'level');
      readOptionalText(raw, values, 'department');
      readBoolean(raw, values, errors, 'requires_lab', false);
      break;
    }

    case 'sessions': {
      const courseId = resolveReference(values, errors, {
        raw,
        rawKey: 'course_code',
        valueKey: 'course_id',
        map: lookups.coursesByCode,
        errorCode: 'unknownCourse',
        required: true,
      });
      void courseId;
      resolveReference(values, errors, {
        raw,
        rawKey: 'doctor_email',
        valueKey: 'doctor_id',
        map: lookups.doctorsByEmail,
        errorCode: 'unknownDoctor',
      });
      readEnum(raw, values, errors, 'kind', parseSessionKind, 'lecture');
      readNumber(raw, values, errors, 'duration_periods');
      if (values['duration_periods'] === undefined) {
        values['duration_periods'] = 1;
      }
      readNumber(raw, values, errors, 'expected_students');
      readEnum(
        raw,
        values,
        errors,
        'required_room_type',
        parseRoomType,
        'hall',
      );
      if (!text(raw, 'required_room_type')) {
        delete values['required_room_type'];
      }
      readBoolean(raw, values, errors, 'locked', false);
      readWeekday(raw, values, errors, 'fixed_day');
      readNumber(raw, values, errors, 'fixed_period');
      readOptionalText(raw, values, 'notes');
      readListValue(raw, values, 'group_codes');

      const groupCodes = Array.isArray(values['group_codes'])
        ? (values['group_codes'] as string[])
        : [];
      const groupIds: string[] = [];

      for (const code of groupCodes) {
        const groupId = lookups.groupsByCode.get(code.toLowerCase());

        if (!groupId) {
          addError(errors, 'unknownGroup', 'group_codes', code);
        } else {
          groupIds.push(groupId);
        }
      }

      if (groupCodes.length === 0) {
        addError(errors, 'required', 'group_codes');
      }

      if (groupIds.length > 0) {
        values['group_ids'] = groupIds;
      }
      break;
    }

    case 'enrollments': {
      const courseId = resolveReference(values, errors, {
        raw,
        rawKey: 'course_code',
        valueKey: 'course_id',
        map: lookups.coursesByCode,
        errorCode: 'unknownCourse',
        required: true,
      });
      void courseId;
      const groupCode = text(raw, 'group_code');
      const studentNumber = text(raw, 'student_number');

      if (Boolean(groupCode) === Boolean(studentNumber)) {
        addError(errors, 'exactlyOne', 'group_code');
      } else if (groupCode) {
        const groupId = lookups.groupsByCode.get(groupCode.toLowerCase());
        if (!groupId) {
          addError(errors, 'unknownGroup', 'group_code', groupCode);
        } else {
          values['group_id'] = groupId;
        }
      } else if (studentNumber) {
        const studentId = lookups.studentsByNumber.get(studentNumber.toLowerCase());
        if (!studentId) {
          addError(errors, 'unknownStudent', 'student_number', studentNumber);
        } else {
          values['student_id'] = studentId;
        }
      }
      break;
    }

    case 'doctor_unavailability': {
      resolveReference(values, errors, {
        raw,
        rawKey: 'doctor_email',
        valueKey: 'doctor_id',
        map: lookups.doctorsByEmail,
        errorCode: 'unknownDoctor',
        required: true,
      });
      readWeekday(raw, values, errors, 'weekday');
      readDate(raw, values, errors, 'specific_date');
      readNumber(raw, values, errors, 'period_start');
      readNumber(raw, values, errors, 'period_end');
      readOptionalText(raw, values, 'reason');
      break;
    }

    case 'room_unavailability': {
      resolveReference(values, errors, {
        raw,
        rawKey: 'room_code',
        valueKey: 'room_id',
        map: lookups.roomsByCode,
        errorCode: 'unknownRoom',
        required: true,
      });
      readWeekday(raw, values, errors, 'weekday');
      readDate(raw, values, errors, 'specific_date');
      readNumber(raw, values, errors, 'period_start');
      readNumber(raw, values, errors, 'period_end');
      readOptionalText(raw, values, 'reason');
      break;
    }
  }

  readListValue(raw, values, 'preferred_days');

  if (entity === 'doctors' && Array.isArray(values['preferred_days'])) {
    const days = values['preferred_days'] as string[];

    if (days.length > 0) {
      const parsedDays: number[] = [];
      for (const day of days) {
        const parsed = parseWeekday(day);
        if (parsed === undefined) {
          addError(errors, 'invalidWeekday', 'preferred_days', day);
        } else {
          parsedDays.push(parsed);
        }
      }
      values['preferred_days'] = parsedDays;
    } else {
      delete values['preferred_days'];
    }
  }

  validateWithSchema(entity, values, errors);

  const unique = entityUniqueKey(entity, values);

  if (unique) {
    if (lookups.existingKeys.has(unique.key)) {
      addError(errors, 'alreadyExists', unique.field);
    } else if (usedKeys.has(unique.key)) {
      addError(errors, 'duplicateInFile', unique.field);
    } else {
      usedKeys.add(unique.key);
    }
  }

  if (entity === 'enrollments') {
    const courseId = values['course_id'];
    const target = values['group_id'] ?? values['student_id'];

    if (typeof courseId === 'string' && typeof target === 'string') {
      const enrollmentKey = `${courseId}:${target}`;

      if (lookups.enrollmentKeys.has(enrollmentKey)) {
        addError(errors, 'alreadyExists', 'course_id');
      } else {
        lookups.enrollmentKeys.add(enrollmentKey);
      }
    }
  }

  return {
    index,
    values,
    summary: summaryFromRaw(entity, raw),
    errors,
  };
}

export function importRowInvalid(row: NormalizedImportRow): boolean {
  return row.errors.length > 0;
}
