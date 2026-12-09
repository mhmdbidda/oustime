import { z } from 'zod';
import { DATA_ENTITIES, type DataEntity } from '@/lib/data/types';

const uuidSchema = z.string().uuid('generic');

const optionalText = (max: number) =>
  z.string().trim().max(max, 'tooLong').optional();

const optionalEmail = z
  .string()
  .trim()
  .max(254, 'tooLong')
  .email('email')
  .optional();

const optionalNumber = (min: number, max: number, integer = false) => {
  const schema = integer
    ? z.number().int('integer')
    : z.number();

  return schema.min(min, 'numberRange').max(max, 'numberRange').optional();
};

const requiredNumber = (min: number, max: number, integer = false) => {
  const schema = integer
    ? z.number({ invalid_type_error: 'number' }).int('integer')
    : z.number({ invalid_type_error: 'number' });

  return schema.min(min, 'numberRange').max(max, 'numberRange');
};

const codeSchema = z.string().trim().min(1, 'required').max(32, 'code');

const nameSchema = (min: number, max: number) =>
  z.string().trim().min(min, min >= 2 ? 'nameMin' : 'required').max(max, 'tooLong');

const optionalDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'date')
  .optional();

const weekdaySchema = z.number().int('integer').min(0, 'weekday').max(6, 'weekday');

const periodSchema = z.number().int('integer').min(0, 'numberRange').max(20, 'numberRange');

export const dataEntitySchema = z.enum(DATA_ENTITIES);

export const buildingSchema = z.object({
  name: z.string().trim().min(1, 'required').max(160, 'tooLong'),
  nameAr: optionalText(160),
  code: codeSchema,
  campus: optionalText(160),
  latitude: optionalNumber(-90, 90),
  longitude: optionalNumber(-180, 180),
});

export const roomTypeSchema = z.enum(['hall', 'lab', 'seminar', 'online'], {
  errorMap: () => ({ message: 'invalidValue' }),
});

export const roomSchema = z.object({
  name: z.string().trim().min(1, 'required').max(120, 'tooLong'),
  nameAr: optionalText(120),
  code: codeSchema,
  buildingId: uuidSchema.optional(),
  capacity: requiredNumber(1, 5000, true),
  type: roomTypeSchema,
  floor: optionalNumber(-5, 50, true),
  equipment: z
    .array(z.string().trim().min(1, 'required').max(60, 'tooLong'))
    .max(20, 'maxItems')
    .optional(),
  notes: optionalText(500),
  active: z.boolean(),
});

export const doctorSchema = z.object({
  fullName: nameSchema(2, 160),
  fullNameAr: optionalText(160),
  email: optionalEmail,
  phone: optionalText(40),
  department: optionalText(120),
  maxHoursPerDay: requiredNumber(0.5, 24),
  maxSessionsPerDay: requiredNumber(1, 20, true),
  preferredDays: z
    .array(weekdaySchema)
    .max(7, 'maxItems')
    .optional(),
  active: z.boolean(),
});

export const groupSchema = z.object({
  name: z.string().trim().min(1, 'required').max(120, 'tooLong'),
  nameAr: optionalText(120),
  code: codeSchema,
  level: requiredNumber(1, 12, true),
  size: requiredNumber(1, 5000, true),
  department: optionalText(120),
});

export const studentSchema = z.object({
  fullName: nameSchema(2, 160),
  studentNumber: z.string().trim().min(1, 'required').max(64, 'tooLong'),
  email: optionalEmail,
  groupId: uuidSchema.optional(),
});

export const courseTypeSchema = z.enum(['lecture', 'lab', 'seminar'], {
  errorMap: () => ({ message: 'invalidValue' }),
});

export const courseSchema = z.object({
  code: codeSchema,
  name: z.string().trim().min(1, 'required').max(200, 'tooLong'),
  nameAr: optionalText(200),
  type: courseTypeSchema,
  hours: requiredNumber(1, 24, true),
  level: optionalNumber(1, 12, true),
  department: optionalText(120),
  requiresLab: z.boolean(),
});

export const sessionKindSchema = z.enum(['lecture', 'lab', 'section', 'exam'], {
  errorMap: () => ({ message: 'invalidValue' }),
});

export const sessionSchema = z
  .object({
    courseId: uuidSchema,
    doctorId: uuidSchema.optional(),
    kind: sessionKindSchema,
    durationPeriods: requiredNumber(1, 4, true),
    expectedStudents: optionalNumber(1, 5000, true),
    requiredRoomType: roomTypeSchema.optional(),
    locked: z.boolean(),
    fixedDay: weekdaySchema.optional(),
    fixedPeriod: periodSchema.optional(),
    groupIds: z.array(uuidSchema).min(1, 'required').max(30, 'maxItems'),
    notes: optionalText(500),
  })
  .refine(
    (value) => (value.fixedDay === undefined) === (value.fixedPeriod === undefined),
    { path: ['fixedPeriod'], message: 'fixedSlot' },
  );

export const enrollmentSchema = z
  .object({
    courseId: uuidSchema,
    groupId: uuidSchema.optional(),
    studentId: uuidSchema.optional(),
  })
  .refine((value) => Boolean(value.groupId) !== Boolean(value.studentId), {
    path: ['studentId'],
    message: 'exactlyOne',
  });

const unavailabilityShape = {
  weekday: weekdaySchema.optional(),
  specificDate: optionalDate,
  periodStart: periodSchema.optional(),
  periodEnd: periodSchema.optional(),
  reason: optionalText(300),
};

function refineUnavailability<
  T extends {
    weekday?: number;
    specificDate?: string;
    periodStart?: number;
    periodEnd?: number;
  },
>(schema: z.ZodType<T>) {
  return schema
    .refine((value) => value.weekday !== undefined || value.specificDate !== undefined, {
      path: ['weekday'],
      message: 'weeklyOrDate',
    })
    .refine(
      (value) =>
        (value.periodStart === undefined) === (value.periodEnd === undefined),
      { path: ['periodEnd'], message: 'periodRange' },
    )
    .refine(
      (value) =>
        value.periodStart === undefined ||
        value.periodEnd === undefined ||
        value.periodEnd >= value.periodStart,
      { path: ['periodEnd'], message: 'periodRange' },
    );
}

export const doctorUnavailabilitySchema = refineUnavailability(
  z.object({
    doctorId: uuidSchema,
    ...unavailabilityShape,
  }),
);

export const roomUnavailabilitySchema = refineUnavailability(
  z.object({
    roomId: uuidSchema,
    ...unavailabilityShape,
  }),
);

export type BuildingInput = z.infer<typeof buildingSchema>;
export type RoomInput = z.infer<typeof roomSchema>;
export type DoctorInput = z.infer<typeof doctorSchema>;
export type GroupInput = z.infer<typeof groupSchema>;
export type StudentInput = z.infer<typeof studentSchema>;
export type CourseInput = z.infer<typeof courseSchema>;
export type SessionInput = z.infer<typeof sessionSchema>;
export type EnrollmentInput = z.infer<typeof enrollmentSchema>;
export type DoctorUnavailabilityInput = z.infer<typeof doctorUnavailabilitySchema>;
export type RoomUnavailabilityInput = z.infer<typeof roomUnavailabilitySchema>;

export type EntityInputMap = {
  buildings: BuildingInput;
  rooms: RoomInput;
  doctors: DoctorInput;
  student_groups: GroupInput;
  students: StudentInput;
  courses: CourseInput;
  sessions: SessionInput;
  enrollments: EnrollmentInput;
  doctor_unavailability: DoctorUnavailabilityInput;
  room_unavailability: RoomUnavailabilityInput;
};

export type EntityFormState = {
  status: 'idle' | 'error' | 'success';
  code?: string;
  fieldErrors?: Record<string, string>;
  entity?: DataEntity;
};

export const initialEntityFormState: EntityFormState = { status: 'idle' };

export function parseEntityData<T extends DataEntity>(
  entity: T,
  input: Record<string, unknown>,
): z.SafeParseReturnType<EntityInputMap[T], EntityInputMap[T]> {
  const schema = entitySchemas[entity];
  return schema.safeParse(input) as z.SafeParseReturnType<
    EntityInputMap[T],
    EntityInputMap[T]
  >;
}

const entitySchemas = {
  buildings: buildingSchema,
  rooms: roomSchema,
  doctors: doctorSchema,
  student_groups: groupSchema,
  students: studentSchema,
  courses: courseSchema,
  sessions: sessionSchema,
  enrollments: enrollmentSchema,
  doctor_unavailability: doctorUnavailabilitySchema,
  room_unavailability: roomUnavailabilitySchema,
} as const;
