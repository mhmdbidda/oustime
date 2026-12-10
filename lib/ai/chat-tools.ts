/**
 * Read-only tools for the scheduling assistant chat (pure).
 *
 * The tool dataset is built from the mapped engine input and the saved
 * placements plus display labels. It contains aggregates only — doctor
 * loads are counts/hours per doctor, room usage is occupancy counts,
 * conflicts carry violation codes and session labels, and unscheduled
 * sessions carry labels + engine reason codes. Individual student ids,
 * names, numbers, and emails never enter the dataset.
 */
import { validateSchedule } from '@/lib/scheduler/scoring';
import type { SchedulerInput } from '@/lib/scheduler/types';
import { placementsFromEntries, type ScheduleEditorEntry } from '@/lib/schedule/editor';
import { doctorLoadArgsSchema } from './schemas';
import type { AiToolDeclaration } from './types';

export interface DoctorLoadEntry {
  doctorId: string;
  doctorLabel: string;
  scheduledSessions: number;
  totalSessions: number;
  unscheduledSessions: number;
  scheduledPeriods: number;
  /** Scheduled hours using the configured period length, when known. */
  scheduledHours: number | null;
  maxHoursPerDay: number | null;
  overloaded: boolean;
}

export interface RoomUsageEntry {
  roomId: string;
  roomLabel: string;
  capacity: number;
  type: string;
  assignedSessions: number;
  occupiedPeriods: number;
  utilizationPercent: number;
}

export interface ConflictEntry {
  code: string;
  nature: string;
  penalty: number;
  sessionLabels: string[];
}

export interface UnscheduledEntry {
  sessionId: string;
  sessionLabel: string;
  reasons: string[];
}

export interface ChatToolData {
  doctorLoad: DoctorLoadEntry[];
  roomUsage: RoomUsageEntry[];
  conflicts: { hardCount: number; softCount: number; violations: ConflictEntry[] };
  unscheduled: UnscheduledEntry[];
}

export interface ChatToolLabels {
  sessions: Record<string, string>;
  doctors: Record<string, string>;
  rooms: Record<string, string>;
}

export const CHAT_TOOL_DECLARATIONS: AiToolDeclaration[] = [
  {
    name: 'get_doctor_load',
    description:
      'Teaching load per doctor in the selected schedule (scheduled/unscheduled session counts, scheduled periods and hours, overload flag). Optionally filter by doctorId.',
    parameters: {
      type: 'object',
      properties: {
        doctorId: { type: 'string', description: 'Optional doctor id to filter by.' },
      },
    },
  },
  {
    name: 'get_room_usage',
    description:
      'Room usage in the selected schedule (assigned sessions, occupied periods, utilization percent, capacity and type per room).',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'get_conflicts',
    description:
      'Hard and soft constraint violations of the selected schedule, with the session labels involved.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'get_unscheduled_sessions',
    description:
      'Sessions of the selected schedule that could not be placed, with their session ids and engine reason codes.',
    parameters: { type: 'object', properties: {} },
  },
];

const MAX_TOOL_ITEMS = 50;

export function buildChatToolData(args: {
  input: SchedulerInput;
  entries: readonly ScheduleEditorEntry[];
  labels: ChatToolLabels;
  unscheduledReasons?: Record<string, string[]>;
}): ChatToolData {
  const { input, entries, labels } = args;
  const sessionById = new Map(input.sessions.map((session) => [session.id, session]));
  const placedIds = new Set(entries.map((entry) => entry.sessionId));
  const periodMinutes = input.periodLengthMinutes ?? null;

  const doctorTotals = new Map<
    string,
    { scheduled: number; total: number; unscheduled: number; periods: number }
  >();
  for (const session of input.sessions) {
    if (!session.doctorId) continue;
    const totals = doctorTotals.get(session.doctorId) ?? {
      scheduled: 0,
      total: 0,
      unscheduled: 0,
      periods: 0,
    };
    totals.total += 1;
    if (placedIds.has(session.id)) {
      totals.scheduled += 1;
      totals.periods += session.durationPeriods;
    } else {
      totals.unscheduled += 1;
    }
    doctorTotals.set(session.doctorId, totals);
  }
  const doctorInputById = new Map((input.doctors ?? []).map((doctor) => [doctor.id, doctor]));
  const doctorLoad: DoctorLoadEntry[] = [...doctorTotals.entries()]
    .map(([doctorId, totals]) => {
      const doctorInput = doctorInputById.get(doctorId);
      const scheduledHours = periodMinutes !== null ? (totals.periods * periodMinutes) / 60 : null;
      // Overload is judged per day by the engine; here we only flag
      // doctors whose average day exceeds the soft target.
      const avgDailyHours =
        scheduledHours !== null ? scheduledHours / Math.max(1, input.days.length) : null;
      return {
        doctorId,
        doctorLabel: labels.doctors[doctorId] ?? doctorId,
        scheduledSessions: totals.scheduled,
        totalSessions: totals.total,
        unscheduledSessions: totals.unscheduled,
        scheduledPeriods: totals.periods,
        scheduledHours,
        maxHoursPerDay: doctorInput?.maxHoursPerDay ?? null,
        overloaded: Boolean(
          avgDailyHours !== null &&
          doctorInput?.maxHoursPerDay != null &&
          avgDailyHours > doctorInput.maxHoursPerDay,
        ),
      };
    })
    .sort((a, b) => b.scheduledPeriods - a.scheduledPeriods)
    .slice(0, MAX_TOOL_ITEMS);

  const totalSlots = Math.max(1, input.days.length * input.periodsPerDay);
  const roomTotals = new Map<string, { sessions: number; periods: number }>();
  for (const entry of entries) {
    if (!entry.roomId) continue;
    const totals = roomTotals.get(entry.roomId) ?? { sessions: 0, periods: 0 };
    totals.sessions += 1;
    totals.periods += sessionById.get(entry.sessionId)?.durationPeriods ?? 1;
    roomTotals.set(entry.roomId, totals);
  }
  const roomUsage: RoomUsageEntry[] = (input.rooms ?? [])
    .map((room) => {
      const totals = roomTotals.get(room.id) ?? { sessions: 0, periods: 0 };
      return {
        roomId: room.id,
        roomLabel: labels.rooms[room.id] ?? room.id,
        capacity: room.capacity,
        type: room.type,
        assignedSessions: totals.sessions,
        occupiedPeriods: totals.periods,
        utilizationPercent: Math.round((totals.periods / totalSlots) * 1000) / 10,
      };
    })
    .sort((a, b) => b.occupiedPeriods - a.occupiedPeriods)
    .slice(0, MAX_TOOL_ITEMS);
  const validation = validateSchedule(input, placementsFromEntries(entries));
  const conflicts: ChatToolData['conflicts'] = {
    hardCount: validation.hardViolations.length,
    softCount: validation.softViolations.length,
    violations: validation.violations.slice(0, 25).map((violation) => ({
      code: violation.code,
      nature: violation.nature,
      penalty: Math.round(violation.penalty * 100) / 100,
      sessionLabels: violation.sessionIds.slice(0, 6).map((id) => labels.sessions[id] ?? id),
    })),
  };

  const unscheduled: UnscheduledEntry[] = input.sessions
    .filter((session) => !placedIds.has(session.id))
    .slice(0, MAX_TOOL_ITEMS)
    .map((session) => ({
      sessionId: session.id,
      sessionLabel: labels.sessions[session.id] ?? session.id,
      reasons: [...(args.unscheduledReasons?.[session.id] ?? ['no_feasible_slot'])],
    }));

  return { doctorLoad, roomUsage, conflicts, unscheduled };
}

/** Execute one read-only tool call against the dataset. Unknown tools error. */
export function executeChatTool(
  name: string,
  args: Record<string, unknown>,
  data: ChatToolData,
): Record<string, unknown> {
  switch (name) {
    case 'get_doctor_load': {
      const parsed = doctorLoadArgsSchema.safeParse(args);
      const doctorId = parsed.success ? parsed.data.doctorId : undefined;
      const entries = doctorId
        ? data.doctorLoad.filter((entry) => entry.doctorId === doctorId)
        : data.doctorLoad;
      return { doctors: entries };
    }
    case 'get_room_usage':
      return { rooms: data.roomUsage };
    case 'get_conflicts':
      return { conflicts: data.conflicts };
    case 'get_unscheduled_sessions':
      return { unscheduled: data.unscheduled };
    default:
      return { error: 'unknown_tool', tool: name };
  }
}
