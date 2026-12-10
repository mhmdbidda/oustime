import {
  buildGrid,
  sortEntriesForCalendar,
  type ScheduleViewEntry,
  type ScheduleViewKind,
} from '@/lib/schedule/views';
import { cn } from '@/lib/utils';
import { ScheduleExplainButton } from '@/components/schedule/explain-panel';
import type { SessionKind } from '@/lib/scheduler/types';

const kindStyles: Record<SessionKind, { card: string; dot: string }> = {
  lecture: {
    card: 'border-primary/30 bg-primary/10 text-primary',
    dot: 'bg-primary',
  },
  lab: {
    card: 'border-chart-2/40 bg-chart-2/10 text-chart-2',
    dot: 'bg-chart-2',
  },
  section: {
    card: 'border-chart-3/40 bg-chart-3/10 text-chart-3',
    dot: 'bg-chart-3',
  },
  exam: {
    card: 'border-destructive/30 bg-destructive/10 text-destructive',
    dot: 'bg-destructive',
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
  return (
    <div
      className={cn(
        'rounded-md border px-2 py-1.5 text-start shadow-sm [print-color-adjust:exact]',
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
}: ScheduleGridProps) {
  const mergeDurations = view === 'group' || view === 'doctor' || view === 'room';
  const grid = buildGrid(entries, days, periodsPerDay, mergeDurations);
  const showDoctor = view !== 'doctor';
  const showRoom = view !== 'room';
  const showGroups = view !== 'group';

  return (
    <div className="overflow-x-auto rounded-xl border bg-background print:overflow-visible print:rounded-none print:border-0">
      <table className="w-full min-w-[680px] border-collapse text-sm print:min-w-0">
        <thead>
          <tr className="bg-muted/40">
            <th
              scope="col"
              className="w-28 border-b border-e px-3 py-2 text-start font-medium text-muted-foreground"
            >
              <span className="sr-only">—</span>
            </th>
            {days.map((day) => (
              <th
                key={day}
                scope="col"
                className="border-b px-3 py-2 text-start font-semibold"
                dir="auto"
              >
                {dayLabels[day] ?? String(day)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.map((row, periodIndex) => (
            <tr key={periodIndex} className="align-top">
              <th
                scope="row"
                className="w-28 border-b border-e bg-muted/20 px-3 py-2 text-start font-medium tabular-nums text-muted-foreground"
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
                    className="min-w-36 border-b px-2 py-1.5 align-top"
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
            className="rounded-xl border bg-background p-4 print:break-inside-avoid"
          >
            <h3 className="text-sm font-semibold" dir="auto">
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
