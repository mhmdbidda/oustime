'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  ArrowLeft,
  History,
  Lock,
  LockOpen,
  Network,
  Radio,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ShieldAlert,
  Sparkles,
  UsersRound,
} from 'lucide-react';
import { toast } from 'sonner';
import { Link, useRouter } from '@/i18n/navigation';
import {
  loadEditorStateAction,
  moveEntryAction,
  reoptimizeScheduleAction,
  replaceEntriesAction,
  toggleEntryLockAction,
  type EditorMutationResult,
} from '@/lib/actions/schedule-editor';
import {
  applyEntryLocks,
  candidateEntries,
  placementsFromEntries,
  validateDrop,
  type DropIssue,
  type EditorValidationSummary,
  type ScheduleEditorEntry,
} from '@/lib/schedule/editor';
import {
  canRedo,
  canUndo,
  createHistory,
  historyDepth,
  pushHistory,
  redoHistory,
  resetHistory,
  undoHistory,
  type ScheduleHistory,
} from '@/lib/schedule/history';
import { validateSchedule } from '@/lib/scheduler';
import { buildExplainPanelData, type ExplanationLabels } from '@/lib/schedule/explain';
import { ExplainSessionButton } from '@/components/schedule/explain-panel';
import { explainNarrativeAction } from '@/lib/actions/ai';
import { AdvisorPanel } from '@/components/ai/advisor-panel';
import type { SessionKind } from '@/lib/scheduler/types';
import type { ScheduleEditorData } from '@/lib/supabase/queries/schedule-editor';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import type { Locale } from '@/i18n/routing';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

interface ScheduleEditorProps {
  data: ScheduleEditorData;
  canEdit: boolean;
}

type Feedback = { valid: boolean; reason?: string };

const kindStyles: Record<SessionKind, string> = {
  lecture: 'border-primary/30 bg-primary/10',
  lab: 'border-chart-2/40 bg-chart-2/10',
  section: 'border-chart-3/40 bg-chart-3/10',
  exam: 'border-destructive/30 bg-destructive/10',
};

function deleteFeedbackClass(feedback: Feedback | undefined): string {
  if (!feedback) return '';
  return feedback.valid
    ? 'bg-emerald-500/10 ring-2 ring-inset ring-emerald-500/70'
    : 'bg-destructive/10 ring-2 ring-inset ring-destructive/60';
}

export function ScheduleEditor({ data, canEdit }: ScheduleEditorProps) {
  const t = useTranslations('ScheduleEditor');
  const tGraph = useTranslations('ConflictGraph');
  const kinds = useTranslations('Schedules.kinds');
  const locale = useLocale() as Locale;
  const router = useRouter();

  const initialEntries = useMemo(() => data.entries, [data.entries]);
  const [history, setHistory] = useState<ScheduleHistory<ScheduleEditorEntry[]>>(() =>
    createHistory(initialEntries, 60),
  );
  const [validation, setValidation] = useState<EditorValidationSummary>(data.validation);
  const [dragging, setDragging] = useState<ScheduleEditorEntry | null>(null);
  const [feedback, setFeedback] = useState<Record<string, Feedback>>({});
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [live, setLive] = useState(false);
  const [reoptimizeOpen, setReoptimizeOpen] = useState(false);
  const historyRef = useRef(history);
  const localWriteUntilRef = useRef(0);
  const refreshGenerationRef = useRef(0);

  const entries = history.present;
  const entryBySession = useMemo(
    () => new Map(entries.map((entry) => [entry.sessionId, entry])),
    [entries],
  );
  const sessionById = useMemo(
    () => new Map(data.sessions.map((session) => [session.id, session])),
    [data.sessions],
  );
  const roomById = useMemo(() => new Map(data.rooms.map((room) => [room.id, room])), [data.rooms]);
  const unscheduled = useMemo(
    () => data.sessions.filter((session) => !entryBySession.has(session.id)),
    [data.sessions, entryBySession],
  );
  // `data.input` was built on the server from the entries at load time. Lock
  // toggles and realtime updates change locks locally, so re-apply them here
  // before validating drops; otherwise an unlocked session would still carry
  // its old pinned slot and every move would be rejected by the engine.
  const effectiveInput = useMemo(() => applyEntryLocks(data.input, entries), [data.input, entries]);

  // Explain Why recomputes locally against the editor's live entries.
  const explainLabels = useMemo<ExplanationLabels>(
    () => ({
      sessions: Object.fromEntries(
        data.sessions.map((session) => [
          session.id,
          [session.courseCode, session.courseName].filter(Boolean).join(' · ') || session.id,
        ]),
      ),
      rooms: Object.fromEntries(
        data.rooms.map((room) => [
          room.id,
          [room.code, room.name].filter(Boolean).join(' · ') || room.id,
        ]),
      ),
      doctors: data.doctorLabels ?? {},
      groups: data.groupLabels ?? {},
    }),
    [data.doctorLabels, data.groupLabels, data.rooms, data.sessions],
  );

  const loadExplanation = useCallback(
    (sessionId: string, sessionLabel: string) => async () => {
      const panel = buildExplainPanelData(
        effectiveInput,
        placementsFromEntries(entries),
        sessionId,
        {
          sessionLabel,
          dayLabels: data.dayLabels,
          periodLabels: data.periodLabels,
          labels: explainLabels,
          unscheduledReasons: data.unscheduled.find((entry) => entry.sessionId === sessionId)
            ?.reasons,
        },
      );
      if (!panel) throw new Error('session_not_found');
      return panel;
    },
    [data.dayLabels, data.periodLabels, data.unscheduled, effectiveInput, entries, explainLabels],
  );
  const depth = historyDepth(history);

  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  useEffect(() => {
    setHistory((current) => resetHistory(current, data.entries));
  }, [data.entries]);

  const actionError = useCallback(
    (code: string): string => {
      const key = `errors.${code}`;
      return t.has(key) ? t(key) : t('saveFailed');
    },
    [t],
  );

  const issueLabel = useCallback(
    (issue: DropIssue): string => {
      const key = `conflicts.${issue.code}`;
      if (t.has(key)) {
        const values: Record<string, string | number> = {};
        for (const [name, value] of Object.entries(issue.params)) values[name] = value;
        return t(key, values);
      }
      return issue.code;
    },
    [t],
  );

  const applyMutation = useCallback(
    (
      nextHistory: ScheduleHistory<ScheduleEditorEntry[]>,
      run: () => Promise<EditorMutationResult>,
    ): void => {
      if (busy) return;
      const previous = historyRef.current;
      setHistory(nextHistory);
      setBusy(true);
      localWriteUntilRef.current = Date.now() + 1500;
      void run()
        .then((result) => {
          if (!result.ok) {
            setHistory(previous);
            if (result.issues && result.issues.length > 0) {
              toast.error(result.issues.map(issueLabel).join(' · '));
            } else {
              toast.error(actionError(result.code));
            }
            return;
          }
          setHistory((current) => resetHistory(current, result.entries));
          setValidation(result.validation);
        })
        .catch(() => {
          setHistory(previous);
          toast.error(t('saveFailed'));
        })
        .finally(() => {
          setBusy(false);
        });
    },
    [actionError, busy, issueLabel, t],
  );

  const refreshFromServer = useCallback(
    async (options: { manual?: boolean } = {}) => {
      const generation = refreshGenerationRef.current + 1;
      refreshGenerationRef.current = generation;
      setSyncing(true);
      const result = await loadEditorStateAction({ scheduleId: data.schedule.id });
      if (generation !== refreshGenerationRef.current) return;
      setSyncing(false);
      if (!result.ok) {
        toast.error(actionError(result.code));
        return;
      }
      const current = historyRef.current.present;
      const changed = JSON.stringify(current) !== JSON.stringify(result.entries);
      setHistory((state) => resetHistory(state, result.entries));
      setValidation(result.validation);
      if (changed && Date.now() > localWriteUntilRef.current) {
        toast.info(t('collaboratorUpdated'));
      } else if (options.manual) {
        toast.success(t('refreshed'));
      }
    },
    [actionError, data.schedule.id, t],
  );

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`schedule-editor-${data.schedule.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'schedule_entries',
          filter: `schedule_id=eq.${data.schedule.id}`,
        },
        () => {
          void refreshFromServer();
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'schedules',
          filter: `id=eq.${data.schedule.id}`,
        },
        () => {
          router.refresh();
        },
      )
      .subscribe((status) => {
        setLive(status === 'SUBSCRIBED');
      });

    return () => {
      setLive(false);
      void supabase.removeChannel(channel);
    };
  }, [data.schedule.id, refreshFromServer, router]);

  function targetKey(day: number, period: number): string {
    return `slot:${day}:${period}`;
  }

  function roomKey(roomId: string): string {
    return `room:${roomId}`;
  }

  const baseValidation = useCallback(
    () => validateSchedule(effectiveInput, placementsFromEntries(entries)),
    [effectiveInput, entries],
  );

  function beginDrag(entry: ScheduleEditorEntry): void {
    if (!canEdit || busy || entry.locked) return;
    setDragging(entry);
    const base = baseValidation();
    const next: Record<string, Feedback> = {};
    for (const day of data.days) {
      for (let period = 0; period < data.periodsPerDay; period += 1) {
        const result = validateDrop(
          effectiveInput,
          entries,
          entry.sessionId,
          { day, period },
          { baseValidation: base },
        );
        next[targetKey(day, period)] = {
          valid: result.valid,
          reason: result.issues[0] ? issueLabel(result.issues[0]) : undefined,
        };
      }
    }
    const current = entryBySession.get(entry.sessionId);
    if (current) {
      for (const room of data.rooms) {
        const result = validateDrop(
          effectiveInput,
          entries,
          entry.sessionId,
          { day: current.day, period: current.period, roomId: room.id },
          { baseValidation: base },
        );
        next[roomKey(room.id)] = {
          valid: result.valid,
          reason: result.issues[0] ? issueLabel(result.issues[0]) : undefined,
        };
      }
    }
    setFeedback(next);
  }

  function endDrag(): void {
    setDragging(null);
    setFeedback({});
  }

  function dropAt(day: number, period: number): void {
    if (!dragging || busy) return;
    const target = { day, period };
    const check = validateDrop(effectiveInput, entries, dragging.sessionId, target, {
      baseValidation: baseValidation(),
    });
    if (!check.valid) {
      toast.error(check.issues.map(issueLabel).join(' · ') || t('invalidDrop'));
      endDrag();
      return;
    }
    const candidate = candidateEntries(entries, dragging.sessionId, target);
    const nextHistory = pushHistory(history, candidate);
    endDrag();
    applyMutation(nextHistory, () =>
      moveEntryAction({
        scheduleId: data.schedule.id,
        locale,
        sessionId: dragging.sessionId,
        day,
        period,
        roomId: entryBySession.get(dragging.sessionId)?.roomId ?? null,
      }),
    );
  }

  function dropRoom(roomId: string): void {
    if (!dragging || busy) return;
    const current = entryBySession.get(dragging.sessionId);
    if (!current) {
      toast.error(t('needSlotFirst'));
      endDrag();
      return;
    }
    const target = { day: current.day, period: current.period, roomId };
    const check = validateDrop(effectiveInput, entries, dragging.sessionId, target, {
      baseValidation: baseValidation(),
    });
    if (!check.valid) {
      toast.error(check.issues.map(issueLabel).join(' · ') || t('invalidDrop'));
      endDrag();
      return;
    }
    const candidate = candidateEntries(entries, dragging.sessionId, target);
    const nextHistory = pushHistory(history, candidate);
    endDrag();
    applyMutation(nextHistory, () =>
      moveEntryAction({
        scheduleId: data.schedule.id,
        locale,
        sessionId: dragging.sessionId,
        day: current.day,
        period: current.period,
        roomId,
      }),
    );
  }

  function undo(): void {
    if (busy || !canUndo(history)) return;
    const next = undoHistory(history);
    applyMutation(next, () =>
      replaceEntriesAction({ scheduleId: data.schedule.id, locale, entries: next.present }),
    );
  }

  function redo(): void {
    if (busy || !canRedo(history)) return;
    const next = redoHistory(history);
    applyMutation(next, () =>
      replaceEntriesAction({ scheduleId: data.schedule.id, locale, entries: next.present }),
    );
  }

  function toggleLock(entry: ScheduleEditorEntry): void {
    if (busy) return;
    const nextEntries = entries.map((item) =>
      item.sessionId === entry.sessionId ? { ...item, locked: !item.locked } : item,
    );
    const nextHistory = pushHistory(history, nextEntries);
    applyMutation(nextHistory, () =>
      toggleEntryLockAction({
        scheduleId: data.schedule.id,
        locale,
        sessionId: entry.sessionId,
        locked: !entry.locked,
      }),
    );
  }

  function reoptimize(): void {
    setReoptimizeOpen(false);
    if (busy) return;
    setBusy(true);
    localWriteUntilRef.current = Date.now() + 2000;
    void reoptimizeScheduleAction({ scheduleId: data.schedule.id, locale })
      .then((result) => {
        if (!result.ok) {
          toast.error(actionError(result.code));
          return;
        }
        setHistory((current) => resetHistory(current, result.entries));
        setValidation(result.validation);
        toast.success(
          t('reoptimized', { scheduled: result.scheduled, unscheduled: result.unscheduled }),
        );
      })
      .catch(() => toast.error(t('saveFailed')))
      .finally(() => setBusy(false));
  }

  const lockedCount = entries.filter((entry) => entry.locked).length;

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <Button variant="ghost" size="sm" className="-ms-2" asChild>
          <Link href={`/schedules/${data.schedule.id}`}>
            <ArrowLeft className="me-1.5 size-4 rtl:rotate-180" />
            {t('backToSchedule')}
          </Link>
        </Button>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl" dir="auto">
              {data.schedule.name}
            </h1>
            <p className="text-sm text-muted-foreground">
              {t('subtitle', {
                version: data.schedule.version,
                entries: entries.length,
                locked: lockedCount,
              })}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={live ? 'success' : 'outline'} className="gap-1.5">
              <Radio className={cn('size-3', live && 'animate-pulse')} />
              {live ? t('live') : t('offline')}
            </Badge>
            <Button variant="outline" size="sm" asChild>
              <Link href={`/schedules/${data.schedule.id}/versions`}>
                <History className="me-1.5 size-4" />
                {t('versions')}
              </Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href={`/schedules/${data.schedule.id}/graph`}>
                <Network className="me-1.5 size-4" />
                {tGraph('title')}
              </Link>
            </Button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-background p-3">
        <Button variant="outline" size="sm" onClick={undo} disabled={!canUndo(history) || busy}>
          <RotateCcw className="me-1.5 size-4" />
          {t('undo')}
        </Button>
        <Button variant="outline" size="sm" onClick={redo} disabled={!canRedo(history) || busy}>
          <RotateCw className="me-1.5 size-4" />
          {t('redo')}
        </Button>
        <span className="hidden text-xs text-muted-foreground sm:inline">
          {t('historyDepth', { undo: depth.undo, redo: depth.redo })}
        </span>
        <span className="mx-1 hidden h-5 w-px bg-border sm:block" aria-hidden />
        <Button
          variant="outline"
          size="sm"
          onClick={() => void refreshFromServer({ manual: true })}
          disabled={syncing}
        >
          <RefreshCw className={cn('me-1.5 size-4', syncing && 'animate-spin')} />
          {t('refresh')}
        </Button>
        <Button size="sm" onClick={() => setReoptimizeOpen(true)} disabled={busy || !canEdit}>
          <Sparkles className="me-1.5 size-4" />
          {t('reoptimize')}
        </Button>
        <div className="ms-auto flex flex-wrap items-center gap-2">
          <Badge variant={validation.hardCount > 0 ? 'destructive' : 'success'}>
            {validation.hardCount > 0
              ? t('hardViolations', { count: validation.hardCount })
              : t('noConflicts')}
          </Badge>
          <Badge variant="secondary">
            {t('softScore', { score: validation.score.toFixed(2) })}
          </Badge>
          {busy || syncing ? (
            <span className="text-xs text-muted-foreground">{t('saving')}</span>
          ) : (
            <span className="text-xs text-muted-foreground">{t('autosave')}</span>
          )}
        </div>
      </div>

      {validation.hardCount > 0 ? (
        <div className="flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
          <div className="space-y-1">
            <p className="font-medium">{t('conflictTitle')}</p>
            <ul className="list-inside list-disc space-y-0.5 text-xs text-muted-foreground">
              {validation.violations
                .filter((violation) => violation.nature === 'hard')
                .slice(0, 6)
                .map((violation, index) => (
                  <li key={`${violation.code}-${index}`} dir="auto">
                    {t.has(`conflicts.${violation.code}`)
                      ? t(`conflicts.${violation.code}`, violation.params)
                      : violation.code}
                  </li>
                ))}
            </ul>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="overflow-x-auto rounded-xl border bg-background">
          <table className="w-full min-w-[760px] border-collapse text-sm">
            <thead>
              <tr className="bg-muted/40">
                <th className="w-28 border-b border-e px-3 py-2 text-start text-xs font-medium text-muted-foreground">
                  {t('period')}
                </th>
                {data.days.map((day) => (
                  <th key={day} className="border-b px-3 py-2 text-start font-semibold" dir="auto">
                    {data.dayLabels[day] ?? String(day)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: data.periodsPerDay }, (_, period) => (
                <tr key={period}>
                  <th
                    scope="row"
                    className="border-b border-e bg-muted/20 px-3 py-2 text-start text-xs font-medium tabular-nums text-muted-foreground"
                    dir="ltr"
                  >
                    {data.periodLabels[period] ?? String(period + 1)}
                  </th>
                  {data.days.map((day) => {
                    const cellEntries = entries.filter(
                      (entry) => entry.day === day && entry.period === period,
                    );
                    const state = dragging ? feedback[targetKey(day, period)] : undefined;
                    return (
                      <td
                        key={`${day}:${period}`}
                        className={cn(
                          'min-h-20 border-b p-1.5 align-top transition-colors',
                          state && deleteFeedbackClass(state),
                        )}
                        title={state?.reason}
                        onDragOver={(event) => {
                          if (!dragging) return;
                          event.preventDefault();
                          event.dataTransfer.dropEffect = state?.valid === false ? 'none' : 'move';
                        }}
                        onDrop={(event) => {
                          event.preventDefault();
                          dropAt(day, period);
                        }}
                      >
                        <div className="space-y-1.5">
                          {cellEntries.map((entry) => {
                            const session = sessionById.get(entry.sessionId);
                            if (!session) return null;
                            const room = entry.roomId ? roomById.get(entry.roomId) : undefined;
                            return (
                              <div
                                key={entry.sessionId}
                                draggable={canEdit && !entry.locked && !busy}
                                onDragStart={(event) => {
                                  event.dataTransfer.effectAllowed = 'move';
                                  event.dataTransfer.setData('text/plain', entry.sessionId);
                                  beginDrag(entry);
                                }}
                                onDragEnd={endDrag}
                                className={cn(
                                  'group cursor-grab rounded-md border px-2 py-1.5 text-start shadow-sm active:cursor-grabbing',
                                  kindStyles[session.kind],
                                  entry.locked && 'cursor-default ring-1 ring-amber-500/60',
                                  busy && 'cursor-wait opacity-80',
                                )}
                              >
                                <div className="flex items-start justify-between gap-1.5">
                                  <p className="min-w-0 text-xs font-semibold">
                                    <span dir="ltr">{session.courseCode}</span>
                                    <span className="ms-1 font-normal text-muted-foreground">
                                      {kinds(session.kind)}
                                    </span>
                                  </p>
                                  <span className="flex shrink-0 items-start gap-0.5">
                                    <ExplainSessionButton
                                      sessionId={entry.sessionId}
                                      sessionLabel={
                                        [session.courseCode, session.courseName]
                                          .filter(Boolean)
                                          .join(' · ') || session.id
                                      }
                                      load={loadExplanation(
                                        entry.sessionId,
                                        [session.courseCode, session.courseName]
                                          .filter(Boolean)
                                          .join(' · ') || session.id,
                                      )}
                                      onExplainWithAi={() =>
                                        explainNarrativeAction({
                                          scheduleId: data.schedule.id,
                                          sessionId: entry.sessionId,
                                          locale,
                                        })
                                      }
                                    />
                                    <button
                                      type="button"
                                      className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-background/70 hover:text-foreground"
                                      onClick={() => toggleLock(entry)}
                                      disabled={busy}
                                      aria-label={entry.locked ? t('unlock') : t('lock')}
                                      title={entry.locked ? t('unlock') : t('lock')}
                                    >
                                      {entry.locked ? (
                                        <Lock className="size-3.5" />
                                      ) : (
                                        <LockOpen className="size-3.5" />
                                      )}
                                    </button>
                                  </span>
                                </div>
                                <p
                                  className="truncate text-xs font-medium"
                                  title={session.courseName}
                                  dir="auto"
                                >
                                  {session.courseName}
                                </p>
                                <p
                                  className="truncate text-[11px] text-muted-foreground"
                                  dir="auto"
                                >
                                  {room ? `${room.code} · ${room.name}` : t('noRoom')}
                                  {session.durationPeriods > 1
                                    ? ` · ×${session.durationPeriods}`
                                    : ''}
                                </p>
                                {session.groupsLabel ? (
                                  <p
                                    className="truncate text-[11px] text-muted-foreground"
                                    title={session.groupsLabel}
                                  >
                                    {session.groupsLabel}
                                  </p>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">{t('roomsTitle')}</CardTitle>
              <CardDescription>{t('roomsDescription')}</CardDescription>
            </CardHeader>
            <CardContent className="max-h-[28rem] space-y-1.5 overflow-y-auto">
              {data.rooms.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('noRooms')}</p>
              ) : (
                data.rooms.map((room) => {
                  const state = dragging ? feedback[roomKey(room.id)] : undefined;
                  return (
                    <div
                      key={room.id}
                      className={cn(
                        'rounded-lg border p-2 text-xs transition-colors',
                        state && deleteFeedbackClass(state),
                        !room.active && 'opacity-60',
                      )}
                      title={state?.reason}
                      onDragOver={(event) => {
                        if (!dragging) return;
                        event.preventDefault();
                        event.dataTransfer.dropEffect = state?.valid === false ? 'none' : 'move';
                      }}
                      onDrop={(event) => {
                        event.preventDefault();
                        dropRoom(room.id);
                      }}
                    >
                      <p className="flex items-center justify-between gap-2 font-medium">
                        <span dir="ltr">{room.code}</span>
                        <Badge variant="outline" className="text-[10px]">
                          {t(`roomTypes.${room.type}`)}
                        </Badge>
                      </p>
                      <p className="truncate text-muted-foreground" dir="auto">
                        {room.name}
                      </p>
                      <p className="text-[11px] text-muted-foreground" dir="auto">
                        {room.buildingName ? `${room.buildingName} · ` : ''}
                        {t('capacity', { count: room.capacity })}
                      </p>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <UsersRound className="size-4" />
                {t('unscheduledTitle')}
                {unscheduled.length > 0 ? (
                  <Badge variant="destructive">{unscheduled.length}</Badge>
                ) : null}
              </CardTitle>
              <CardDescription>{t('unscheduledDescription')}</CardDescription>
            </CardHeader>
            <CardContent className="max-h-80 space-y-2 overflow-y-auto">
              {unscheduled.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('allScheduled')}</p>
              ) : (
                unscheduled.map((session) => (
                  <div
                    key={session.id}
                    draggable={canEdit && !busy}
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = 'move';
                      event.dataTransfer.setData('text/plain', session.id);
                      beginDrag({
                        sessionId: session.id,
                        day: 0,
                        period: 0,
                        roomId: null,
                        locked: false,
                      });
                    }}
                    onDragEnd={endDrag}
                    className={cn(
                      'cursor-grab rounded-lg border px-2 py-1.5 text-xs shadow-sm active:cursor-grabbing',
                      kindStyles[session.kind],
                    )}
                  >
                    <div className="flex items-start justify-between gap-1">
                      <p className="font-semibold" dir="ltr">
                        {session.courseCode}
                      </p>
                      <ExplainSessionButton
                        sessionId={session.id}
                        sessionLabel={
                          [session.courseCode, session.courseName].filter(Boolean).join(' · ') ||
                          session.id
                        }
                        load={loadExplanation(
                          session.id,
                          [session.courseCode, session.courseName].filter(Boolean).join(' · ') ||
                            session.id,
                        )}
                        onExplainWithAi={() =>
                          explainNarrativeAction({
                            scheduleId: data.schedule.id,
                            sessionId: session.id,
                            locale,
                          })
                        }
                      />
                    </div>
                    <p className="truncate font-medium" dir="auto">
                      {session.courseName}
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {kinds(session.kind)}
                      {session.durationPeriods > 1 ? ` · ×${session.durationPeriods}` : ''}
                    </p>
                    <div className="mt-2">
                      <AdvisorPanel
                        scheduleId={data.schedule.id}
                        sessionId={session.id}
                        sessionLabel={
                          [session.courseCode, session.courseName].filter(Boolean).join(' · ') ||
                          session.id
                        }
                        canEdit={canEdit}
                        disabled={busy}
                        onApplied={(nextEntries, nextValidation) => {
                          setHistory((current) => resetHistory(current, nextEntries));
                          setValidation(nextValidation);
                        }}
                      />
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <p className="text-xs text-muted-foreground">{t('dragHint')}</p>
        </div>
      </div>

      <AlertDialog open={reoptimizeOpen} onOpenChange={setReoptimizeOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('reoptimizeTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('reoptimizeDescription', { locked: lockedCount })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <Button onClick={reoptimize} disabled={busy}>
              <Sparkles className="me-1.5 size-4" />
              {t('reoptimize')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
