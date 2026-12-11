import {
  buildGrid,
  sortEntriesForCalendar,
  type ScheduleViewEntry,
  type ScheduleViewKind,
} from '@/lib/schedule/views';
import { cn } from '@/lib/utils';
import { ScheduleExplainButton } from '@/components/schedule/explain-panel';
import type { SessionKind } from '@/lib/scheduler/types';

/**
 * Brand session palette: teal for lectures, gold for labs, a lighter teal
 * for sections, and a restrained rose for exams. Explicit colors (not
 * theme tokens) keep cards readable in light, dark, and print
 * (`print-color-adjust: exact` on the card).
 */
const kindStyles: Record<SessionKind, { card: string; dot: string }> = {
  lecture: {
    card: 'border-teal-700/40 bg-teal-700/10 text-teal-800 dark:border-teal-300/40 dark:bg-teal-300/10 dark:text-teal-100',
    dot: 'bg-teal-600 dark:bg-teal-300',
  },
  lab: {
    card: 'border-gold-600/45 bg-gold-500/15 text-gold-800 dark:border-gold-400/45 dark:bg-gold-500/15 dark:text-gold-100',
    dot: 'bg-gold-500',
  },
  section: {
    card: 'border-teal-500/40 bg-teal-500/10 text-teal-800 dark:border-teal-400/40 dark:bg-teal-400/10 dark:text-teal-100',
    dot: 'bg-teal-400',
  },
  exam: {
    card: 'border-rose-600/40 bg-rose-500/10 text-rose-700 dark:border-rose-400/40 dark:bg-rose-400/10 dark:text-rose-100',
    dot: 'bg-rose-500',
  },
};

interface EntryCardProps {
  entry: ScheduleViewEntry;
  kindLabel: string;
  showDoctor: boolean;
  showRoom: boolean;
  showGroups: boolean;
  explainScheduleId?: string;
}

function EntryCard({
  entry,
  kindLabel,
  showDoctor,
  showRoom,
  showGroups,
  explainScheduleId,
}: EntryCardProps) {
  const style = kindStyles[entry.kind];
  const sessionLabel = [entry.courseCode, entry.courseName].filter(Boolean).join(' · ');
  const hoverTitle = [
    sessionLabel,
    entry.doctorName,
    entry.roomLabel,
    entry.groupsLabel,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div
      title={hoverTitle || undefined}
      className={cn(
        'rounded-lg border px-2 py-1.5 text-start shadow-sm transition-all hover:-translate-y-px hover:shadow-lift [print-color-adjust:exact] print:translate-y-0 print:shadow-none',
        style.card,
      )}
    >
      <div className="flex items-start justify-between gap-1">
        <p className="flex items-center gap-1.5 text-xs font-semibold">
          <span className={cn('size-2 shrink-0 rounded-full', style.dot)} aria-hidden />
          <span dir="ltr">{entry.courseCode}</span>
          <span className="sr-only">({kindLabel})</span>
        </p>
        {explainScheduleId ? (
          <ScheduleExplainButton
            scheduleId={explainScheduleId}
            sessionId={entry.sessionId}
            sessionLabel={sessionLabel || entry.sessionId}
          />
        ) : null}
      </div>
      {entry.courseName ? (
        <p className="mt-0.5 truncate text-xs font-medium text-foreground" title={entry.courseName}>
          {entry.courseName}
        </p>
      ) : null}
      {showDoctor && entry.doctorName ? (
        <p className="truncate text-[11px] text-muted-foreground" title={entry.doctorName}>
          {entry.doctorName}
        </p>
      ) : null}
      {showRoom && entry.roomLabel ? (
        <p
          className="truncate text-[11px] text-muted-foreground"
          title={entry.roomLabel}
          dir="auto"
        >
          {entry.roomLabel}
        </p>
      ) : null}
      {showGroups && entry.groupsLabel ? (
        <p className="truncate text-[11px] text-muted-foreground" title={entry.groupsLabel}>
          {entry.groupsLabel}
        </p>
      ) : null}
      {entry.durationPeriods > 1 ? (
        <p className="text-[11px] tabular-nums text-muted-foreground">×{entry.durationPeriods}</p>
      ) : null}
    </div>
  );
}

interface ScheduleGridProps {
  className?: string;
  entries: ScheduleViewEntry[];
  days: number[];
  dayLabels: Record<number, string>;
  periodsPerDay: number;
  periodLabels: string[];
  view: ScheduleViewKind;
  kindLabels: Record<SessionKind, string>;
  explainScheduleId?: string;
}

export function ScheduleGrid({
  entries,
  days,
  dayLabels,
  periodsPerDay,
  periodLabels,
  view,
  kindLabels,
  explainScheduleId,
  className,
}: ScheduleGridProps) {
  const mergeDurations = view === 'group' || view === 'doctor' || view === 'room';
  const grid = buildGrid(entries, days, periodsPerDay, mergeDurations);
  const showDoctor = view !== 'doctor';
  const showRoom = view !== 'room';
  const showGroups = view !== 'group';

  // Fits its content when short; when taller than the space under the page
  // header it scrolls internally instead of creating a second page scrollbar.
  return (
    <div
      className={cn(
        // contain-paint stops the tall table's overflow from propagating to
        // the document height (screens of blank scroll) in Chromium.
        'max-h-[calc(100dvh-15rem)] min-h-0 min-w-0 overflow-auto rounded-2xl border bg-background shadow-soft contain-paint print:max-h-none print:overflow-visible print:rounded-none print:border-0 print:shadow-none print:contain-none',
        className,
      )}
    >
      <table className="w-full min-w-[680px] border-collapse text-sm print:min-w-0">
        <thead>
          <tr className="bg-teal-50 dark:bg-teal-900/50">
            <th
              scope="col"
              className="sticky start-0 top-0 z-30 w-28 border-b border-e bg-teal-50 px-3 py-2 text-start font-medium text-muted-foreground shadow-[inset_-1px_0_0_hsl(var(--border))] dark:bg-teal-950"
            >
              <span className="sr-only">—</span>
            </th>
            {days.map((day) => (
              <th
                key={day}
                scope="col"
                className="sticky top-0 z-20 border-b bg-teal-50 px-3 py-2 text-start font-semibold dark:bg-teal-950"
                dir="auto"
              >
                {dayLabels[day] ?? String(day)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.map((row, periodIndex) => (
            <tr key={periodIndex} className="align-top [&:hover_th]:bg-teal-50/80 dark:[&:hover_th]:bg-teal-900/40">
              <th
                scope="row"
                className="sticky start-0 z-10 w-28 border-b border-e bg-background px-3 py-2 text-start font-medium tabular-nums text-muted-foreground shadow-[inset_-1px_0_0_hsl(var(--border))]"
                dir="ltr"
              >
                {periodLabels[periodIndex] ?? String(periodIndex + 1)}
              </th>
              {row.map((cell, dayIndex) => {
                if (cell.coveredBy) return null;
                const single = cell.entries.length === 1 ? cell.entries[0] : undefined;
                const rowSpan =
                  mergeDurations && single
                    ? Math.min(Math.max(1, single.durationPeriods), periodsPerDay - periodIndex)
                    : 1;
                return (
                  <td
                    key={dayIndex}
                    rowSpan={rowSpan}
                    className="min-w-36 border-b px-2 py-1.5 align-top transition-colors hover:bg-teal-50/50 dark:hover:bg-teal-900/20"
                  >
                    <div className="space-y-1.5">
                      {cell.entries.map((entry) => (
                        <EntryCard
                          key={entry.sessionId}
                          entry={entry}
                          kindLabel={kindLabels[entry.kind]}
                          showDoctor={showDoctor}
                          showRoom={showRoom}
                          showGroups={showGroups}
                          explainScheduleId={explainScheduleId}
                        />
                      ))}
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface ExamCalendarProps {
  entries: ScheduleViewEntry[];
  days: number[];
  dayLabels: Record<number, string>;
  periodLabels: string[];
  kindLabels: Record<SessionKind, string>;
  explainScheduleId?: string;
}

export function ExamCalendar({
  entries,
  days,
  dayLabels,
  periodLabels,
  kindLabels,
  explainScheduleId,
}: ExamCalendarProps) {
  const sorted = sortEntriesForCalendar(entries);
  const byDay = new Map<number, ScheduleViewEntry[]>();
  for (const day of days) byDay.set(day, []);
  for (const entry of sorted) {
    const list = byDay.get(entry.day) ?? [];
    list.push(entry);
    byDay.set(entry.day, list);
  }

  return (
    <div className="space-y-4">
      {days.map((day) => {
        const dayEntries = byDay.get(day) ?? [];
        return (
          <section
            key={day}
            className="rounded-2xl border bg-background p-4 shadow-soft print:break-inside-avoid print:shadow-none"
          >
            <h3 className="flex items-center gap-2 text-sm font-semibold" dir="auto">
              <span aria-hidden="true" className="h-4 w-1 rounded-full bg-gold-500" />
              {dayLabels[day] ?? String(day)}
            </h3>
            {dayEntries.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">—</p>
            ) : (
              <ul className="mt-3 divide-y">
                {dayEntries.map((entry) => (
                  <li
                    key={entry.sessionId}
                    className="flex flex-col gap-2 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-medium tabular-nums" dir="ltr">
                        {periodLabels[entry.period] ?? String(entry.period + 1)}
                      </p>
                      <p className="text-xs text-muted-foreground" dir="auto">
                        {kindLabels[entry.kind]}
                      </p>
                    </div>
                    <div className="min-w-0 sm:max-w-md sm:flex-1">
                      <EntryCard
                        entry={entry}
                        kindLabel={kindLabels[entry.kind]}
                        showDoctor
                        showRoom
                        showGroups
                        explainScheduleId={explainScheduleId}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
