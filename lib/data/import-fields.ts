import { DATA_ENTITIES, type DataEntity } from '@/lib/data/types';

export type ImportFieldDefinition = {
  key: string;
  labelKey: string;
  helpKey?: string;
  required: boolean;
  aliases: string[];
  sample: string;
};

const fields = {
  code: (required = true): ImportFieldDefinition => ({
    key: 'code',
    labelKey: 'fields.code',
    required,
    aliases: ['code', 'room_code', 'building_code', 'رمز', 'الرمز'],
    sample: 'MAIN-101',
  }),
  name: (required = true): ImportFieldDefinition => ({
    key: 'name',
    labelKey: 'fields.name',
    required,
    aliases: ['name', 'name_en', 'english_name', 'الاسم'],
    sample: 'Main Hall',
  }),
  nameAr: (): ImportFieldDefinition => ({
    key: 'name_ar',
    labelKey: 'fields.nameAr',
    required: false,
    aliases: ['name_ar', 'arabic_name', 'name_arabic', 'الاسم_العربي'],
    sample: 'القاعة الرئيسية',
  }),
  active: (): ImportFieldDefinition => ({
    key: 'active',
    labelKey: 'fields.active',
    required: false,
    aliases: ['active', 'is_active', 'enabled', 'مفعل'],
    sample: 'true',
  }),
  notes: (): ImportFieldDefinition => ({
    key: 'notes',
    labelKey: 'fields.notes',
    required: false,
    aliases: ['notes', 'note', 'comments', 'ملاحظات'],
    sample: '',
  }),
  buildingCode: (): ImportFieldDefinition => ({
    key: 'building_code',
    labelKey: 'import.fields.buildingCode',
    helpKey: 'import.help.buildingCode',
    required: false,
    aliases: ['building_code', 'building', 'building_ref', 'رمز_المبنى'],
    sample: 'ENG',
  }),
  groupCode: (): ImportFieldDefinition => ({
    key: 'group_code',
    labelKey: 'import.fields.groupCode',
    helpKey: 'import.help.groupCode',
    required: false,
    aliases: ['group_code', 'group', 'group_ref', 'رمز_المجموعة'],
    sample: 'L1-A',
  }),
  courseCode: (required = true): ImportFieldDefinition => ({
    key: 'course_code',
    labelKey: 'import.fields.courseCode',
    helpKey: 'import.help.courseCode',
    required,
    aliases: ['course_code', 'course', 'course_ref', 'رمز_المقرر'],
    sample: 'CS101',
  }),
  doctorEmail: (required = false): ImportFieldDefinition => ({
    key: 'doctor_email',
    labelKey: 'import.fields.doctorEmail',
    helpKey: 'import.help.doctorEmail',
    required,
    aliases: ['doctor_email', 'doctor', 'doctor_ref', 'email_doctor', 'بريد_عضو_هيئة_التدريس'],
    sample: 'ahmed.alqahtani@university.edu',
  }),
  roomCode: (required = true): ImportFieldDefinition => ({
    key: 'room_code',
    labelKey: 'import.fields.roomCode',
    helpKey: 'import.help.roomCode',
    required,
    aliases: ['room_code', 'room', 'room_ref', 'رمز_القاعة'],
    sample: 'MAIN-101',
  }),
  studentNumber: (): ImportFieldDefinition => ({
    key: 'student_number',
    labelKey: 'fields.studentNumber',
    required: false,
    aliases: ['student_number', 'student_id', 'student', 'رقم_الطالب'],
    sample: '20260001',
  }),
  weekday: (): ImportFieldDefinition => ({
    key: 'weekday',
    labelKey: 'fields.weekday',
    helpKey: 'import.help.weekday',
    required: false,
    aliases: ['weekday', 'day', 'اليوم'],
    sample: 'Wednesday',
  }),
  specificDate: (): ImportFieldDefinition => ({
    key: 'specific_date',
    labelKey: 'fields.specificDate',
    helpKey: 'import.help.specificDate',
    required: false,
    aliases: ['specific_date', 'date', 'التاريخ'],
    sample: '2026-09-16',
  }),
  periodStart: (): ImportFieldDefinition => ({
    key: 'period_start',
    labelKey: 'fields.periodStart',
    helpKey: 'import.help.periodWindow',
    required: false,
    aliases: ['period_start', 'start_period', 'من_الحصة'],
    sample: '1',
  }),
  periodEnd: (): ImportFieldDefinition => ({
    key: 'period_end',
    labelKey: 'fields.periodEnd',
    helpKey: 'import.help.periodWindow',
    required: false,
    aliases: ['period_end', 'end_period', 'إلى_الحصة'],
    sample: '2',
  }),
  reason: (): ImportFieldDefinition => ({
    key: 'reason',
    labelKey: 'fields.reason',
    required: false,
    aliases: ['reason', 'السبب'],
    sample: 'Conference leave',
  }),
} as const;

export const importDefinitions: Record<DataEntity, ImportFieldDefinition[]> = {
  buildings: [
    {
      key: 'code',
      labelKey: 'fields.code',
      required: true,
      aliases: ['code', 'building_code', 'رمز_المبنى'],
      sample: 'MAIN',
    },
    {
      key: 'name',
      labelKey: 'fields.name',
      required: true,
      aliases: ['name', 'name_en', 'building_name', 'اسم_المبنى'],
      sample: 'Main Building',
    },
    fields.nameAr(),
    {
      key: 'campus',
      labelKey: 'fields.campus',
      required: false,
      aliases: ['campus', 'الحرم'],
      sample: 'North Campus',
    },
    {
      key: 'latitude',
      labelKey: 'fields.latitude',
      required: false,
      aliases: ['latitude', 'lat', 'خط_العرض'],
      sample: '24.7136',
    },
    {
      key: 'longitude',
      labelKey: 'fields.longitude',
      required: false,
      aliases: ['longitude', 'lng', 'lon', 'خط_الطول'],
      sample: '46.6753',
    },
  ],
  rooms: [
    {
      key: 'code',
      labelKey: 'fields.code',
      required: true,
      aliases: ['code', 'room_code', 'رمز_القاعة'],
      sample: 'MAIN-101',
    },
    {
      key: 'name',
      labelKey: 'fields.name',
      required: true,
      aliases: ['name', 'room_name', 'اسم_القاعة'],
      sample: 'Main Hall',
    },
    fields.nameAr(),
    fields.buildingCode(),
    {
      key: 'capacity',
      labelKey: 'fields.capacity',
      required: true,
      aliases: ['capacity', 'seats', 'السعة'],
      sample: '120',
    },
    {
      key: 'type',
      labelKey: 'fields.type',
      helpKey: 'import.help.roomType',
      required: false,
      aliases: ['type', 'room_type', 'النوع'],
      sample: 'hall',
    },
    {
      key: 'floor',
      labelKey: 'fields.floor',
      required: false,
      aliases: ['floor', 'الطابق'],
      sample: '1',
    },
    {
      key: 'equipment',
      labelKey: 'fields.equipment',
      helpKey: 'import.help.equipment',
      required: false,
      aliases: ['equipment', 'facilities', 'التجهيزات'],
      sample: 'projector,whiteboard',
    },
    fields.notes(),
    fields.active(),
  ],
  doctors: [
    {
      key: 'full_name',
      labelKey: 'fields.fullName',
      required: true,
      aliases: ['full_name', 'name', 'doctor_name', 'اسم_عضو_هيئة_التدريس'],
      sample: 'Ahmed Al-Qahtani',
    },
    {
      key: 'full_name_ar',
      labelKey: 'fields.fullNameAr',
      required: false,
      aliases: ['full_name_ar', 'name_ar', 'arabic_name', 'الاسم_العربي'],
      sample: 'أحمد القحطاني',
    },
    {
      key: 'email',
      labelKey: 'fields.email',
      required: false,
      aliases: ['email', 'email_address', 'البريد_الإلكتروني'],
      sample: 'ahmed.alqahtani@university.edu',
    },
    {
      key: 'phone',
      labelKey: 'fields.phone',
      required: false,
      aliases: ['phone', 'phone_number', 'mobile', 'الهاتف'],
      sample: '+966500000001',
    },
    {
      key: 'department',
      labelKey: 'fields.department',
      required: false,
      aliases: ['department', 'dept', 'القسم'],
      sample: 'Computer Science',
    },
    {
      key: 'max_hours_per_day',
      labelKey: 'fields.maxHoursPerDay',
      required: false,
      aliases: ['max_hours_per_day', 'max_hours', 'أقصى_ساعات_يوميا'],
      sample: '6',
    },
    {
      key: 'max_sessions_per_day',
      labelKey: 'fields.maxSessionsPerDay',
      required: false,
      aliases: ['max_sessions_per_day', 'max_sessions', 'أقصى_محاضرات_يوميا'],
      sample: '5',
    },
    {
      key: 'preferred_days',
      labelKey: 'fields.preferredDays',
      helpKey: 'import.help.preferredDays',
      required: false,
      aliases: ['preferred_days', 'preferred', 'الأيام_المفضلة'],
      sample: 'Sunday,Tuesday',
    },
    fields.active(),
  ],
  student_groups: [
    {
      key: 'code',
      labelKey: 'fields.code',
      required: true,
      aliases: ['code', 'group_code', 'رمز_المجموعة'],
      sample: 'L1-A',
    },
    {
      key: 'name',
      labelKey: 'fields.name',
      required: true,
      aliases: ['name', 'group_name', 'اسم_المجموعة'],
      sample: 'Level 1 — Section A',
    },
    fields.nameAr(),
    {
      key: 'level',
      labelKey: 'fields.level',
      required: true,
      aliases: ['level', 'year', 'المستوى'],
      sample: '1',
    },
    {
      key: 'size',
      labelKey: 'fields.size',
      required: true,
      aliases: ['size', 'students', 'count', 'عدد_الطلاب'],
      sample: '32',
    },
    {
      key: 'department',
      labelKey: 'fields.department',
      required: false,
      aliases: ['department', 'dept', 'القسم'],
      sample: 'Computer Science',
    },
  ],
  students: [
    {
      key: 'student_number',
      labelKey: 'fields.studentNumber',
      required: true,
      aliases: ['student_number', 'student_id', 'number', 'رقم_الطالب'],
      sample: '20260001',
    },
    {
      key: 'full_name',
      labelKey: 'fields.fullName',
      required: true,
      aliases: ['full_name', 'name', 'student_name', 'اسم_الطالب'],
      sample: 'Layla Al-Harbi',
    },
    {
      key: 'email',
      labelKey: 'fields.email',
      required: false,
      aliases: ['email', 'email_address', 'البريد_الإلكتروني'],
      sample: 'layla.alharbi@student.edu',
    },
    fields.groupCode(),
  ],
  courses: [
    {
      key: 'code',
      labelKey: 'fields.code',
      required: true,
      aliases: ['code', 'course_code', 'رمز_المقرر'],
      sample: 'CS101',
    },
    {
      key: 'name',
      labelKey: 'fields.name',
      required: true,
      aliases: ['name', 'course_name', 'اسم_المقرر'],
      sample: 'Introduction to Programming',
    },
    fields.nameAr(),
    {
      key: 'type',
      labelKey: 'fields.type',
      helpKey: 'import.help.courseType',
      required: false,
      aliases: ['type', 'course_type', 'النوع'],
      sample: 'lecture',
    },
    {
      key: 'hours',
      labelKey: 'fields.hours',
      required: false,
      aliases: ['hours', 'credit_hours', 'الساعات'],
      sample: '3',
    },
    {
      key: 'level',
      labelKey: 'fields.level',
      required: false,
      aliases: ['level', 'year', 'المستوى'],
      sample: '1',
    },
    {
      key: 'department',
      labelKey: 'fields.department',
      required: false,
      aliases: ['department', 'dept', 'القسم'],
      sample: 'Computer Science',
    },
    {
      key: 'requires_lab',
      labelKey: 'fields.requiresLab',
      required: false,
      aliases: ['requires_lab', 'lab', 'needs_lab', 'يتطلب_مختبر'],
      sample: 'true',
    },
  ],
  sessions: [
    fields.courseCode(),
    fields.doctorEmail(false),
    {
      key: 'kind',
      labelKey: 'fields.kind',
      helpKey: 'import.help.sessionKind',
      required: false,
      aliases: ['kind', 'session_kind', 'النوع'],
      sample: 'lecture',
    },
    {
      key: 'group_codes',
      labelKey: 'import.fields.groupCodes',
      helpKey: 'import.help.groupCodes',
      required: true,
      aliases: ['group_codes', 'groups', 'group_code', 'المجموعات'],
      sample: 'L1-A;L1-B',
    },
    {
      key: 'duration_periods',
      labelKey: 'fields.durationPeriods',
      required: false,
      aliases: ['duration_periods', 'duration', 'عدد_الحصص'],
      sample: '1',
    },
    {
      key: 'expected_students',
      labelKey: 'fields.expectedStudents',
      required: false,
      aliases: ['expected_students', 'students', 'عدد_الطلاب'],
      sample: '60',
    },
    {
      key: 'required_room_type',
      labelKey: 'fields.requiredRoomType',
      required: false,
      aliases: ['required_room_type', 'room_type', 'نوع_القاعة'],
      sample: 'lab',
    },
    {
      key: 'locked',
      labelKey: 'fields.locked',
      required: false,
      aliases: ['locked', 'lock', 'مقفل'],
      sample: 'false',
    },
    {
      key: 'fixed_day',
      labelKey: 'fields.fixedDay',
      helpKey: 'import.help.fixedSlot',
      required: false,
      aliases: ['fixed_day', 'day', 'اليوم_الثابت'],
      sample: '',
    },
    {
      key: 'fixed_period',
      labelKey: 'fields.fixedPeriod',
      helpKey: 'import.help.fixedSlot',
      required: false,
      aliases: ['fixed_period', 'period', 'الحصة_الثابتة'],
      sample: '',
    },
    fields.notes(),
  ],
  enrollments: [
    fields.courseCode(),
    {
      key: 'group_code',
      labelKey: 'import.fields.groupCode',
      helpKey: 'import.help.enrollmentTarget',
      required: false,
      aliases: ['group_code', 'group', 'المجموعة'],
      sample: 'L1-A',
    },
    fields.studentNumber(),
  ],
  doctor_unavailability: [
    fields.doctorEmail(true),
    fields.weekday(),
    fields.specificDate(),
    fields.periodStart(),
    fields.periodEnd(),
    fields.reason(),
  ],
  room_unavailability: [
    fields.roomCode(true),
    fields.weekday(),
    fields.specificDate(),
    fields.periodStart(),
    fields.periodEnd(),
    fields.reason(),
  ],
};

export function importTemplateHeaders(entity: DataEntity): string[] {
  return importDefinitions[entity].map((field) => field.key);
}

export function importTemplateRows(entity: DataEntity): string[][] {
  return [importDefinitions[entity].map((field) => field.sample)];
}

export function importFieldKeys(entity: DataEntity): string[] {
  return importDefinitions[entity].map((field) => field.key);
}

export function importEntityOptions(): DataEntity[] {
  return [...DATA_ENTITIES];
}
