/**
 * Pure helpers for schedule views: filtering entries per focus entity,
 * building the weekday/exam grid matrix, and resolving default focus.
 * Used by the server-rendered schedule pages and covered by unit tests.
 */
import type { SessionKind } from '@/lib/scheduler/types';

export type ScheduleViewKind = 'group' | 'doctor' | 'room' | 'building' | 'exam';

export interface ScheduleViewEntry {
  sessionId: string;
  day: number;
  period: number;
  durationPeriods: number;
  kind: SessionKind;
  courseCode: string;
  courseName: string;
  doctorId: string | null;
  doctorName: string;
  roomId: string | null;
  roomLabel: string;
  buildingId: string | null;
  buildingLabel: string;
  groupIds: string[];
  groupsLabel: string;
}

export interface FocusOption {
  id: string;
  label: string;
  sublabel?: string;
}

export function isScheduleViewKind(value: string | undefined): value is ScheduleViewKind {
  return value === 'group' || value === 'doctor' || value === 'room' || value === 'building' || value === 'exam';
}

export function entriesForOption(
  entries: readonly ScheduleViewEntry[],
  view: ScheduleViewKind,
  optionId: string,
): ScheduleViewEntry[] {
  switch (view) {
    case 'group':
      return entries.filter((entry) => entry.groupIds.includes(optionId));
    case 'doctor':
      return entries.filter((entry) => entry.doctorId === optionId);
    case 'room':
      return entries.filter((entry) => entry.roomId === optionId);
    case 'building':
      return entries.filter((entry) => entry.buildingId === optionId);
    case 'exam':
      return [...entries];
  }
}

/**
 * Filter entries for a view. The exam calendar optionally narrows to one
 * group when a focus group is supplied; other views filter by focus id.
 */
export function filterEntriesForView(
  entries: readonly ScheduleViewEntry[],
  view: ScheduleViewKind,
  focusId: string | null,
): ScheduleViewEntry[] {
  if (!focusId) return [...entries];
  if (view === 'exam') return entries.filter((entry) => entry.groupIds.includes(focusId));
  return entriesForOption(entries, view, focusId);
}

/**
 * Pick the focus option to display: the requested one when valid, else
 * the first option that actually has entries, else the first option.
 */
export function resolveFocus(
  entries: readonly ScheduleViewEntry[],
  view: ScheduleViewKind,
  options: readonly FocusOption[],
  requested: string | null | undefined,
): string | null {
  if (options.length === 0) return null;
  if (requested && options.some((option) => option.id === requested)) return requested;
  if (view === 'exam') {
    const withEntries = options.find((option) => entriesForOption(entries, 'group', option.id).length > 0);
    return withEntries?.id ?? options[0]?.id ?? null;
  }
  const withEntries = options.find((option) => entriesForOption(entries, view, option.id).length > 0);
  return withEntries?.id ?? options[0]?.id ?? null;
}

export interface GridCell {
  day: number;
  period: number;
  /** Sessions starting in this cell. */
  entries: ScheduleViewEntry[];
  /** Session covering this cell from an earlier start (merged rendering). */
  coveredBy: ScheduleViewEntry | null;
}

/**
 * Build a periods × days matrix.
 *
 * @param mergeDurations When true (group/doctor/room views, where a focus
 *   entity cannot clash with itself), multi-period sessions mark the
 *   following cells as covered so they can render with a rowspan.
 *   Building views keep every start visible because several rooms can
 *   legitimately run at the same time in one building.
 */
export function buildGrid(
  entries: readonly ScheduleViewEntry[],
  days: readonly number[],
  periodsPerDay: number,
  mergeDurations: boolean,
): GridCell[][] {
  const rows: GridCell[][] = Array.from({ length: Math.max(0, periodsPerDay) }, (_, period) =>
    days.map((day) => ({ day, period, entries: [], coveredBy: null })),
  );
  const dayIndexByDay = new Map(days.map((day, index) => [day, index]));
  const sorted = [...entries].sort(
    (a, b) => a.day - b.day || a.period - b.period || a.courseCode.localeCompare(b.courseCode),
  );
  for (const entry of sorted) {
    const dayIndex = dayIndexByDay.get(entry.day);
    if (dayIndex === undefined || entry.period < 0 || entry.period >= periodsPerDay) continue;
    const row = rows[entry.period];
    if (!row) continue;
    const cell = row[dayIndex];
    if (!cell) continue;
    cell.entries.push(entry);
    if (mergeDurations) {
      const duration = Math.max(1, entry.durationPeriods);
      for (let offset = 1; offset < duration; offset += 1) {
        const coveredRow = rows[entry.period + offset];
        const coveredCell = coveredRow?.[dayIndex];
        if (coveredCell && coveredCell.entries.length === 0 && coveredCell.coveredBy === null) {
          coveredCell.coveredBy = entry;
        }
      }
    }
  }
  return rows;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function parseIsoDateMs(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const time = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(time) ? null : time;
}

/** ISO date (`YYYY-MM-DD`) for an exam day offset. */
export function examDateIso(startDateIso: string, offset: number): string | null {
  const startMs = parseIsoDateMs(startDateIso);
  if (startMs === null) return null;
  const date = new Date(startMs + offset * DAY_MS);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function sortEntriesForCalendar(
  entries: readonly ScheduleViewEntry[],
): ScheduleViewEntry[] {
  return [...entries].sort(
    (a, b) =>
      a.day - b.day ||
      a.period - b.period ||
      a.courseCode.localeCompare(b.courseCode) ||
      a.sessionId.localeCompare(b.sessionId),
  );
}
