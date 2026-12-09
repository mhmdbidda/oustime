import 'server-only';
import { createClient } from '@/lib/supabase/server';
import type { Schedule } from '@/types/database';

export type DashboardCounts = {
  buildings: number;
  rooms: number;
  doctors: number;
  groups: number;
  courses: number;
  sessions: number;
  schedules: number;
  publishedSchedules: number;
  memberships: number;
};

export type DashboardScheduleSummary = Pick<
  Schedule,
  'id' | 'name' | 'mode' | 'status' | 'version' | 'created_at'
>;

export type DashboardData = {
  counts: DashboardCounts;
  latestSchedules: DashboardScheduleSummary[];
};

export type DashboardResult =
  | { status: 'ok'; data: DashboardData }
  | { status: 'error' };

export async function getDashboardData(organizationId: string): Promise<DashboardResult> {
  const supabase = await createClient();

  const [buildings, rooms, doctors, groups, courses, sessions, schedules, published, memberships, latest] =
    await Promise.all([
      supabase
        .from('buildings')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', organizationId),
      supabase
        .from('rooms')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', organizationId),
      supabase
        .from('doctors')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', organizationId),
      supabase
        .from('student_groups')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', organizationId),
      supabase
        .from('courses')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', organizationId),
      supabase
        .from('sessions')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', organizationId),
      supabase
        .from('schedules')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', organizationId),
      supabase
        .from('schedules')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', organizationId)
        .eq('status', 'published'),
      supabase
        .from('memberships')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', organizationId),
      supabase
        .from('schedules')
        .select('id, name, mode, status, version, created_at')
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: false })
        .limit(5),
    ]);

  const results = [
    buildings,
    rooms,
    doctors,
    groups,
    courses,
    sessions,
    schedules,
    published,
    memberships,
    latest,
  ];

  if (results.some((result) => result.error)) {
    return { status: 'error' };
  }

  return {
    status: 'ok',
    data: {
      counts: {
        buildings: buildings.count ?? 0,
        rooms: rooms.count ?? 0,
        doctors: doctors.count ?? 0,
        groups: groups.count ?? 0,
        courses: courses.count ?? 0,
        sessions: sessions.count ?? 0,
        schedules: schedules.count ?? 0,
        publishedSchedules: published.count ?? 0,
        memberships: memberships.count ?? 0,
      },
      latestSchedules: latest.data ?? [],
    },
  };
}
