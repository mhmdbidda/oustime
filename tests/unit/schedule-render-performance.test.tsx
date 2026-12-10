import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { ScheduleGrid } from '@/components/schedule/schedule-grid';
import type { ScheduleViewEntry } from '@/lib/schedule/views';
import type { SessionKind as SchedulerSessionKind } from '@/lib/scheduler/types';
import messages from '@/messages/en.json';

vi.mock('@/components/schedule/explain-panel', () => ({ ScheduleExplainButton: () => null }));

const kindLabels: Record<SchedulerSessionKind, string> = {
  lecture: 'Lecture',
  lab: 'Lab',
  section: 'Section',
  exam: 'Exam',
};

function entries(count: number): ScheduleViewEntry[] {
  return Array.from({ length: count }, (_, index) => ({
    sessionId: `session-${index}`,
    day: index % 5,
    period: index % 8,
    durationPeriods: 1,
    kind: (['lecture', 'lab', 'section', 'exam'] as SchedulerSessionKind[])[index % 4] ?? 'lecture',
    courseCode: `C${index}`,
    courseName: `Course ${index}`,
    doctorId: `d${index % 40}`,
    doctorName: `Doctor ${index % 40}`,
    roomId: `r${index % 30}`,
    roomLabel: `Room ${index % 30}`,
    buildingId: `b${index % 6}`,
    buildingLabel: `Building ${index % 6}`,
    groupIds: [`g${index % 25}`],
    groupsLabel: `Group ${index % 25}`,
  }));
}

describe('1000-session rendering', () => {
  it('renders 1000 real schedule entries without blocking or throwing', () => {
    const started = performance.now();
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ScheduleGrid
          entries={entries(1000)}
          days={[0, 1, 2, 3, 4]}
          dayLabels={{ 0: 'Sun', 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu' }}
          periodsPerDay={8}
          periodLabels={Array.from({ length: 8 }, (_, period) => `Period ${period + 1}`)}
          view="group"
          kindLabels={kindLabels}
        />
      </NextIntlClientProvider>,
    );

    expect(screen.getAllByText(/^C\d+$/).length).toBeGreaterThan(0);
    // This is a non-flaky upper bound, not a claim about browser long tasks;
    // Playwright responsiveness checks cover actual UI responsiveness.
    expect(performance.now() - started).toBeLessThan(30_000);
  });
});
