import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  buildCsv,
  buildExcelBuffer,
  buildICalendar,
  buildPdfTableModel,
  foldICalLine,
  type ExportColumn,
  type ExportContext,
  type ExportEntry,
} from '@/lib/generation/exports';

const headers: Record<ExportColumn, string> = {
  day: 'Day',
  period: 'Period',
  courseCode: 'Course code',
  courseName: 'Course',
  kind: 'Type',
  doctor: 'Doctor',
  room: 'Room',
  building: 'Building',
  groups: 'Groups',
};

function entry(partial: Partial<ExportEntry> = {}): ExportEntry {
  return {
    sessionId: '11111111-1111-1111-1111-111111111111',
    day: 1,
    period: 1,
    durationPeriods: 2,
    dayLabel: 'Monday',
    periodLabel: '08:50–09:40',
    courseCode: 'CS101',
    courseName: 'Algorithms',
    kindLabel: 'Lecture',
    doctorName: 'Dr One',
    roomLabel: 'H1 · Hall 1',
    buildingLabel: 'Main',
    groupsLabel: 'L1-A',
    ...partial,
  };
}

const timetableContext: ExportContext = {
  title: 'Weekly timetable',
  subtitle: 'Per group · L1-A',
  mode: 'timetable',
  locale: 'en',
  periodLengthMinutes: 50,
  dayStartTime: '08:00:00',
  examStartDate: null,
  referenceDate: '2026-09-07',
};

describe('buildCsv', () => {
  it('prefixes a BOM and quotes fields containing commas', () => {
    const csv = buildCsv(headers, [entry({ courseName: 'Math, Advanced' })]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('"Math, Advanced"');
    expect(csv).toContain('CS101');
  });

  it('neutralizes spreadsheet formula injection and preserves quoting', () => {
    const csv = buildCsv(headers, [
      entry({ courseName: '=HYPERLINK("https://evil.example")' }),
      entry({ courseCode: '+1', courseName: ' @SUM(1,1)' }),
      entry({ courseName: ' -1' }),
    ]);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain("'+1");
    expect(csv).toContain("' @SUM");
    expect(csv).toContain("' -1");
    expect(csv).not.toContain(',=HYPERLINK');
  });

  it('appends an unscheduled section when rows are provided', () => {
    const csv = buildCsv(headers, [], {
      headers: { session: 'Unscheduled session', reasons: 'Reasons' },
      rows: [{ sessionLabel: 'CS101 · Algorithms', reasonsLabel: 'No suitable room' }],
    });
    expect(csv).toContain('Unscheduled session,Reasons');
    expect(csv).toContain('CS101 · Algorithms,No suitable room');
  });
});

describe('buildExcelBuffer', () => {
  it('creates Schedule and Unscheduled sheets readable by SheetJS', async () => {
    const buffer = await buildExcelBuffer(headers, [entry()], {
      headers: { session: 'Unscheduled session', reasons: 'Reasons' },
      rows: [{ sessionLabel: 'CS102', reasonsLabel: 'No feasible slot' }],
    });
    expect(buffer.length).toBeGreaterThan(0);
    const workbook = XLSX.read(buffer, { type: 'array' });
    expect(workbook.SheetNames).toEqual(['Schedule', 'Unscheduled']);
    const schedule = workbook.Sheets['Schedule'];
    if (!schedule) throw new Error('missing Schedule sheet');
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(schedule, { header: 1, defval: '' });
    expect(matrix[0]).toContain('Course code');
    expect(matrix[1]).toContain('CS101');
  });
});

describe('buildICalendar', () => {
  it('anchors timetable entries to the next matching weekday with slot times', () => {
    const ical = buildICalendar([entry()], timetableContext, new Date('2026-09-01T00:00:00Z'));
    // Monday 2026-09-07, period 1 at 08:00 + 50min, two periods long.
    expect(ical).toContain('DTSTART:20260907T085000');
    expect(ical).toContain('DTEND:20260907T103000');
    expect(ical).toContain('BEGIN:VCALENDAR');
    expect(ical).toContain('END:VEVENT');
  });

  it('anchors exam entries to exam start plus the day offset', () => {
    const context: ExportContext = {
      ...timetableContext,
      mode: 'exam',
      examStartDate: '2026-09-07',
      periodLengthMinutes: 120,
    };
    const ical = buildICalendar(
      [entry({ day: 3, period: 0, durationPeriods: 1 })],
      context,
      new Date(),
    );
    expect(ical).toContain('DTSTART:20260910T080000');
    expect(ical).toContain('DTEND:20260910T100000');
  });

  it('escapes commas and semicolons in text properties', () => {
    const ical = buildICalendar(
      [entry({ courseName: 'Math, Part; One' })],
      timetableContext,
      new Date(),
    );
    expect(ical).toContain('Math\\, Part\\; One');
  });

  it('folds long lines to at most 75 UTF-8 octets', () => {
    const longArabic = 'رياضيات '.repeat(30);
    const ical = buildICalendar([entry({ courseName: longArabic })], timetableContext, new Date());
    const encoder = new TextEncoder();
    for (const line of ical.split('\r\n')) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    }
    expect(foldICalLine('short')).toBe('short');
  });
});

describe('organization brand headers', () => {
  const brandedContext: ExportContext = {
    ...timetableContext,
    organization: { name: 'King Fahd University', logoUrl: 'https://cdn.example.com/logo.png' },
  };

  it('puts the organization block on the PDF table model', () => {
    const model = buildPdfTableModel(headers, [entry()], brandedContext);
    expect(model.brand).toEqual({
      name: 'King Fahd University',
      initials: 'KU',
      logoUrl: 'https://cdn.example.com/logo.png',
    });
  });

  it('falls back to initials on the PDF model without a logo', () => {
    const model = buildPdfTableModel(headers, [entry()], {
      ...timetableContext,
      organization: { name: 'Example University', logoUrl: null },
    });
    expect(model.brand).toEqual({
      name: 'Example University',
      initials: 'EU',
      logoUrl: null,
    });
  });

  it('omits the brand when no organization is provided', () => {
    const model = buildPdfTableModel(headers, [entry()], timetableContext);
    expect(model.brand).toBeUndefined();
  });

  it('writes the organization name as an Excel title block', async () => {
    const buffer = await buildExcelBuffer(headers, [entry()], undefined, {
      organizationName: 'King Fahd University',
      title: 'Weekly timetable',
      subtitle: 'Per group · L1-A',
    });
    const workbook = XLSX.read(buffer, { type: 'array' });
    const sheet = workbook.Sheets['Schedule'];
    if (!sheet) throw new Error('missing Schedule sheet');
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
    expect(matrix[0]?.[0]).toBe('King Fahd University');
    expect(matrix[1]?.[0]).toBe('Weekly timetable');
    expect(matrix[4]).toContain('Course code');
  });

  it('names the iCal calendar after the organization', () => {
    const ical = buildICalendar([entry()], brandedContext, new Date('2026-09-01T00:00:00Z'));
    expect(ical).toContain('X-WR-CALNAME:King Fahd University');
    expect(ical).toContain('PRODID:-//King Fahd University//Schedule//en//EN');
    expect(ical).not.toContain('Oustime');
  });
});

describe('buildPdfTableModel', () => {
  it('selects document columns and maps localized labels', () => {
    const model = buildPdfTableModel(headers, [entry({ dayLabel: 'الاثنين' })], timetableContext);
    expect(model.title).toBe('Weekly timetable');
    expect(model.columns).toEqual([
      'Day',
      'Period',
      'Course code',
      'Course',
      'Doctor',
      'Room',
      'Groups',
    ]);
    expect(model.rows[0]?.[0]).toBe('الاثنين');
    expect(model.rows[0]?.[3]).toBe('Algorithms');
  });
});
