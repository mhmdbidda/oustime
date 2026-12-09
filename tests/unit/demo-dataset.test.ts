import { describe, expect, it } from 'vitest';
import dataset from '@/supabase/seed/demo-dataset.json';

type Dict = Record<string, unknown>;

function records(key: string): Dict[] {
  const value = (dataset as Dict)[key];
  return Array.isArray(value) ? (value as Dict[]) : [];
}

function hasArabic(value: unknown): boolean {
  return typeof value === 'string' && /[\u0600-\u06FF]/.test(value);
}

function sortedStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.map((entry) => String(entry)).sort() : [];
}

function examSessions(): Dict[] {
  return records('sessions').filter((session) => session['kind'] === 'exam');
}

describe('demo dataset', () => {
  it('contains the requested realistic volumes', () => {
    expect(records('doctors')).toHaveLength(40);
    expect(records('courses')).toHaveLength(60);
    expect(records('student_groups')).toHaveLength(25);
    expect(records('rooms')).toHaveLength(30);
    expect(records('buildings').length).toBeGreaterThanOrEqual(4);
    expect(records('sessions')).toHaveLength(202);
    expect(records('enrollments').length).toBeGreaterThan(0);
  });

  it('uses unique codes and student-facing identifiers', () => {
    const codes = (key: string, field: string) =>
      records(key).map((row) => String(row[field]).toLowerCase());

    for (const [key, field] of [
      [' buildings'.trim(), 'code'],
      ['rooms', 'code'],
      ['courses', 'code'],
      ['student_groups', 'code'],
    ] as const) {
      const values = codes(key, field);
      expect(new Set(values).size, key).toBe(values.length);
    }

    const emails = records('doctors')
      .map((row) => row['email'])
      .filter((value): value is string => typeof value === 'string')
      .map((value) => value.toLowerCase());
    expect(new Set(emails).size).toBe(emails.length);
  });

  it('includes Arabic names alongside English names', () => {
    for (const key of ['buildings', 'rooms', 'doctors', 'courses', 'student_groups']) {
      const rows = records(key);
      const arabicField = key === 'doctors' ? 'full_name_ar' : 'name_ar';
      const withArabic = rows.filter((row) => hasArabic(row[arabicField]));
      expect(withArabic.length, key).toBe(rows.length);
    }
  });

  it('only references existing buildings, courses, doctors, and groups', () => {
    const buildingCodes = new Set(records('buildings').map((r) => r['code']));
    const courseCodes = new Set(records('courses').map((r) => r['code']));
    const groupCodes = new Set(records('student_groups').map((r) => r['code']));
    const doctorEmails = new Set(
      records('doctors').map((r) => String(r['email']).toLowerCase()),
    );
    const roomCodes = new Set(records('rooms').map((r) => r['code']));

    for (const room of records('rooms')) {
      expect(buildingCodes.has(room['building_code']), String(room['code'])).toBe(true);
    }

    for (const session of records('sessions')) {
      expect(courseCodes.has(session['course_code']), String(session['course_code'])).toBe(true);
      const email = session['doctor_email'];
      if (typeof email === 'string' && email) {
        expect(doctorEmails.has(email.toLowerCase()), email).toBe(true);
      }
      const groups = session['group_codes'];
      if (Array.isArray(groups)) {
        for (const group of groups) {
          expect(groupCodes.has(group), String(group)).toBe(true);
        }
      }
    }

    for (const enrollment of records('enrollments')) {
      expect(courseCodes.has(enrollment['course_code'])).toBe(true);
      expect(groupCodes.has(enrollment['group_code'])).toBe(true);
    }

    for (const block of records('doctor_unavailability')) {
      expect(doctorEmails.has(String(block['doctor_email']).toLowerCase())).toBe(true);
    }

    for (const block of records('room_unavailability')) {
      expect(roomCodes.has(block['room_code'])).toBe(true);
    }
  });

  it('keeps sessions within the schema constraints', () => {
    for (const session of records('sessions')) {
      const groups = session['group_codes'];
      expect(Array.isArray(groups) && groups.length > 0).toBe(true);
      const duration = session['duration_periods'];
      expect(typeof duration === 'number' && duration >= 1 && duration <= 4).toBe(true);
      const fixedDay = session['fixed_day'];
      const fixedPeriod = session['fixed_period'];
      expect((fixedDay === null) === (fixedPeriod === null)).toBe(true);
    }
  });

  it('includes exactly one exam session per course', () => {
    const exams = examSessions();
    const courses = records('courses');

    expect(exams).toHaveLength(courses.length);
    expect(records('sessions')).toHaveLength(exams.length + 142);

    const examsPerCourse = new Map<string, number>();
    for (const exam of exams) {
      const code = String(exam['course_code']);
      examsPerCourse.set(code, (examsPerCourse.get(code) ?? 0) + 1);
    }

    for (const course of courses) {
      expect(examsPerCourse.get(String(course['code'])), String(course['code'])).toBe(1);
    }
  });

  it('gives each exam the lecture doctor, enrolled groups, and cohort size', () => {
    const coursesByCode = new Map(records('courses').map((course) => [String(course['code']), course]));
    const lecturesByCourse = new Map(
      records('sessions')
        .filter((session) => session['kind'] === 'lecture')
        .map((session) => [String(session['course_code']), session]),
    );
    const enrolledGroupsByCourse = new Map<string, string[]>();
    for (const enrollment of records('enrollments')) {
      const code = String(enrollment['course_code']);
      const list = enrolledGroupsByCourse.get(code) ?? [];
      list.push(String(enrollment['group_code']));
      enrolledGroupsByCourse.set(code, list);
    }

    const durations = new Set<number>();

    for (const exam of examSessions()) {
      const code = String(exam['course_code']);
      const course = coursesByCode.get(code);
      const lecture = lecturesByCourse.get(code);

      expect(course, code).toBeDefined();
      expect(lecture, code).toBeDefined();
      if (!course || !lecture) {
        continue;
      }

      expect(exam['doctor_email'], code).toBe(lecture['doctor_email']);
      expect(sortedStrings(exam['group_codes']), code).toEqual(sortedStrings(lecture['group_codes']));
      expect(sortedStrings(exam['group_codes']), code).toEqual(
        [...(enrolledGroupsByCourse.get(code) ?? [])].sort(),
      );
      expect(exam['expected_students'], code).toBe(lecture['expected_students']);

      // 2 periods for 3-hour courses, 3 for 4-hour courses — the same rule
      // the seed_demo_exam_data backfill applies to stored course rows.
      const hours = course['hours'];
      expect(exam['duration_periods'], code).toBe(
        typeof hours === 'number' && hours >= 4 ? 3 : 2,
      );
      if (typeof exam['duration_periods'] === 'number') {
        durations.add(exam['duration_periods']);
      }

      expect(exam['required_room_type'], code).toBe('hall');
      expect(exam['locked'], code).toBe(false);
      expect(exam['fixed_day'], code).toBeNull();
      expect(exam['fixed_period'], code).toBeNull();
      expect(String(exam['notes']), code).toContain('final exam');
    }

    expect([...durations].sort()).toEqual([2, 3]);
  });

  it('ships a demo exam_config that fits the exam sessions', () => {
    const examConfig = ((dataset as Dict)['exam_config'] ?? null) as Dict | null;

    expect(examConfig).not.toBeNull();
    if (!examConfig) {
      return;
    }

    expect(examConfig['start_date']).toBe('2026-12-13');
    expect(examConfig['end_date']).toBe('2026-12-31');
    expect(examConfig['slots_per_day']).toBe(3);
    expect(examConfig['min_gap_minutes']).toBe(60);
    expect(examConfig['max_exams_per_day']).toBe(2);

    const start = Date.parse(String(examConfig['start_date']));
    const end = Date.parse(String(examConfig['end_date']));
    expect(Number.isFinite(start)).toBe(true);
    expect(Number.isFinite(end)).toBe(true);
    expect(end).toBeGreaterThanOrEqual(start);
    // At least two full weeks of exam days.
    expect((end - start) / 86_400_000).toBeGreaterThanOrEqual(13);

    // The longest exam must fit inside a single exam day.
    const slotsPerDay = examConfig['slots_per_day'];
    const maxExamDuration = Math.max(
      ...examSessions().map((exam) => Number(exam['duration_periods'])),
    );
    expect(typeof slotsPerDay === 'number' && slotsPerDay >= maxExamDuration).toBe(true);

    const maxExamsPerDay = examConfig['max_exams_per_day'];
    expect(
      typeof maxExamsPerDay === 'number' &&
        maxExamsPerDay >= 1 &&
        (typeof slotsPerDay !== 'number' || maxExamsPerDay <= slotsPerDay),
    ).toBe(true);
  });
});
