/**
 * Pure export builders for schedule entries: CSV (BOM-prefixed for Excel),
 * Excel (SheetJS), iCal (RFC 5545), and the table model consumed by the
 * PDF renderer. All builders take already-localized labels from the
 * caller, so they are unit-testable without a browser.
 *
 * PDF note: jsPDF cannot shape Arabic text (no shaping/bidi), so the
 * client renders the PDF table to a canvas — where the browser's text
 * engine applies correct Arabic shaping with the loaded Arabic font — and
 * embeds the raster pages in a jsPDF document. See README "Phase 4".
 */
import { resolveOrgBrand } from '@/lib/brand';
import type { SchedulerMode } from '@/lib/scheduler/types';

export type ExportColumn =
  | 'day'
  | 'period'
  | 'courseCode'
  | 'courseName'
  | 'kind'
  | 'doctor'
  | 'room'
  | 'building'
  | 'groups';

export const EXPORT_COLUMNS: readonly ExportColumn[] = [
  'day',
  'period',
  'courseCode',
  'courseName',
  'kind',
  'doctor',
  'room',
  'building',
  'groups',
] as const;

export interface ExportEntry {
  sessionId: string;
  /** Timetable: weekday 0..6. Exam: day offset from the exam start date. */
  day: number;
  period: number;
  durationPeriods: number;
  dayLabel: string;
  periodLabel: string;
  courseCode: string;
  courseName: string;
  kindLabel: string;
  doctorName: string;
  roomLabel: string;
  buildingLabel: string;
  groupsLabel: string;
}

export interface ExportUnscheduledRow {
  sessionLabel: string;
  reasonsLabel: string;
}

export interface ExportOrganizationBrand {
  name: string;
  logoUrl?: string | null;
}

export interface ExportContext {
  title: string;
  subtitle: string;
  /** White-label header: organization name and optional logo URL. */
  organization?: ExportOrganizationBrand;
  mode: SchedulerMode;
  locale: string;
  periodLengthMinutes: number;
  /** `HH:MM` day start from time config, when known. */
  dayStartTime: string | null;
  /** Exam mode: `YYYY-MM-DD` first exam date. */
  examStartDate: string | null;
  /** Timetable mode: `YYYY-MM-DD` reference date for the next-occurrence week. */
  referenceDate: string;
}

function exportCell(entry: ExportEntry, column: ExportColumn): string {
  switch (column) {
    case 'day':
      return entry.dayLabel;
    case 'period':
      return entry.periodLabel;
    case 'courseCode':
      return entry.courseCode;
    case 'courseName':
      return entry.courseName;
    case 'kind':
      return entry.kindLabel;
    case 'doctor':
      return entry.doctorName;
    case 'room':
      return entry.roomLabel;
    case 'building':
      return entry.buildingLabel;
    case 'groups':
      return entry.groupsLabel;
  }
}

export function spreadsheetSafeCell(value: string): string {
  return /^\s*[=+\-@]/.test(value) || /^[\t\r\n]/.test(value) ? `'${value}` : value;
}

function csvEscape(value: string): string {
  const output = spreadsheetSafeCell(value);
  return /[",\n\r]/.test(output) ? `"${output.replace(/"/g, '""')}"` : output;
}

/** CSV with a UTF-8 BOM so Excel opens Arabic text correctly. */
export function buildCsv(
  headers: Readonly<Record<ExportColumn, string>>,
  entries: readonly ExportEntry[],
  unscheduled?: {
    headers: { session: string; reasons: string };
    rows: readonly ExportUnscheduledRow[];
  },
): string {
  const lines: string[] = [];
  lines.push(EXPORT_COLUMNS.map((column) => csvEscape(headers[column])).join(','));
  for (const entry of entries) {
    lines.push(EXPORT_COLUMNS.map((column) => csvEscape(exportCell(entry, column))).join(','));
  }
  if (unscheduled && unscheduled.rows.length > 0) {
    lines.push('');
    lines.push(
      [csvEscape(unscheduled.headers.session), csvEscape(unscheduled.headers.reasons)].join(','),
    );
    for (const row of unscheduled.rows) {
      lines.push([csvEscape(row.sessionLabel), csvEscape(row.reasonsLabel)].join(','));
    }
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

export interface ExcelBrandHeader {
  organizationName?: string;
  title?: string;
  subtitle?: string;
}

/** Excel workbook buffer with a Schedule sheet and optional Unscheduled sheet. */
export async function buildExcelBuffer(
  headers: Readonly<Record<ExportColumn, string>>,
  entries: readonly ExportEntry[],
  unscheduled?: {
    headers: { session: string; reasons: string };
    rows: readonly ExportUnscheduledRow[];
  },
  brand?: ExcelBrandHeader,
): Promise<Uint8Array<ArrayBuffer>> {
  const XLSX = await import('xlsx');
  const headerRows: string[][] = [];
  if (brand?.organizationName) {
    headerRows.push([brand.organizationName]);
  }
  if (brand?.title) {
    headerRows.push([brand.title]);
  }
  if (brand?.subtitle) {
    headerRows.push([brand.subtitle]);
  }
  if (headerRows.length > 0) {
    headerRows.push([]);
  }
  const aoa: string[][] = [
    ...headerRows,
    EXPORT_COLUMNS.map((column) => headers[column]),
    ...entries.map((entry) => EXPORT_COLUMNS.map((column) => exportCell(entry, column))),
  ];
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(aoa.map((row) => row.map(spreadsheetSafeCell)));
  sheet['!cols'] = EXPORT_COLUMNS.map(() => ({ wch: 22 }));
  XLSX.utils.book_append_sheet(workbook, sheet, 'Schedule');
  if (unscheduled && unscheduled.rows.length > 0) {
    const unscheduledAoa: string[][] = [
      [unscheduled.headers.session, unscheduled.headers.reasons],
      ...unscheduled.rows.map((row) => [row.sessionLabel, row.reasonsLabel]),
    ];
    const unscheduledSheet = XLSX.utils.aoa_to_sheet(
      unscheduledAoa.map((row) => row.map(spreadsheetSafeCell)),
    );
    unscheduledSheet['!cols'] = [{ wch: 40 }, { wch: 60 }];
    XLSX.utils.book_append_sheet(workbook, unscheduledSheet, 'Unscheduled');
  }
  const output: unknown = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' });
  if (output instanceof ArrayBuffer) return new Uint8Array(output);
  if (output instanceof Uint8Array) return new Uint8Array(output);
  if (Array.isArray(output)) return new Uint8Array(output as number[]);
  if (typeof output === 'string') return new TextEncoder().encode(output);
  return new Uint8Array(0);
}

// ---------------------------------------------------------------------------
// iCal
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;

function parseIsoDateMs(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function formatLocalDateTime(dateMs: number, minutesFromMidnight: number): string {
  const totalMinutes = Math.floor(minutesFromMidnight);
  const dayOffset = Math.floor(totalMinutes / (24 * 60));
  const shifted = new Date(dateMs + dayOffset * 60 * 1000);
  const minuteOfDay = totalMinutes - dayOffset * 24 * 60;
  return (
    `${shifted.getUTCFullYear()}${pad2(shifted.getUTCMonth() + 1)}${pad2(shifted.getUTCDate())}` +
    `T${pad2(Math.floor(minuteOfDay / 60))}${pad2(minuteOfDay % 60)}00`
  );
}

function formatUtcStamp(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`
  );
}

function minutesFromStartTime(dayStartTime: string | null, fallbackMinutes: number): number {
  if (!dayStartTime) return fallbackMinutes;
  const match = /^(\d{1,2}):(\d{2})/.exec(dayStartTime);
  if (!match) return fallbackMinutes;
  return Number(match[1]) * 60 + Number(match[2]);
}

function entryStartMs(entry: ExportEntry, context: ExportContext): number | null {
  if (context.mode === 'exam') {
    if (!context.examStartDate) return null;
    const startMs = parseIsoDateMs(context.examStartDate);
    return startMs === null ? null : startMs + entry.day * DAY_MS;
  }
  const referenceMs = parseIsoDateMs(context.referenceDate);
  if (referenceMs === null) return null;
  const referenceWeekday = new Date(referenceMs).getUTCDay();
  const delta = (entry.day - referenceWeekday + 7) % 7;
  return referenceMs + delta * DAY_MS;
}

function escapeICalText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/** Fold a content line to at most 75 octets per RFC 5545 (UTF-8 aware). */
export function foldICalLine(line: string): string {
  const encoder = new TextEncoder();
  const byteLength = (text: string): number => encoder.encode(text).length;
  if (byteLength(line) <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let limit = 75;
  for (const char of line) {
    if (byteLength(current + char) > limit) {
      parts.push(current);
      current = char;
      limit = 74; // continuation lines start with a space
    } else {
      current += char;
    }
  }
  if (current) parts.push(current);
  return parts.join('\r\n ');
}

export function buildICalendar(
  entries: readonly ExportEntry[],
  context: ExportContext,
  now: Date = new Date(),
): string {
  const organizationName = context.organization?.name?.trim();
  const prodIdName = organizationName
    ? organizationName.replace(/[^\p{L}\p{N} ]+/gu, '').trim().replace(/\s+/g, ' ') || 'Scheduler'
    : 'Scheduler';
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//${prodIdName}//Schedule//${context.locale}//EN`,
    'CALSCALE:GREGORIAN',
  ];
  if (organizationName) {
    lines.push(`X-WR-CALNAME:${escapeICalText(organizationName)}`);
  }
  const stamp = formatUtcStamp(now);
  const baseMinutes = minutesFromStartTime(context.dayStartTime, 8 * 60);
  for (const entry of entries) {
    const startMs = entryStartMs(entry, context);
    if (startMs === null) continue;
    const startMinutes = baseMinutes + entry.period * context.periodLengthMinutes;
    const endMinutes =
      startMinutes + Math.max(1, entry.durationPeriods) * context.periodLengthMinutes;
    const summary = [entry.courseCode, entry.courseName].filter(Boolean).join(' ').trim();
    const description = [
      `${entry.dayLabel} · ${entry.periodLabel}`,
      entry.doctorName,
      entry.roomLabel,
      entry.groupsLabel,
    ]
      .filter(Boolean)
      .join('\n');
    const location = [entry.roomLabel, entry.buildingLabel].filter(Boolean).join(' · ');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${entry.sessionId}@schedule`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${formatLocalDateTime(startMs, startMinutes)}`,
      `DTEND:${formatLocalDateTime(startMs, endMinutes)}`,
      `SUMMARY:${escapeICalText(summary)}`,
    );
    if (description) lines.push(`DESCRIPTION:${escapeICalText(description)}`);
    if (location) lines.push(`LOCATION:${escapeICalText(location)}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(foldICalLine).join('\r\n')}\r\n`;
}

// ---------------------------------------------------------------------------
// PDF table model (rendered to canvas by the client, then embedded in jsPDF)
// ---------------------------------------------------------------------------

export interface PdfBrand {
  name: string;
  initials: string;
  logoUrl: string | null;
}

export interface PdfTableModel {
  title: string;
  subtitle: string;
  brand?: PdfBrand;
  columns: string[];
  rows: string[][];
}

const PDF_COLUMNS: readonly ExportColumn[] = [
  'day',
  'period',
  'courseCode',
  'courseName',
  'doctor',
  'room',
  'groups',
];

export function buildPdfTableModel(
  headers: Readonly<Record<ExportColumn, string>>,
  entries: readonly ExportEntry[],
  context: Pick<ExportContext, 'title' | 'subtitle' | 'organization' | 'locale'>,
): PdfTableModel {
  const brand: PdfBrand | undefined = context.organization?.name?.trim()
    ? (() => {
        const resolved = resolveOrgBrand(
          {
            name: context.organization.name,
            logoUrl: context.organization.logoUrl ?? null,
          },
          context.locale ?? 'en',
        );
        return {
          name: resolved.displayName,
          initials: resolved.initials,
          logoUrl: resolved.logoUrl,
        };
      })()
    : undefined;

  return {
    title: context.title,
    subtitle: context.subtitle,
    brand,
    columns: PDF_COLUMNS.map((column) => headers[column]),
    rows: entries.map((entry) => PDF_COLUMNS.map((column) => exportCell(entry, column))),
  };
}
