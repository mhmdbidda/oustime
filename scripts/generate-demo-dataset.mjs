/**
 * Generates the realistic bilingual demo dataset used by the in-app seeder
 * and by scripts/seed-demo.mjs.
 *
 * Run: node scripts/generate-demo-dataset.mjs
 * Output: supabase/seed/demo-dataset.json
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const departments = [
  { en: 'Computer Science', ar: 'علوم الحاسب', prefix: 'CS' },
  { en: 'Software Engineering', ar: 'هندسة البرمجيات', prefix: 'SE' },
  { en: 'Electrical Engineering', ar: 'الهندسة الكهربائية', prefix: 'EE' },
  { en: 'Mechanical Engineering', ar: 'الهندسة الميكانيكية', prefix: 'ME' },
  { en: 'Mathematics', ar: 'الرياضيات', prefix: 'MATH' },
  { en: 'Physics', ar: 'الفيزياء', prefix: 'PHYS' },
  { en: 'Business Administration', ar: 'إدارة الأعمال', prefix: 'BUS' },
  { en: 'English Language', ar: 'اللغة الإنجليزية', prefix: 'ENG' },
];

const firstNames = [
  { en: 'Ahmed', ar: 'أحمد', slug: 'ahmed' },
  { en: 'Sara', ar: 'سارة', slug: 'sara' },
  { en: 'Khalid', ar: 'خالد', slug: 'khalid' },
  { en: 'Noura', ar: 'نورة', slug: 'noura' },
  { en: 'Omar', ar: 'عمر', slug: 'omar' },
  { en: 'Layla', ar: 'ليلى', slug: 'layla' },
  { en: 'Faisal', ar: 'فيصل', slug: 'faisal' },
  { en: 'Hessa', ar: 'حصة', slug: 'hessa' },
  { en: 'Yousef', ar: 'يوسف', slug: 'yousef' },
  { en: 'Maryam', ar: 'مريم', slug: 'maryam' },
];

const lastNames = [
  { en: 'Al-Qahtani', ar: 'القحطاني', slug: 'alqahtani' },
  { en: 'Al-Otaibi', ar: 'العتيبي', slug: 'alotaibi' },
  { en: 'Al-Harbi', ar: 'الحربي', slug: 'alharbi' },
  { en: 'Al-Zahrani', ar: 'الزهراني', slug: 'alzahrani' },
  { en: 'Al-Ghamdi', ar: 'الغامدي', slug: 'alghamdi' },
  { en: 'Al-Dossari', ar: 'الدوسري', slug: 'aldossari' },
  { en: 'Al-Shehri', ar: 'الشهري', slug: 'alshehri' },
  { en: 'Al-Mutairi', ar: 'المطيري', slug: 'almutairi' },
  { en: 'Al-Anazi', ar: 'العنزي', slug: 'alanazi' },
  { en: 'Al-Shammari', ar: 'الشمري', slug: 'alshammari' },
];

const buildings = [
  {
    code: 'MAIN',
    name: 'Main Building',
    name_ar: 'المبنى الرئيسي',
    campus: 'North Campus',
    latitude: 24.7136,
    longitude: 46.6753,
  },
  {
    code: 'ENG',
    name: 'Engineering Building',
    name_ar: 'مبنى الهندسة',
    campus: 'North Campus',
    latitude: 24.7151,
    longitude: 46.6771,
  },
  {
    code: 'SCI',
    name: 'Science Complex',
    name_ar: 'مجمع العلوم',
    campus: 'North Campus',
    latitude: 24.7142,
    longitude: 46.6738,
  },
  {
    code: 'BUS',
    name: 'Business School',
    name_ar: 'كلية إدارة الأعمال',
    campus: 'East Campus',
    latitude: 24.7119,
    longitude: 46.6802,
  },
  {
    code: 'MED',
    name: 'Medical Sciences Building',
    name_ar: 'مبنى العلوم الطبية',
    campus: 'South Campus',
    latitude: 24.7088,
    longitude: 46.6744,
  },
  {
    code: 'HUM',
    name: 'Humanities and Library',
    name_ar: 'المكتبة والعلوم الإنسانية',
    campus: 'East Campus',
    latitude: 24.7126,
    longitude: 46.6816,
  },
];

const roomSpecs = [
  ['MAIN-101', 'Main Auditorium', 'القاعة الرئيسية', 'MAIN', 250, 'hall', 0, ['projector', 'audio', 'microphone']],
  ['MAIN-102', 'Main Lecture Hall', 'قاعة المحاضرات الرئيسية', 'MAIN', 180, 'hall', 1, ['projector', 'whiteboard']],
  ['MAIN-201', 'Main Seminar Room', 'قاعة الندوات الرئيسية', 'MAIN', 45, 'seminar', 2, ['projector', 'whiteboard', 'video']],
  ['MAIN-LAB-1', 'Computer Teaching Lab', 'مختبر الحاسب التعليمي', 'MAIN', 35, 'lab', 1, ['computers', 'projector', 'smartboard']],
  ['MAIN-301', 'Executive Hall', 'القاعة التنفيذية', 'MAIN', 120, 'hall', 3, ['projector', 'audio']],
  ['ENG-101', 'Engineering Hall A', 'قاعة الهندسة أ', 'ENG', 160, 'hall', 0, ['projector', 'whiteboard']],
  ['ENG-102', 'Engineering Hall B', 'قاعة الهندسة ب', 'ENG', 140, 'hall', 1, ['projector', 'whiteboard']],
  ['ENG-LAB-1', 'Electronics Lab', 'مختبر الإلكترونيات', 'ENG', 30, 'lab', 2, ['lab_benches', 'oscilloscopes', 'computers']],
  ['ENG-LAB-2', 'Robotics Lab', 'مختبر الروبوتات', 'ENG', 30, 'lab', 2, ['robotics_kits', 'computers', 'workbenches']],
  ['ENG-201', 'Engineering Seminar Room', 'قاعة ندوات الهندسة', 'ENG', 50, 'seminar', 2, ['projector', 'whiteboard']],
  ['SCI-101', 'Science Auditorium', 'مدرج العلوم', 'SCI', 200, 'hall', 0, ['projector', 'audio']],
  ['SCI-102', 'Science Lecture Hall', 'قاعة محاضرات العلوم', 'SCI', 150, 'hall', 1, ['projector', 'whiteboard']],
  ['SCI-LAB-1', 'Physics Lab', 'مختبر الفيزياء', 'SCI', 32, 'lab', 2, ['lab_benches', 'measuring_instruments']],
  ['SCI-LAB-2', 'Chemistry Lab', 'مختبر الكيمياء', 'SCI', 32, 'lab', 2, ['lab_benches', 'fume_hoods']],
  ['SCI-201', 'Science Seminar Room', 'قاعة ندوات العلوم', 'SCI', 40, 'seminar', 2, ['projector', 'whiteboard']],
  ['BUS-101', 'Business Auditorium', 'مدرج إدارة الأعمال', 'BUS', 220, 'hall', 0, ['projector', 'audio']],
  ['BUS-102', 'Business Lecture Hall', 'قاعة محاضرات إدارة الأعمال', 'BUS', 160, 'hall', 1, ['projector', 'whiteboard']],
  ['BUS-201', 'Case Study Room', 'قاعة دراسة الحالات', 'BUS', 45, 'seminar', 2, ['whiteboard', 'video']],
  ['BUS-301', 'Board Room', 'قاعة الاجتماعات', 'BUS', 35, 'seminar', 3, ['video', 'projector']],
  ['BUS-LAB-1', 'Business Analytics Lab', 'مختبر تحليلات الأعمال', 'BUS', 40, 'lab', 1, ['computers', 'projector', 'smartboard']],
  ['MED-101', 'Medical Auditorium', 'مدرج العلوم الطبية', 'MED', 180, 'hall', 0, ['projector', 'audio']],
  ['MED-102', 'Medical Lecture Hall', 'قاعة محاضرات العلوم الطبية', 'MED', 120, 'hall', 1, ['projector', 'whiteboard']],
  ['MED-LAB-1', 'Anatomy Lab', 'مختبر التشريح', 'MED', 30, 'lab', 2, ['lab_benches', 'models']],
  ['MED-LAB-2', 'Clinical Skills Lab', 'مختبر المهارات السريرية', 'MED', 30, 'lab', 2, ['medical_beds', 'models']],
  ['MED-201', 'Medical Seminar Room', 'قاعة ندوات العلوم الطبية', 'MED', 40, 'seminar', 2, ['projector', 'whiteboard']],
  ['HUM-101', 'Humanities Auditorium', 'مدرج العلوم الإنسانية', 'HUM', 200, 'hall', 0, ['projector', 'audio']],
  ['HUM-102', 'Humanities Lecture Hall', 'قاعة محاضرات العلوم الإنسانية', 'HUM', 120, 'hall', 1, ['projector', 'whiteboard']],
  ['HUM-201', 'Language Seminar Room', 'قاعة ندوات اللغات', 'HUM', 50, 'seminar', 2, ['whiteboard', 'audio']],
  ['HUM-301', 'Reading Room', 'قاعة القراءة', 'HUM', 40, 'seminar', 3, ['whiteboard']],
  ['HUM-LAB-1', 'Language Lab', 'مختبر اللغات', 'HUM', 35, 'lab', 1, ['computers', 'headsets', 'smartboard']],
];

const courseSpecs = {
  CS: [
    ['CS101', 'Introduction to Programming', 'مقدمة في البرمجة', true],
    ['CS201', 'Data Structures', 'هياكل البيانات', true],
    ['CS202', 'Discrete Structures', 'التراكيب المتقطعة', false],
    ['CS301', 'Algorithms', 'الخوارزميات', false],
    ['CS302', 'Databases', 'قواعد البيانات', true],
    ['CS401', 'Operating Systems', 'نظم التشغيل', true],
    ['CS402', 'Computer Networks', 'شبكات الحاسب', true],
    ['CS403', 'Artificial Intelligence', 'الذكاء الاصطناعي', true],
  ],
  SE: [
    ['SE201', 'Web Development', 'تطوير الويب', true],
    ['SE202', 'Mobile Application Development', 'تطوير تطبيقات الجوال', true],
    ['SE203', 'Software Testing', 'اختبار البرمجيات', true],
    ['SE301', 'Requirements Engineering', 'هندسة المتطلبات', false],
    ['SE302', 'Software Architecture', 'معمارية البرمجيات', false],
    ['SE303', 'Human-Computer Interaction', 'التفاعل بين الإنسان والحاسب', true],
    ['SE401', 'DevOps Engineering', 'هندسة ديفوبس', true],
  ],
  EE: [
    ['EE101', 'Electrical Circuits I', 'الدوائر الكهربائية ١', true],
    ['EE102', 'Electrical Circuits II', 'الدوائر الكهربائية ٢', true],
    ['EE201', 'Digital Logic Design', 'تصميم المنطق الرقمي', true],
    ['EE202', 'Signals and Systems', 'الإشارات والنظم', false],
    ['EE301', 'Electromagnetics', 'الكهرومغناطيسية', false],
    ['EE302', 'Power Systems', 'أنظمة الطاقة', true],
    ['EE401', 'Control Systems', 'أنظمة التحكم', false],
    ['EE402', 'Microprocessors', 'المعالجات الدقيقة', true],
  ],
  ME: [
    ['ME101', 'Engineering Statics', 'الاستاتيكا الهندسية', false],
    ['ME102', 'Engineering Dynamics', 'الديناميكا الهندسية', false],
    ['ME201', 'Thermodynamics', 'الديناميكا الحرارية', true],
    ['ME202', 'Fluid Mechanics', 'ميكانيكا الموائع', true],
    ['ME301', 'Materials Science', 'علم المواد', true],
    ['ME302', 'Machine Design', 'تصميم الآلات', false],
    ['ME401', 'Heat Transfer', 'انتقال الحرارة', true],
    ['ME402', 'Manufacturing Processes', 'عمليات التصنيع', true],
  ],
  MATH: [
    ['MATH101', 'Calculus I', 'التفاضل والتكامل ١', false],
    ['MATH102', 'Calculus II', 'التفاضل والتكامل ٢', false],
    ['MATH201', 'Linear Algebra', 'الجبر الخطي', false],
    ['MATH202', 'Discrete Mathematics', 'الرياضيات المتقطعة', false],
    ['MATH203', 'Probability and Statistics', 'الاحتمالات والإحصاء', false],
    ['MATH301', 'Numerical Methods', 'الطرق العددية', true],
    ['MATH302', 'Differential Equations', 'المعادلات التفاضلية', false],
    ['MATH401', 'Real Analysis', 'التحليل الحقيقي', false],
  ],
  PHYS: [
    ['PHYS101', 'General Physics I', 'الفيزياء العامة ١', true],
    ['PHYS102', 'General Physics II', 'الفيزياء العامة ٢', true],
    ['PHYS201', 'Classical Mechanics', 'الميكانيكا الكلاسيكية', false],
    ['PHYS202', 'Electromagnetism', 'الكهرومغناطيسية', false],
    ['PHYS301', 'Quantum Mechanics', 'ميكانيكا الكم', false],
    ['PHYS302', 'Statistical Physics', 'الفيزياء الإحصائية', false],
    ['PHYS401', 'Optics', 'البصريات', true],
    ['PHYS402', 'Astronomy', 'الفلك', false],
  ],
  BUS: [
    ['BUS101', 'Principles of Management', 'مبادئ الإدارة', false],
    ['BUS102', 'Financial Accounting', 'المحاسبة المالية', false],
    ['BUS201', 'Marketing', 'التسويق', false],
    ['BUS202', 'Microeconomics', 'الاقتصاد الجزئي', false],
    ['BUS301', 'Organizational Behavior', 'السلوك التنظيمي', false],
    ['BUS302', 'Business Analytics', 'تحليلات الأعمال', true],
    ['BUS401', 'Entrepreneurship', 'ريادة الأعمال', false],
  ],
  ENG: [
    ['ENG101', 'Academic Writing', 'الكتابة الأكاديمية', false],
    ['ENG102', 'Technical Communication', 'التواصل التقني', false],
    ['ENG201', 'English Literature', 'الأدب الإنجليزي', false],
    ['ENG202', 'Translation Studies', 'دراسات الترجمة', false],
    ['ENG301', 'Applied Linguistics', 'اللسانيات التطبيقية', false],
    ['ENG401', 'Business English', 'الإنجليزية للأعمال', false],
  ],
};

const departmentsByName = new Map(departments.map((department) => [department.en, department]));

const doctors = [];
for (let index = 0; index < 40; index += 1) {
  const first = firstNames[index % firstNames.length];
  const last = lastNames[Math.floor(index / firstNames.length) % lastNames.length];
  const department = departments[index % departments.length];
  const preferredDays =
    index % 4 === 0 ? [0, 2, 4] : index % 5 === 0 ? [1, 3] : [];

  doctors.push({
    full_name: `${first.en} ${last.en}`,
    full_name_ar: `${first.ar} ${last.ar}`,
    email: `${first.slug}.${last.slug}@university.edu`,
    phone: `+9665000${String(10000 + index).slice(-5)}`,
    department: department.en,
    max_hours_per_day: 6 + (index % 4) * 2,
    max_sessions_per_day: 4 + (index % 3),
    preferred_days: preferredDays,
    active: index % 17 !== 0,
  });
}

const doctorsByDepartment = new Map();
for (const doctor of doctors) {
  const list = doctorsByDepartment.get(doctor.department) ?? [];
  list.push(doctor);
  doctorsByDepartment.set(doctor.department, list);
}

const rooms = roomSpecs.map(
  ([code, name, name_ar, building_code, capacity, type, floor, equipment]) => ({
    code,
    name,
    name_ar,
    building_code,
    capacity,
    type,
    floor,
    equipment,
    notes: null,
    active: true,
  }),
);

const groupSections = [
  { en: 'A', ar: 'أ' },
  { en: 'B', ar: 'ب' },
  { en: 'C', ar: 'ج' },
];

const studentGroups = [];
for (let level = 1; level <= 8; level += 1) {
  const sections = level === 1 ? [...groupSections, { en: 'D', ar: 'د' }] : groupSections;

  for (const section of sections) {
    studentGroups.push({
      code: `L${level}-${section.en}`,
      name: `Level ${level} — Section ${section.en}`,
      name_ar: `المستوى ${level} — الشعبة ${section.ar}`,
      level,
      size: 28 + level * 2 + (section.en.charCodeAt(0) - 65) * 2,
      department: null,
    });
  }
}

const groupsByLevel = new Map();
for (const group of studentGroups) {
  const list = groupsByLevel.get(group.level) ?? [];
  list.push(group);
  groupsByLevel.set(group.level, list);
}

const courses = [];
let courseIndex = 0;

for (const department of departments) {
  const specs = courseSpecs[department.prefix];

  specs.forEach(([code, name, name_ar, requires_lab], departmentCourseIndex) => {
    const level = (courseIndex % 8) + 1;
    const type = requires_lab && departmentCourseIndex % 5 === 4 ? 'lab' : departmentCourseIndex % 7 === 6 ? 'seminar' : 'lecture';

    courses.push({
      code,
      name,
      name_ar,
      type,
      hours: requires_lab ? 4 : 3,
      level,
      department: department.en,
      requires_lab,
    });

    courseIndex += 1;
  });
}

const sessions = [];
const enrollments = [];

courses.forEach((course, index) => {
  const levelGroups = groupsByLevel.get(course.level) ?? [];
  const departmentDoctors = doctorsByDepartment.get(course.department) ?? [];
  const department = departmentsByName.get(course.department);
  const departmentCourses = courses.filter((item) => item.department === course.department);
  const departmentCourseIndex = departmentCourses.findIndex((item) => item.code === course.code);
  const doctor = departmentDoctors[departmentCourseIndex % departmentDoctors.length];
  const lectureStudents = levelGroups.reduce((total, group) => total + group.size, 0);
  const locked = index % 17 === 5;
  const fixedDay = locked ? index % 5 : null;
  const fixedPeriod = locked ? index % 4 : null;

  sessions.push({
    course_code: course.code,
    doctor_email: doctor?.email ?? null,
    kind: 'lecture',
    group_codes: levelGroups.map((group) => group.code),
    duration_periods: 1,
    expected_students: lectureStudents,
    required_room_type: lectureStudents > 120 ? 'hall' : 'seminar',
    locked,
    fixed_day: fixedDay,
    fixed_period: fixedPeriod,
    notes: null,
  });

  for (const group of levelGroups) {
    enrollments.push({ course_code: course.code, group_code: group.code });
  }

  if (course.requires_lab) {
    for (const group of levelGroups) {
      sessions.push({
        course_code: course.code,
        doctor_email: doctor?.email ?? null,
        kind: 'lab',
        group_codes: [group.code],
        duration_periods: 1,
        expected_students: group.size,
        required_room_type: 'lab',
        locked: false,
        fixed_day: null,
        fixed_period: null,
        notes: `${course.code} lab — ${group.code}`,
      });
    }
  }

  // One final exam per course, taken by every group enrolled in the course
  // (the same groups as the lecture above) with the same doctor. Written
  // exams sit in halls, run 2 periods for 3-hour courses and 3 periods for
  // 4-hour (lab) courses, and are never fixed: exam days are offsets from
  // exam_config.start_date, which has no 0-6 weekday limit. The duration
  // rule depends only on course hours so the backfill RPC in migration
  // 20261209000600 can reproduce exactly these sessions from stored rows.
  sessions.push({
    course_code: course.code,
    doctor_email: doctor?.email ?? null,
    kind: 'exam',
    group_codes: levelGroups.map((group) => group.code),
    duration_periods: course.hours >= 4 ? 3 : 2,
    expected_students: lectureStudents,
    required_room_type: 'hall',
    locked: false,
    fixed_day: null,
    fixed_period: null,
    notes: `${course.code} final exam`,
  });

  if (!department) {
    throw new Error(`Unknown department for ${course.code}`);
  }
});

const doctorUnavailability = [
  [0, 0, 0, 1, 'Research meeting'],
  [7, 1, 0, 1, 'Department committee'],
  [13, 2, 2, 4, 'Clinical duty'],
  [21, 3, 4, 5, 'Conference travel'],
  [28, 4, 0, 1, 'Advising hours'],
  [33, 0, 2, 3, 'Laboratory supervision'],
  [36, 2, 5, 5, 'External examiner'],
  [39, 1, 3, 4, 'Research collaboration'],
].map(([doctorIndex, weekday, period_start, period_end, reason]) => ({
  doctor_email: doctors[doctorIndex].email,
  weekday,
  specific_date: null,
  period_start,
  period_end,
  reason,
}));

doctorUnavailability.push({
  doctor_email: doctors[4].email,
  weekday: null,
  specific_date: '2026-11-17',
  period_start: 2,
  period_end: 5,
  reason: 'Medical leave',
});

const roomUnavailability = [
  ['SCI-LAB-1', 3, 0, 2, 'Laboratory maintenance'],
  ['BUS-201', 1, 3, 5, 'Executive workshop'],
  ['MED-LAB-2', 2, 0, 3, 'Equipment calibration'],
  ['HUM-301', 0, 4, 5, 'Library event'],
  ['ENG-LAB-2', 4, 2, 4, 'Robotics competition'],
  ['MAIN-101', 2, 0, 1, 'University ceremony'],
].map(([room_code, weekday, period_start, period_end, reason]) => ({
  room_code,
  weekday,
  specific_date: null,
  period_start,
  period_end,
  reason,
}));

roomUnavailability.push({
  room_code: 'SCI-101',
  weekday: null,
  specific_date: '2026-12-02',
  period_start: null,
  period_end: null,
  reason: 'National holiday',
});

if (doctors.length !== 40) throw new Error('Expected 40 doctors');
if (rooms.length !== 30) throw new Error('Expected 30 rooms');
if (studentGroups.length !== 25) throw new Error('Expected 25 groups');
if (courses.length !== 60) throw new Error('Expected 60 courses');

// Demo exam period: three weeks starting Sunday 2026-12-13 (the first day
// of the teaching week), three exam slots per day so the longest exam
// (3 periods) fits inside one day, a 60-minute minimum gap between exams
// for the same student, and at most two exams per student per day. The
// seed_demo_data and seed_demo_exam_data RPCs upsert these values into
// exam_config (every organization already has a default row).
const examConfig = {
  start_date: '2026-12-13',
  end_date: '2026-12-31',
  slots_per_day: 3,
  min_gap_minutes: 60,
  max_exams_per_day: 2,
};

const dataset = {
  buildings,
  rooms,
  doctors,
  student_groups: studentGroups,
  courses,
  sessions,
  enrollments,
  doctor_unavailability: doctorUnavailability,
  room_unavailability: roomUnavailability,
  exam_config: examConfig,
};

const outputPath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'supabase',
  'seed',
  'demo-dataset.json',
);

await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(dataset, null, 2)}\n`, 'utf8');

const examSessionCount = sessions.filter((session) => session.kind === 'exam').length;

console.warn(
  `Demo dataset written to ${outputPath}: ` +
    `${doctors.length} doctors, ${courses.length} courses, ` +
    `${studentGroups.length} groups, ${rooms.length} rooms, ` +
    `${sessions.length} sessions (${examSessionCount} exams), ` +
    `${enrollments.length} enrollments.`,
);
