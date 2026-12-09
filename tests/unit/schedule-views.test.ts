import { describe, expect, it } from 'vitest';
import {
  buildGrid,
  entriesForOption,
  examDateIso,
  filterEntriesForView,
  resolveFocus,
  type FocusOption,
  type ScheduleViewEntry,
} from '@/lib/schedule/views';

function viewEntry(partial: Partial<ScheduleViewEntry> = {}): ScheduleViewEntry {
  return {
    sessionId: 's1',
    day: 1,
    period: 1,
    durationPeriods: 1,
    kind: 'lecture',
    courseCode: 'CS101',
    courseName: 'Algorithms',
    doctorId: 'd1',
    doctorName: 'Dr One',
    roomId: 'r1',
    roomLabel: 'H1',
    buildingId: 'b1',
    buildingLabel: 'Main',
    groupIds: ['g1'],
    groupsLabel: 'L1-A',
    ...partial,
  };
}

const entries: ScheduleViewEntry[] = [
  viewEntry({ sessionId: 's1' }),
  viewEntry({ sessionId: 's2', doctorId: 'd2', roomId: 'r2', buildingId: 'b2', groupIds: ['g2'], day: 2 }),
];

describe('filterEntriesForView', () => {
  it('filters by group, doctor, room, and building', () => {
    expect(filterEntriesForView(entries, 'group', 'g2').map((entry) => entry.sessionId)).toEqual(['s2']);
    expect(filterEntriesForView(entries, 'doctor', 'd1').map((entry) => entry.sessionId)).toEqual(['s1']);
    expect(filterEntriesForView(entries, 'room', 'r2').map((entry) => entry.sessionId)).toEqual(['s2']);
    expect(filterEntriesForView(entries, 'building', 'b2').map((entry) => entry.sessionId)).toEqual(['s2']);
  });

  it('returns everything for the exam calendar without a group focus', () => {
    expect(filterEntriesForView(entries, 'exam', null)).toHaveLength(2);
    expect(filterEntriesForView(entries, 'exam', 'g1').map((entry) => entry.sessionId)).toEqual(['s1']);
  });
});

describe('resolveFocus', () => {
  const options: FocusOption[] = [
    { id: 'g2', label: 'L1-B' },
    { id: 'g1', label: 'L1-A' },
  ];

  it('keeps a valid requested focus', () => {
    expect(resolveFocus(entries, 'group', options, 'g1')).toBe('g1');
  });

  it('falls back to the first option with entries, then the first option', () => {
    // g2 expires first in list order but is a valid option here; drop it to test fallback.
    const withoutG2 = options.filter((option) => option.id !== 'g1');
    expect(resolveFocus(entries, 'group', withoutG2, 'missing')).toBe('g2');
    expect(resolveFocus([], 'group', options, null)).toBe('g2');
    expect(resolveFocus(entries, 'group', [], null)).toBeNull();
  });

  it('skips options without entries', () => {
    const ordered: FocusOption[] = [
      { id: 'g-empty', label: 'Empty' },
      { id: 'g1', label: 'L1-A' },
    ];
    expect(resolveFocus(entries, 'group', ordered, null)).toBe('g1');
    expect(entriesForOption(entries, 'group', 'g1')).toHaveLength(1);
  });
});

describe('buildGrid', () => {
  it('marks covered cells when merging durations', () => {
    const long = viewEntry({ sessionId: 'long', day: 1, period: 1, durationPeriods: 3 });
    const grid = buildGrid([long], [0, 1, 2], 6, true);
    expect(grid[1]?.[1]?.entries).toHaveLength(1);
    expect(grid[2]?.[1]?.coveredBy?.sessionId).toBe('long');
    expect(grid[3]?.[1]?.coveredBy?.sessionId).toBe('long');
    expect(grid[4]?.[1]?.coveredBy).toBeNull();
  });

  it('does not merge for building views', () => {
    const long = viewEntry({ sessionId: 'long', day: 1, period: 1, durationPeriods: 3 });
    const grid = buildGrid([long], [0, 1, 2], 6, false);
    expect(grid[2]?.[1]?.coveredBy).toBeNull();
    expect(grid[2]?.[1]?.entries).toHaveLength(0);
  });

  it('ignores entries outside the grid', () => {
    const stray = viewEntry({ sessionId: 'stray', day: 9, period: 0 });
    const grid = buildGrid([stray], [0, 1], 4, true);
    expect(grid.flat().every((cell) => cell.entries.length === 0)).toBe(true);
  });
});

describe('examDateIso', () => {
  it('adds day offsets in UTC', () => {
    expect(examDateIso('2026-09-07', 0)).toBe('2026-09-07');
    expect(examDateIso('2026-09-07', 3)).toBe('2026-09-10');
    expect(examDateIso('2026-09-07', 30)).toBe('2026-10-07');
    expect(examDateIso('not-a-date', 1)).toBeNull();
  });
});
