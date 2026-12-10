import 'server-only';
import { createClient } from '@/lib/supabase/server';
import type { AiTargetCatalog } from '@/lib/ai/parsers';
import type { Locale } from '@/i18n/routing';

/**
 * Catalog for natural-language constraint resolution. Students are
 * selected as opaque id + group link only: names, student numbers, and
 * emails are never loaded into the AI context.
 */
export async function getAiTargetCatalog(
  organizationId: string,
  locale: Locale,
): Promise<AiTargetCatalog> {
  const supabase = await createClient();
  const localized = (name: string | null, nameAr: string | null): string =>
    locale === 'ar' && nameAr ? nameAr : (name ?? '');

  const [doctors, groups, courses, rooms, students, sessions, timeConfig] = await Promise.all([
    supabase
      .from('doctors')
      .select('id, full_name, full_name_ar')
      .eq('organization_id', organizationId)
      .order('full_name')
      .limit(500),
    supabase
      .from('student_groups')
      .select('id, code, name, name_ar')
      .eq('organization_id', organizationId)
      .order('code')
      .limit(500),
    supabase
      .from('courses')
      .select('id, code, name, name_ar')
      .eq('organization_id', organizationId)
      .order('code')
      .limit(1000),
    supabase
      .from('rooms')
      .select('id, code, name, name_ar')
      .eq('organization_id', organizationId)
      .order('code')
      .limit(500),
    supabase
      .from('students')
      .select('id, group_id')
      .eq('organization_id', organizationId)
      .limit(2000),
    supabase
      .from('sessions')
      .select('id, course_id, kind')
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: true })
      .limit(2000),
    supabase
      .from('time_config')
      .select('periods_per_day')
      .eq('organization_id', organizationId)
      .maybeSingle(),
  ]);

  const courseById = new Map(
    (courses.data ?? []).map((course) => [
      course.id,
      { code: course.code, label: localized(course.name, course.name_ar) },
    ]),
  );

  return {
    periodsPerDay: timeConfig.data?.periods_per_day ?? 6,
    doctors: (doctors.data ?? []).map((doctor) => ({
      id: doctor.id,
      label: localized(doctor.full_name, doctor.full_name_ar) || doctor.id,
      searchTerms: [doctor.full_name, doctor.full_name_ar ?? ''].filter(Boolean),
    })),
    groups: (groups.data ?? []).map((group) => ({
      id: group.id,
      label: `${group.code} · ${localized(group.name, group.name_ar)}`.trim(),
      searchTerms: [group.code, group.name, group.name_ar ?? ''].filter(Boolean),
    })),
    courses: (courses.data ?? []).map((course) => ({
      id: course.id,
      label: `${course.code} · ${localized(course.name, course.name_ar)}`.trim(),
      searchTerms: [course.code, course.name, course.name_ar ?? ''].filter(Boolean),
    })),
    rooms: (rooms.data ?? []).map((room) => ({
      id: room.id,
      label: `${room.code} · ${localized(room.name, room.name_ar)}`.trim(),
      searchTerms: [room.code, room.name, room.name_ar ?? ''].filter(Boolean),
    })),
    // No student names/numbers/emails are selected for the AI context.
    students: (students.data ?? []).map((student) => ({
      id: student.id,
      groupId: student.group_id,
    })),
    sessions: (sessions.data ?? []).map((session) => {
      const course = courseById.get(session.course_id);
      const label = course ? `${course.code} · ${course.label} · ${session.kind}` : session.id;
      return { id: session.id, label, searchTerms: [label, course?.code ?? ''].filter(Boolean) };
    }),
  };
}
