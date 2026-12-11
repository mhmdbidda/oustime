'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type * as React from 'react';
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
  type DropTarget,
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
  lecture:
    'border-teal-700/40 bg-teal-700/10 dark:border-teal-300/40 dark:bg-teal-300/10',
  lab: 'border-gold-600/45 bg-gold-500/15 dark:border-gold-400/45 dark:bg-gold-500/15',
  section:
    'border-teal-500/40 bg-teal-500/10 dark:border-teal-400/40 dark:bg-teal-400/10',
  exam: 'border-rose-600/40 bg-rose-500/10 dark:border-rose-400/40 dark:bg-rose-400/10',
};

function deleteFeedbackClass(feedback: Feedback | undefined): string {
  if (!feedback) return '';
  return feedback.valid
    ? 'bg-success/15 shadow-[inset_0_0_0_2px_hsl(var(--success))] print:shadow-none'
    : 'bg-destructive/15 shadow-[inset_0_0_0_2px_hsl(var(--destructive))] print:shadow-none';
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
  const [keyboardSessionId, setKeyboardSessionId] = useState('');
  const [keyboardDay, setKeyboardDay] = useState(0);
  const [keyboardPeriod, setKeyboardPeriod] = useState(0);
  const [keyboardRoomId, setKeyboardRoomId] = useState('');
  const [keyboardFeedback, setKeyboardFeedback] = useState<DropIssue[]>([]);
  const [keyboardAnnouncement, setKeyboardAnnouncement] = useState('');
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
  const entriesBySlot = useMemo(() => {
    const result = new Map<string, ScheduleEditorEntry[]>();
    for (const entry of entries) {
      const key = `${entry.day}:${entry.period}`;
      const list = result.get(key) ?? [];
      list.push(entry);
      result.set(key, list);
    }
    return result;
  }, [entries]);
  const sessionById = useMemo(
    () => new Map(data.sessions.map((session) => [session.id, session])),
    [data.sessions],
  );
  const roomById = useMemo(() => new Map(data.rooms.map((room) => [room.id, room])), [data.rooms]);
  const unscheduled = useMemo(
    () => data.sessions.filter((session) => !entryBySession.has(session.id)),
    [data.sessions, entryBySession],
  );
  const sessionOptions = useMemo(
    () =>
      [...data.sessions].sort((a, b) => {
        const aLabel = [a.courseCode, a.courseName].filter(Boolean).join(' ');
        const bLabel = [b.courseCode, b.courseName].filter(Boolean).join(' ');
        return aLabel.localeCompare(bLabel) || a.id.localeCompare(b.id);
      }),
    [data.sessions],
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
            const message =
              result.issues && result.issues.length > 0
                ? result.issues.map(issueLabel).join(' · ')
                : actionError(result.code);
            if (result.issues && result.issues.length > 0) setKeyboardFeedback(result.issues);
            toast.error(message);
            setKeyboardAnnouncement(message);
            return;
          }
          setHistory((current) => resetHistory(current, result.entries));
          setValidation(result.validation);
          setKeyboardAnnouncement(t('moveSuccess'));
        })
        .catch(() => {
          setHistory(previous);
          toast.error(t('saveFailed'));
          setKeyboardAnnouncement(t('saveFailed'));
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

  function submitMove(sessionId: string, target: DropTarget): boolean {
    if (!canEdit || busy || !sessionId) return false;
    const check = validateDrop(effectiveInput, entries, sessionId, target, {
      baseValidation: baseValidation(),
    });
    if (!check.valid) {
      const message = check.issues.map(issueLabel).join(' · ') || t('invalidDrop');
      toast.error(message);
      setKeyboardFeedback(check.issues);
      setKeyboardAnnouncement(message);
      return false;
    }
    const current = entryBySession.get(sessionId);
    const day = target.day;
    const period = target.period;
    const roomId = target.roomId === undefined ? (current?.roomId ?? null) : target.roomId;
    const candidate = candidateEntries(entries, sessionId, target);
    const nextHistory = pushHistory(history, candidate);
    setKeyboardFeedback([]);
    setKeyboardAnnouncement(t('saving'));
    applyMutation(nextHistory, () =>
      moveEntryAction({
        scheduleId: data.schedule.id,
        locale,
        sessionId,
        day,
        period,
        roomId,
      }),
    );
    return true;
  }

  function dropAt(day: number, period: number): void {
    if (!dragging || busy) return;
    const sessionId = dragging.sessionId;
    submitMove(sessionId, { day, period });
    endDrag();
  }

  function dropRoom(roomId: string): void {
    if (!dragging || busy) return;
    const current = entryBySession.get(dragging.sessionId);
    if (!current) {
      toast.error(t('needSlotFirst'));
      endDrag();
      return;
    }
    submitMove(dragging.sessionId, { day: current.day, period: current.period, roomId });
    endDrag();
  }

  function chooseKeyboardSession(sessionId: string): void {
    setKeyboardSessionId(sessionId);
    const current = entryBySession.get(sessionId);
    setKeyboardDay(current?.day ?? data.days[0] ?? 0);
    setKeyboardPeriod(current?.period ?? 0);
    setKeyboardRoomId(current?.roomId ?? data.rooms[0]?.id ?? '');
    setKeyboardFeedback([]);
    setKeyboardAnnouncement('');
  }

  function keyboardMove(): void {
    if (!keyboardSessionId || busy || !canEdit) return;
    const sessionId = keyboardSessionId;
    submitMove(sessionId, {
      day: keyboardDay,
      period: keyboardPeriod,
      roomId: keyboardRoomId || null,
    });
  }

  function isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));
  }

  function handleEditorKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'Escape') {
      setKeyboardFeedback([]);
      endDrag();
      return;
    }
    if (!(event.ctrlKey || event.metaKey) || event.altKey || isEditableTarget(event.target)) return;
    const key = event.key.toLowerCase();
    if (key === 'z') {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
    } else if (key === 'y') {
      event.preventDefault();
      redo();
    }
  }

  function undo(): void {
    if (busy || !canEdit || !canUndo(history)) return;
    const next = undoHistory(history);
    applyMutation(next, () =>
      replaceEntriesAction({ scheduleId: data.schedule.id, locale, entries: next.present }),
    );
  }

  function redo(): void {
    if (busy || !canEdit || !canRedo(history)) return;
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
    <div className="space-y-5" onKeyDown={handleEditorKeyDown}>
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
        <Button
          variant="outline"
          size="sm"
          onClick={undo}
          disabled={!canUndo(history) || busy || !canEdit}
          aria-keyshortcuts="Control+Z Meta+Z"
        >
          <RotateCcw className="me-1.5 size-4" />
          {t('undo')}
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={redo}
          disabled={!canRedo(history) || busy || !canEdit}
          aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
        >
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

      <section
        aria-labelledby="keyboard-move-title"
        className="space-y-3 rounded-xl border bg-background p-4"
      >
        <div className="space-y-1">
          <h2 id="keyboard-move-title" className="text-base font-semibold">
            {t('keyboardMoveTitle')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('keyboardMoveDescription')}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <label htmlFor="keyboard-session" className="text-sm font-medium">
              {t('session')}
            </label>
            <select
              id="keyboard-session"
              className="flex h-10 w-full rounded-lg border border-input transition-colors hover:border-teal-300 dark:hover:border-teal-700 bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              value={keyboardSessionId}
              disabled={!canEdit || busy || sessionOptions.length === 0}
              onChange={(event) => chooseKeyboardSession(event.target.value)}
            >
              <option value="">{t('chooseSession')}</option>
              {sessionOptions.map((session) => (
                <option key={session.id} value={session.id}>
                  {[session.courseCode, session.courseName, kinds(session.kind)]
                    .filter(Boolean)
                    .join(' · ')}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="keyboard-day" className="text-sm font-medium">
              {t('targetDay')}
            </label>
            <select
              id="keyboard-day"
              className="flex h-10 w-full rounded-lg border border-input transition-colors hover:border-teal-300 dark:hover:border-teal-700 bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              value={keyboardDay}
              disabled={!canEdit || busy}
              onChange={(event) => setKeyboardDay(Number(event.target.value))}
            >
              {data.days.map((day) => (
                <option key={day} value={day}>
                  {data.dayLabels[day] ?? String(day)}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="keyboard-period" className="text-sm font-medium">
              {t('targetPeriod')}
            </label>
            <select
              id="keyboard-period"
              className="flex h-10 w-full rounded-lg border border-input transition-colors hover:border-teal-300 dark:hover:border-teal-700 bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              value={keyboardPeriod}
              disabled={!canEdit || busy}
              onChange={(event) => setKeyboardPeriod(Number(event.target.value))}
            >
              {Array.from({ length: data.periodsPerDay }, (_, period) => (
                <option key={period} value={period}>
                  {data.periodLabels[period] ?? String(period + 1)}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="keyboard-room" className="text-sm font-medium">
              {t('room')}
            </label>
            <select
              id="keyboard-room"
              className="flex h-10 w-full rounded-lg border border-input transition-colors hover:border-teal-300 dark:hover:border-teal-700 bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              value={keyboardRoomId}
              disabled={!canEdit || busy}
              onChange={(event) => setKeyboardRoomId(event.target.value)}
            >
              <option value="">{t('noRoom')}</option>
              {data.rooms.map((room) => (
                <option key={room.id} value={room.id}>
                  {[room.code, room.name, t('capacity', { count: room.capacity })]
                    .filter(Boolean)
                    .join(' · ')}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            onClick={keyboardMove}
            disabled={!canEdit || busy || !keyboardSessionId}
          >
            {t('move')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              if (keyboardSessionId) chooseKeyboardSession(keyboardSessionId);
              else {
                setKeyboardFeedback([]);
                setKeyboardAnnouncement('');
              }
            }}
            disabled={busy}
          >
            {t('cancel')}
          </Button>
          <span className="text-xs text-muted-foreground">{t('keyboardShortcuts')}</span>
        </div>
        {keyboardFeedback.length > 0 ? (
          <div
            role="alert"
            className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm"
          >
            <p className="font-medium">{t('invalidDrop')}</p>
            <ul className="mt-1 list-inside list-disc space-y-0.5">
              {keyboardFeedback.map((issue, index) => (
                <li key={`${issue.code}-${index}`}>{issueLabel(issue)}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <p className="sr-only" aria-live="polite">
          {keyboardAnnouncement}
        </p>
        <p className="sr-only" aria-live="assertive">
          {keyboardFeedback.length > 0 ? keyboardFeedback.map(issueLabel).join(' · ') : ''}
        </p>
      </section>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="max-h-[75vh] overflow-auto rounded-2xl border bg-background shadow-soft">
          <table className="w-full min-w-[760px] border-collapse text-sm">
            <thead>
              <tr className="bg-teal-50 dark:bg-teal-900/50">
                <th className="sticky start-0 top-0 z-30 w-28 border-b border-e bg-teal-50 px-3 py-2 text-start text-xs font-medium text-muted-foreground dark:bg-teal-950">
                  {t('period')}
                </th>
                {data.days.map((day) => (
                  <th
                    key={day}
                    className="sticky top-0 z-20 border-b bg-teal-50 px-3 py-2 text-start font-semibold dark:bg-teal-950"
                    dir="auto"
                  >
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
                    className="sticky start-0 z-10 w-28 border-b border-e bg-background px-3 py-2 text-start text-xs font-medium tabular-nums text-muted-foreground"
                    dir="ltr"
                  >
                    {data.periodLabels[period] ?? String(period + 1)}
                  </th>
                  {data.days.map((day) => {
                    const cellEntries = entriesBySlot.get(`${day}:${period}`) ?? [];
                    const state = dragging ? feedback[targetKey(day, period)] : undefined;
                    return (
                      <td
                        key={`${day}:${period}`}
                        data-day={day}
                        data-period={period}
                        data-testid={`schedule-slot-${day}-${period}`}
                        aria-label={t('slotLabel', {
                          day: data.dayLabels[day] ?? String(day),
                          period: data.periodLabels[period] ?? String(period + 1),
                        })}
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
                                data-session-id={entry.sessionId}
                                data-testid={`scheduled-session-${entry.sessionId}`}
                                draggable={canEdit && !entry.locked && !busy}
                                tabIndex={canEdit && !entry.locked && !busy ? 0 : undefined}
                                role="group"
                                aria-label={t('sessionMoveLabel', {
                                  session: session.courseCode || session.courseName,
                                })}
                                aria-keyshortcuts={canEdit && !entry.locked ? 'm' : undefined}
                                onKeyDown={(event) => {
                                  if (
                                    event.target === event.currentTarget &&
                                    event.key.toLowerCase() === 'm' &&
                                    canEdit &&
                                    !entry.locked &&
                                    !busy
                                  ) {
                                    event.preventDefault();
                                    chooseKeyboardSession(entry.sessionId);
                                    document.getElementById('keyboard-session')?.focus();
                                  }
                                }}
                                onDragStart={(event) => {
                                  event.dataTransfer.effectAllowed = 'move';
                                  event.dataTransfer.setData('text/plain', entry.sessionId);
                                  beginDrag(entry);
                                }}
                                onDragEnd={endDrag}
                                className={cn(
                                  'group cursor-grab rounded-lg border px-2 py-1.5 text-start shadow-sm transition-all hover:-translate-y-px hover:shadow-lift active:cursor-grabbing',
                                  kindStyles[session.kind],
                                  entry.locked && 'cursor-default ring-1 ring-gold-500/70',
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
                    data-session-id={session.id}
                    data-testid={`unscheduled-session-${session.id}`}
                    draggable={canEdit && !busy}
                    tabIndex={canEdit && !busy ? 0 : undefined}
                    role="group"
                    aria-label={t('sessionMoveLabel', {
                      session: session.courseCode || session.courseName,
                    })}
                    aria-keyshortcuts={canEdit ? 'm' : undefined}
                    onKeyDown={(event) => {
                      if (
                        event.target === event.currentTarget &&
                        event.key.toLowerCase() === 'm' &&
                        canEdit &&
                        !busy
                      ) {
                        event.preventDefault();
                        chooseKeyboardSession(session.id);
                        document.getElementById('keyboard-session')?.focus();
                      }
                    }}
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
