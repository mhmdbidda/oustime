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

describe('demo dataset', () => {
  it('contains the requested realistic volumes', () => {
    expect(records('doctors')).toHaveLength(40);
    expect(records('courses')).toHaveLength(60);
    expect(records('student_groups')).toHaveLength(25);
    expect(records('rooms')).toHaveLength(30);
    expect(records('buildings').length).toBeGreaterThanOrEqual(4);
    expect(records('sessions').length).toBeGreaterThan(0);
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
});
