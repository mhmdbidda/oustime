import 'server-only';
import {
  getScheduleExplainContext,
  type ScheduleExplainLabels,
} from '@/lib/supabase/queries/explain';
import {
  buildGraphView,
  graphFilterOptions,
  type GraphOption,
  type GraphViewData,
} from '@/lib/schedule/graph-view';
import type { Schedule } from '@/types/database';
import type { Locale } from '@/i18n/routing';

export interface ConflictGraphData {
  schedule: Schedule;
  graph: GraphViewData;
  dayLabels: Record<string, string>;
  periodLabels: string[];
  groupOptions: GraphOption[];
  doctorOptions: GraphOption[];
}

export type ConflictGraphResult =
  { status: 'ok'; data: ConflictGraphData } | { status: 'not_found' } | { status: 'error' };

export async function getConflictGraphData(
  organizationId: string,
  scheduleId: string,
  locale: Locale,
  labels: ScheduleExplainLabels,
): Promise<ConflictGraphResult> {
  const result = await getScheduleExplainContext(organizationId, scheduleId, locale, labels);
  if (result.status !== 'ok') return result;
  const { context } = result;

  const graph = buildGraphView(context.input, context.placements, {
    session: (sessionId) => context.sessionLabels[sessionId] ?? sessionId,
    sessionShort: (sessionId) => context.sessionShortLabels[sessionId] ?? sessionId,
    doctor: (doctorId) => context.doctorLabels[doctorId] ?? doctorId,
    group: (groupId) => context.groupLabels[groupId] ?? groupId,
    room: (roomId) => context.roomLabels[roomId] ?? roomId,
  });
  const { groups, doctors } = graphFilterOptions(graph);

  const dayLabels: Record<string, string> = {};
  for (const [day, label] of Object.entries(context.dayLabels)) dayLabels[day] = label;

  return {
    status: 'ok',
    data: {
      schedule: context.schedule,
      graph,
      dayLabels,
      periodLabels: context.periodLabels,
      groupOptions: groups,
      doctorOptions: doctors,
    },
  };
}
