import { describe, expect, it } from 'vitest';
import {
  buildingSchema,
  courseSchema,
  doctorSchema,
  enrollmentSchema,
  parseEntityData,
  roomSchema,
  sessionSchema,
} from '@/lib/data/schemas';
import { readEntityForm } from '@/lib/data/mappers';

const uuid = 'a0000000-0000-4000-8000-000000000001';
const uuid2 = 'a0000000-0000-4000-8000-000000000002';

function messages(result: { success: boolean; error?: { issues: { message: string }[] } }) {
  return result.success || !result.error ? [] : result.error.issues.map((issue) => issue.message);
}

describe('entity schemas', () => {
  it('accepts a valid building', () => {
    const parsed = buildingSchema.safeParse({
      name: 'Main Building',
      nameAr: 'المبنى الرئيسي',
      code: 'MAIN',
      campus: 'North Campus',
      latitude: 24.7136,
      longitude: 46.6753,
    });

    expect(parsed.success).toBe(true);
  });

  it('rejects out-of-range coordinates', () => {
    const parsed = buildingSchema.safeParse({ name: 'X', code: 'X', latitude: 999 });
    expect(parsed.success).toBe(false);
    expect(messages(parsed)).toContain('numberRange');
  });

  it('requires a positive room capacity and a known type', () => {
    const base = { name: 'Hall', code: 'MAIN-101', capacity: 30, type: 'hall', active: true };

    expect(roomSchema.safeParse(base).success).toBe(true);
    expect(roomSchema.safeParse({ ...base, capacity: 0 }).success).toBe(false);
    expect(roomSchema.safeParse({ ...base, type: 'castle' }).success).toBe(false);
  });

  it('validates doctor limits and preferred days', () => {
    const base = {
      fullName: 'Ahmed Al-Qahtani',
      maxHoursPerDay: 6,
      maxSessionsPerDay: 5,
      preferredDays: [0, 2],
      active: true,
    };

    expect(doctorSchema.safeParse(base).success).toBe(true);
    expect(doctorSchema.safeParse({ ...base, preferredDays: [9] }).success).toBe(false);
    expect(doctorSchema.safeParse({ ...base, maxSessionsPerDay: 0 }).success).toBe(false);
  });

  it('requires a course type and hours', () => {
    const base = {
      code: 'CS101',
      name: 'Intro',
      type: 'lecture',
      hours: 3,
      requiresLab: false,
    };

    expect(courseSchema.safeParse(base).success).toBe(true);
    expect(courseSchema.safeParse({ ...base, hours: 0 }).success).toBe(false);
  });

  it('requires both fixed slot fields or neither', () => {
    const base = {
      courseId: uuid,
      kind: 'lecture',
      durationPeriods: 1,
      locked: false,
      groupIds: [uuid2],
    };

    expect(sessionSchema.safeParse(base).success).toBe(true);
    expect(sessionSchema.safeParse({ ...base, fixedDay: 1, fixedPeriod: 2 }).success).toBe(true);

    const partial = sessionSchema.safeParse({ ...base, fixedDay: 1 });
    expect(partial.success).toBe(false);
    expect(messages(partial)).toContain('fixedSlot');
  });

  it('requires at least one enrolled group', () => {
    const parsed = sessionSchema.safeParse({
      courseId: uuid,
      kind: 'lecture',
      durationPeriods: 1,
      locked: false,
      groupIds: [],
    });

    expect(parsed.success).toBe(false);
  });

  it('enforces exactly one enrollment target', () => {
    expect(enrollmentSchema.safeParse({ courseId: uuid, groupId: uuid2 }).success).toBe(true);
    expect(enrollmentSchema.safeParse({ courseId: uuid, studentId: uuid2 }).success).toBe(true);
    expect(
      enrollmentSchema.safeParse({ courseId: uuid, groupId: uuid2, studentId: uuid }).success,
    ).toBe(false);
    expect(enrollmentSchema.safeParse({ courseId: uuid }).success).toBe(false);
  });

  it('parses by entity name', () => {
    const parsed = parseEntityData('buildings', { name: 'Main', code: 'MAIN' });
    expect(parsed.success).toBe(true);
    expect(parseEntityData('rooms', { name: 'Hall' }).success).toBe(false);
  });
});

describe('readEntityForm', () => {
  it('maps snake_case form fields into schema input', () => {
    const formData = new FormData();
    formData.set('name', 'Main Hall');
    formData.set('name_ar', 'القاعة الرئيسية');
    formData.set('code', 'MAIN-101');
    formData.set('capacity', '120');
    formData.set('type', 'hall');
    formData.set('equipment', 'projector, whiteboard');
    formData.set('active', 'on');

    const input = readEntityForm('rooms', formData);

    expect(input['nameAr']).toBe('القاعة الرئيسية');
    expect(input['capacity']).toBe(120);
    expect(input['equipment']).toEqual(['projector', 'whiteboard']);
    expect(input['active']).toBe(true);
    expect(parseEntityData('rooms', input).success).toBe(true);
  });

  it('reads session group checkboxes and fixed slot', () => {
    const formData = new FormData();
    formData.set('course_id', uuid);
    formData.set('kind', 'lecture');
    formData.set('duration_periods', '2');
    formData.set('fixed_day', '3');
    formData.set('fixed_period', '1');
    formData.append('group_ids', uuid2);

    const input = readEntityForm('sessions', formData);

    expect(input['groupIds']).toEqual([uuid2]);
    expect(input['fixedDay']).toBe(3);
    expect(parseEntityData('sessions', input).success).toBe(true);
  });
});
