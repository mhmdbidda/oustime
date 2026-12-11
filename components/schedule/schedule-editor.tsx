'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type * as React from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  ArrowLeft,
  History,
  Keyboard,
  Lock,
  LockOpen,
  Network,
  PanelRight,
  Radio,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  ShieldAlert,
  Sparkles,
  X,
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
  assessDropTarget,
  buildQuickDropContext,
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
import { ListShowMoreToggle, useListWindow } from '@/components/paged-list';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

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

/**
 * Clear drop-target feedback while dragging: safe targets get a strong
 * green inset ring, unsafe targets a red ring with reduced opacity and a
 * not-allowed cursor. The cell currently hovered (drag-over) is ringed
 * even more strongly by the cell renderer.
 */
function dropFeedbackClass(feedback: Feedback | undefined): string {
  if (!feedback) return '';
  return feedback.valid
    ? 'bg-success/15 shadow-[inset_0_0_0_3px_hsl(var(--success))] print:shadow-none'
    : 'cursor-not-allowed bg-destructive/10 opacity-70 shadow-[inset_0_0_0_3px_hsl(var(--destructive))] print:shadow-none';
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
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [sidePanelOpen, setSidePanelOpen] = useState(true);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const [sideTab, setSideTab] = useState<'rooms' | 'unscheduled'>('rooms');
  const [panelQuery, setPanelQuery] = useState('');
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const historyRef = useRef(history);
  const localWriteUntilRef = useRef(0);
  const refreshGenerationRef = useRef(0);
  // Save pipeline: while one mutation is in flight, further optimistic
  // moves are queued as the latest entries snapshot and persisted with a
  // single batched replace afterwards, instead of being dropped.
  const savingRef = useRef(false);
  const pendingEntriesRef = useRef<ScheduleEditorEntry[] | null>(null);
  const refreshTimerRef = useRef<number | null>(null);
  const routerRefreshTimerRef = useRef<number | null>(null);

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
  const selectedEntry = selectedSessionId ? (entryBySession.get(selectedSessionId) ?? null) : null;
  const selectedSession = selectedSessionId ? (sessionById.get(selectedSessionId) ?? null) : null;
  const filteredRooms = useMemo(() => {
    const query = panelQuery.trim().toLowerCase();
    if (!query) return data.rooms;
    return data.rooms.filter((room) =>
      [room.code, room.name, room.buildingName, t(`roomTypes.${room.type}`)]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(query),
    );
  }, [data.rooms, panelQuery, t]);
  const filteredUnscheduled = useMemo(() => {
    const query = panelQuery.trim().toLowerCase();
    if (!query) return unscheduled;
    return unscheduled.filter((session) =>
      [session.courseCode, session.courseName, kinds(session.kind), session.groupsLabel]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(query),
    );
  }, [kinds, panelQuery, unscheduled]);
  const roomsWindow = useListWindow(filteredRooms);
  const unscheduledWindow = useListWindow(filteredUnscheduled);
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

  const refreshFromServerRef = useRef<(() => Promise<void>) | null>(null);

  const applyMutation = useCallback(
    (
      nextHistory: ScheduleHistory<ScheduleEditorEntry[]>,
      run: () => Promise<EditorMutationResult>,
    ): void => {
      const previous = historyRef.current;
      // Always apply optimistically; if a save is already in flight, queue
      // the latest state and persist it once the current save settles.
      setHistory(nextHistory);
      localWriteUntilRef.current = Date.now() + 1500;
      if (savingRef.current) {
        pendingEntriesRef.current = nextHistory.present;
        return;
      }
      savingRef.current = true;
      setBusy(true);
      void (async () => {
        let resync = false;
        try {
          const result = await run();
          if (!result.ok) {
            pendingEntriesRef.current = null;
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
          const pending = pendingEntriesRef.current;
          pendingEntriesRef.current = null;
          if (pending && JSON.stringify(pending) !== JSON.stringify(result.entries)) {
            // Rapid consecutive moves: one batched save of the final state.
            const batched = await replaceEntriesAction({
              scheduleId: data.schedule.id,
              locale,
              entries: pending,
            });
            if (batched.ok) {
              setHistory((current) => resetHistory(current, batched.entries));
              setValidation(batched.validation);
              setKeyboardAnnouncement(t('moveSuccess'));
            } else {
              toast.error(actionError(batched.code));
              setKeyboardAnnouncement(actionError(batched.code));
              resync = true;
            }
            return;
          }
          setHistory((current) => resetHistory(current, result.entries));
          setValidation(result.validation);
          setKeyboardAnnouncement(t('moveSuccess'));
        } catch {
          pendingEntriesRef.current = null;
          setHistory(previous);
          toast.error(t('saveFailed'));
          setKeyboardAnnouncement(t('saveFailed'));
        } finally {
          savingRef.current = false;
          setBusy(false);
          if (resync) void refreshFromServerRef.current?.();
        }
      })();
    },
    [actionError, data.schedule.id, issueLabel, locale, t],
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
      if (!changed) {
        // E.g. the Realtime echo of our own save: nothing to apply, and
        // resetting history here would needlessly disturb undo state.
        if (options.manual) toast.success(t('refreshed'));
        return;
      }
      setHistory((state) => resetHistory(state, result.entries));
      setValidation(result.validation);
      if (Date.now() > localWriteUntilRef.current) {
        toast.info(t('collaboratorUpdated'));
      } else if (options.manual) {
        toast.success(t('refreshed'));
      }
    },
    [actionError, data.schedule.id, t],
  );

  useEffect(() => {
    refreshFromServerRef.current = () => refreshFromServer();
  }, [refreshFromServer]);

  // Coalesce Realtime bursts into a single refresh, and defer refreshes
  // triggered by our own writes until the local-write window passes (the
  // echo would otherwise reload the full editor state after every move).
  const scheduleRefresh = useCallback(
    (isScheduleRow: boolean) => {
      const writeWait = localWriteUntilRef.current - Date.now();
      const delay = writeWait > 0 ? writeWait + 300 : isScheduleRow ? 800 : 400;
      const timerRef = isScheduleRow ? routerRefreshTimerRef : refreshTimerRef;
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        if (isScheduleRow) router.refresh();
        else void refreshFromServer();
      }, delay);
    },
    [refreshFromServer, router],
  );

  const clearScheduledRefreshes = useCallback(() => {
    if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current);
    if (routerRefreshTimerRef.current !== null) {
      window.clearTimeout(routerRefreshTimerRef.current);
    }
    refreshTimerRef.current = null;
    routerRefreshTimerRef.current = null;
  }, []);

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
          scheduleRefresh(false);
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
          scheduleRefresh(true);
        },
      )
      .subscribe((status) => {
        setLive(status === 'SUBSCRIBED');
      });

    return () => {
      setLive(false);
      clearScheduledRefreshes();
      void supabase.removeChannel(channel);
    };
  }, [clearScheduledRefreshes, data.schedule.id, scheduleRefresh]);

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
    if (!canEdit || entry.locked) return;
    setDragging(entry);
    // Fast targeted feedback (advisory only): one graph build, then cheap
    // per-target checks instead of a full engine validation per cell.
    // The actual drop still runs the full validateDrop before saving.
    const quick = buildQuickDropContext(effectiveInput);
    const next: Record<string, Feedback> = {};
    for (const day of data.days) {
      for (let period = 0; period < data.periodsPerDay; period += 1) {
        const result = assessDropTarget(
          effectiveInput,
          entries,
          entry.sessionId,
          { day, period },
          quick,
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
        const result = assessDropTarget(
          effectiveInput,
          entries,
          entry.sessionId,
          { day: current.day, period: current.period, roomId: room.id },
          quick,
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
    setDragOverKey(null);
  }

  function submitMove(sessionId: string, target: DropTarget): boolean {
    if (!canEdit || !sessionId) return false;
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
    if (!dragging) return;
    const sessionId = dragging.sessionId;
    submitMove(sessionId, { day, period });
    endDrag();
  }

  function dropRoom(roomId: string): void {
    if (!dragging) return;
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
    setSelectedSessionId(sessionId || null);
    const current = entryBySession.get(sessionId);
    setKeyboardDay(current?.day ?? data.days[0] ?? 0);
    setKeyboardPeriod(current?.period ?? 0);
    setKeyboardRoomId(current?.roomId ?? data.rooms[0]?.id ?? '');
    setKeyboardFeedback([]);
    setKeyboardAnnouncement('');
  }

  function keyboardMove(): void {
    if (!keyboardSessionId || !canEdit) return;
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
      setMobilePanelOpen(false);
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
    if (!canEdit || !canUndo(history)) return;
    const next = undoHistory(history);
    applyMutation(next, () =>
      replaceEntriesAction({ scheduleId: data.schedule.id, locale, entries: next.present }),
    );
  }

  function redo(): void {
    if (!canEdit || !canRedo(history)) return;
    const next = redoHistory(history);
    applyMutation(next, () =>
      replaceEntriesAction({ scheduleId: data.schedule.id, locale, entries: next.present }),
    );
  }

  function toggleLock(entry: ScheduleEditorEntry): void {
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

  function toggleSidePanel(): void {
    // Desktop: collapse/expand the inline panel. Mobile/tablet: the same
    // panel becomes a bottom sheet over the grid.
    if (window.matchMedia('(min-width: 1024px)').matches) {
      setSidePanelOpen((value) => !value);
    } else {
      setMobilePanelOpen((value) => !value);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={handleEditorKeyDown}>
      {/* Slim sticky toolbar: navigation, undo/redo, save state, validation,
          re-optimise, keyboard-move toggle, versions/graph, and the side
          panel toggle (inline panel on desktop, bottom sheet on mobile). */}
      <div className="sticky top-16 z-30 shrink-0 border-b bg-background/95 px-3 py-2 backdrop-blur sm:px-4">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <Button variant="ghost" size="sm" className="-ms-1 shrink-0" asChild>
            <Link href={`/schedules/${data.schedule.id}`} aria-label={t('backToSchedule')}>
              <ArrowLeft className="size-4 rtl:rotate-180" />
              <span className="hidden md:inline">{t('backToSchedule')}</span>
            </Link>
          </Button>
          <div className="min-w-0">
            <h1 className="max-w-44 truncate text-sm font-semibold sm:max-w-64 sm:text-base" dir="auto">
              {data.schedule.name}
            </h1>
            <p className="hidden truncate text-[11px] text-muted-foreground md:block">
              {t('subtitle', {
                version: data.schedule.version,
                entries: entries.length,
                locked: lockedCount,
              })}
            </p>
          </div>
          <Badge variant={live ? 'success' : 'outline'} className="hidden gap-1.5 sm:inline-flex">
            <Radio className={cn('size-3', live && 'animate-pulse')} />
            {live ? t('live') : t('offline')}
          </Badge>
          <span className="mx-1 hidden h-5 w-px bg-border lg:block" aria-hidden />
          <Button
            variant="outline"
            size="sm"
            onClick={undo}
            disabled={!canUndo(history) || !canEdit}
            aria-keyshortcuts="Control+Z Meta+Z"
            aria-label={t('undo')}
            title={t('undo')}
          >
            <RotateCcw className="size-4" />
            <span className="hidden sm:inline">{t('undo')}</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={redo}
            disabled={!canRedo(history) || !canEdit}
            aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
            aria-label={t('redo')}
            title={t('redo')}
          >
            <RotateCw className="size-4" />
            <span className="hidden sm:inline">{t('redo')}</span>
          </Button>
          <span className="hidden text-xs text-muted-foreground xl:inline">
            {t('historyDepth', { undo: depth.undo, redo: depth.redo })}
          </span>
          {/* Saves are automatic on every move; this button re-syncs from
              the server and the label shows the current save state. */}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void refreshFromServer({ manual: true })}
            disabled={syncing}
            aria-label={t('refresh')}
            title={t('refresh')}
          >
            <RefreshCw className={cn('size-4', syncing && 'animate-spin')} />
            <span className="hidden lg:inline">
              {busy || syncing ? t('saving') : t('autosave')}
            </span>
          </Button>
          <Badge
            variant={validation.hardCount > 0 ? 'destructive' : 'success'}
            title={t('softScore', { score: validation.score.toFixed(2) })}
          >
            {validation.hardCount > 0
              ? t('hardViolations', { count: validation.hardCount })
              : t('noConflicts')}
          </Badge>
          <Badge variant="secondary" className="hidden md:inline-flex">
            {t('softScore', { score: validation.score.toFixed(2) })}
          </Badge>
          <Button size="sm" onClick={() => setReoptimizeOpen(true)} disabled={busy || !canEdit}>
            <Sparkles className="size-4" />
            <span className="hidden sm:inline">{t('reoptimize')}</span>
          </Button>
          <Button
            type="button"
            variant={keyboardOpen ? 'default' : 'outline'}
            size="sm"
            onClick={() => setKeyboardOpen((value) => !value)}
            aria-expanded={keyboardOpen}
            aria-controls="keyboard-move-region"
            aria-label={t('keyboardMoveTitle')}
            title={t('keyboardMoveTitle')}
          >
            <Keyboard className="size-4" />
            <span className="hidden md:inline">{t('keyboardMoveTitle')}</span>
          </Button>
          <Button variant="ghost" size="icon" className="shrink-0" asChild>
            <Link href={`/schedules/${data.schedule.id}/versions`} aria-label={t('versions')} title={t('versions')}>
              <History className="size-4" />
            </Link>
          </Button>
          <Button variant="ghost" size="icon" className="shrink-0" asChild>
            <Link href={`/schedules/${data.schedule.id}/graph`} aria-label={tGraph('title')} title={tGraph('title')}>
              <Network className="size-4" />
            </Link>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={toggleSidePanel}
            aria-expanded={sidePanelOpen}
            aria-label={t('panelToggle')}
            title={t('panelToggle')}
            className="ms-auto shrink-0"
          >
            <PanelRight className="size-4" />
            <span className="hidden md:inline">{t('panelToggle')}</span>
          </Button>
        </div>
      </div>

      {validation.hardCount > 0 ? (
        <div className="flex shrink-0 items-start gap-3 border-b border-destructive/40 bg-destructive/5 px-3 py-2 text-sm sm:px-4">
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

      {keyboardOpen ? (
      <section
        id="keyboard-move-region"
        aria-labelledby="keyboard-move-title"
        className="shrink-0 space-y-2.5 border-b bg-background px-3 py-3 sm:px-4"
      >
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <h2 id="keyboard-move-title" className="text-sm font-semibold">
            {t('keyboardMoveTitle')}
          </h2>
          <p className="text-xs text-muted-foreground">{t('keyboardMoveDescription')}</p>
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
              disabled={!canEdit || sessionOptions.length === 0}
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
              disabled={!canEdit}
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
              disabled={!canEdit}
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
              disabled={!canEdit}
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
            disabled={!canEdit || !keyboardSessionId}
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
      ) : null}

      {/* Compact details strip for the currently selected session. */}
      {selectedSession ? (
        <div
          className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b bg-teal-50/80 px-3 py-2 text-sm dark:bg-teal-900/30 sm:px-4"
          role="status"
        >
          <span className="font-medium">{t('selectedSession')}</span>
          <span className="min-w-0 max-w-full truncate font-semibold" dir="auto">
            {[selectedSession.courseCode, selectedSession.courseName].filter(Boolean).join(' · ')}
          </span>
          <span className="text-muted-foreground">{kinds(selectedSession.kind)}</span>
          {selectedEntry ? (
            <>
              <span className="text-muted-foreground">
                {t('slotLabel', {
                  day: data.dayLabels[selectedEntry.day] ?? String(selectedEntry.day),
                  period:
                    data.periodLabels[selectedEntry.period] ?? String(selectedEntry.period + 1),
                })}
              </span>
              <span className="text-muted-foreground" dir="auto">
                {selectedEntry.roomId
                  ? (() => {
                      const room = roomById.get(selectedEntry.roomId);
                      return room ? `${room.code} · ${room.name}` : t('noRoom');
                    })()
                  : t('noRoom')}
              </span>
              <button
                type="button"
                className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-background/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => toggleLock(selectedEntry)}
                aria-label={selectedEntry.locked ? t('unlock') : t('lock')}
                title={selectedEntry.locked ? t('unlock') : t('lock')}
              >
                {selectedEntry.locked ? <Lock className="size-4" /> : <LockOpen className="size-4" />}
              </button>
            </>
          ) : (
            <span className="text-muted-foreground">{t('unscheduledShort')}</span>
          )}
          <span
            className="ms-auto flex shrink-0 items-center gap-1"
            onClick={(event) => event.stopPropagation()}
          >
            <ExplainSessionButton
              sessionId={selectedSession.id}
              sessionLabel={
                [selectedSession.courseCode, selectedSession.courseName].filter(Boolean).join(' · ') ||
                selectedSession.id
              }
              load={loadExplanation(
                selectedSession.id,
                [selectedSession.courseCode, selectedSession.courseName].filter(Boolean).join(' · ') ||
                  selectedSession.id,
              )}
              onExplainWithAi={() =>
                explainNarrativeAction({
                  scheduleId: data.schedule.id,
                  sessionId: selectedSession.id,
                  locale,
                })
              }
            />
            <button
              type="button"
              className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-background/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => setSelectedSessionId(null)}
              aria-label={t('clearSelection')}
              title={t('clearSelection')}
            >
              <X className="size-4" />
            </button>
          </span>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1">
        <div className="min-h-0 min-w-0 flex-1 overflow-auto bg-background">
          <table className="h-full w-full min-w-[760px] border-collapse text-sm">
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
                          state && dropFeedbackClass(state),
                          dragOverKey === targetKey(day, period) &&
                            (state?.valid === false
                              ? 'bg-destructive/20 shadow-[inset_0_0_0_4px_hsl(var(--destructive))]'
                              : 'bg-success/25 shadow-[inset_0_0_0_4px_hsl(var(--success))]'),
                        )}
                        title={state?.reason}
                        onDragEnter={(event) => {
                          if (!dragging) return;
                          event.preventDefault();
                          setDragOverKey(targetKey(day, period));
                        }}
                        onDragLeave={() => {
                          setDragOverKey((current) =>
                            current === targetKey(day, period) ? null : current,
                          );
                        }}
                        onDragOver={(event) => {
                          if (!dragging) return;
                          event.preventDefault();
                          event.dataTransfer.dropEffect = state?.valid === false ? 'none' : 'move';
                        }}
                        onDrop={(event) => {
                          event.preventDefault();
                          setDragOverKey(null);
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
                                draggable={canEdit && !entry.locked}
                                tabIndex={canEdit && !entry.locked ? 0 : undefined}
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
                                    !entry.locked
                                  ) {
                                    event.preventDefault();
                                    chooseKeyboardSession(entry.sessionId);
                                    setKeyboardOpen(true);
                                    requestAnimationFrame(() =>
                                      document.getElementById('keyboard-session')?.focus(),
                                    );
                                  }
                                }}
                                onDragStart={(event) => {
                                  event.dataTransfer.effectAllowed = 'move';
                                  event.dataTransfer.setData('text/plain', entry.sessionId);
                                  beginDrag(entry);
                                }}
                                onDragEnd={endDrag}
                                onClick={() => setSelectedSessionId(entry.sessionId)}
                                className={cn(
                                  'group cursor-grab rounded-lg border px-2 py-1.5 text-start shadow-sm transition-all hover:-translate-y-px hover:shadow-lift active:cursor-grabbing',
                                  kindStyles[session.kind],
                                  entry.locked && 'cursor-default ring-1 ring-gold-500/70',
                                  selectedSessionId === entry.sessionId &&
                                    'ring-2 ring-gold-500 dark:ring-gold-400',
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
                                  <span
                                    className="flex shrink-0 items-start gap-0.5"
                                    onClick={(event) => event.stopPropagation()}
                                  >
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
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        toggleLock(entry);
                                      }}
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

        {/* Mobile/tablet: bottom-sheet backdrop for the side panel. */}
        {mobilePanelOpen ? (
          <button
            type="button"
            aria-label={t('closePanel')}
            onClick={() => setMobilePanelOpen(false)}
            className="fixed inset-0 z-40 bg-teal-950/55 backdrop-blur-[2px] lg:hidden"
          />
        ) : null}

        <aside
          aria-label={t('panelToggle')}
          className={cn(
            'min-h-0 flex-col bg-background',
            sidePanelOpen ? 'lg:flex' : 'lg:hidden',
            mobilePanelOpen ? 'max-lg:flex' : 'max-lg:hidden',
            'max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-50 max-lg:h-[78dvh] max-lg:rounded-t-2xl max-lg:border-t max-lg:shadow-lift lg:ms-auto lg:w-80 lg:shrink-0 lg:border-s',
          )}
        >
          <div className="flex items-center justify-between gap-2 border-b px-3 py-2 lg:hidden">
            <span className="text-sm font-semibold">{t('panelToggle')}</span>
            <button
              type="button"
              className="rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => setMobilePanelOpen(false)}
              aria-label={t('closePanel')}
            >
              <X className="size-4" />
            </button>
          </div>
          <Tabs
            value={sideTab}
            onValueChange={(value) => setSideTab(value === 'unscheduled' ? 'unscheduled' : 'rooms')}
            className="flex min-h-0 flex-1 flex-col"
          >
            <div className="space-y-2.5 border-b p-3">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="rooms">{t('roomsTitle')}</TabsTrigger>
                <TabsTrigger value="unscheduled">
                  {t('unscheduledTab', { count: unscheduled.length })}
                </TabsTrigger>
              </TabsList>
              <div className="relative">
                <Search
                  aria-hidden
                  className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  value={panelQuery}
                  onChange={(event) => setPanelQuery(event.target.value)}
                  aria-label={t('searchPanel')}
                  placeholder={t('searchPlaceholder')}
                  className="ps-9"
                />
              </div>
            </div>
            <TabsContent value="rooms" className="mt-0 min-h-0 flex-1 overflow-y-auto p-3">
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">{t('roomsDescription')}</p>
              {filteredRooms.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {panelQuery.trim() ? t('noSearchResults') : t('noRooms')}
                </p>
              ) : (
                roomsWindow.visible.map((room) => {
                  const state = dragging ? feedback[roomKey(room.id)] : undefined;
                  return (
                    <div
                      key={room.id}
                      className={cn(
                        'rounded-lg border p-2 text-xs transition-colors',
                        state && dropFeedbackClass(state),
                        dragOverKey === roomKey(room.id) &&
                          (state?.valid === false
                            ? 'bg-destructive/20 shadow-[inset_0_0_0_4px_hsl(var(--destructive))]'
                            : 'bg-success/25 shadow-[inset_0_0_0_4px_hsl(var(--success))]'),
                        !room.active && 'opacity-60',
                      )}
                      title={state?.reason}
                      onDragEnter={(event) => {
                        if (!dragging) return;
                        event.preventDefault();
                        setDragOverKey(roomKey(room.id));
                      }}
                      onDragLeave={() => {
                        setDragOverKey((current) =>
                          current === roomKey(room.id) ? null : current,
                        );
                      }}
                      onDragOver={(event) => {
                        if (!dragging) return;
                        event.preventDefault();
                        event.dataTransfer.dropEffect = state?.valid === false ? 'none' : 'move';
                      }}
                      onDrop={(event) => {
                        event.preventDefault();
                        setDragOverKey(null);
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
              {roomsWindow.hasMore ? (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-xs text-muted-foreground" aria-live="polite">
                    {t('listShowing', { shown: roomsWindow.visible.length, total: roomsWindow.total })}
                  </span>
                  <ListShowMoreToggle
                    expanded={roomsWindow.expanded}
                    onToggle={() => roomsWindow.setExpanded((value) => !value)}
                    showMoreLabel={t('showMore')}
                    showLessLabel={t('showLess')}
                  />
                </div>
              ) : null}
              </div>
            </TabsContent>
            <TabsContent value="unscheduled" className="mt-0 min-h-0 flex-1 overflow-y-auto p-3">
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">{t('unscheduledDescription')}</p>
              {filteredUnscheduled.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {panelQuery.trim() ? t('noSearchResults') : t('allScheduled')}
                </p>
              ) : (
                unscheduledWindow.visible.map((session) => (
                  <div
                    key={session.id}
                    data-session-id={session.id}
                    data-testid={`unscheduled-session-${session.id}`}
                    draggable={canEdit}
                    tabIndex={canEdit ? 0 : undefined}
                    role="group"
                    aria-label={t('sessionMoveLabel', {
                      session: session.courseCode || session.courseName,
                    })}
                    aria-keyshortcuts={canEdit ? 'm' : undefined}
                    onKeyDown={(event) => {
                      if (
                        event.target === event.currentTarget &&
                        event.key.toLowerCase() === 'm' &&
                        canEdit
                      ) {
                        event.preventDefault();
                        chooseKeyboardSession(session.id);
                        setKeyboardOpen(true);
                        requestAnimationFrame(() =>
                          document.getElementById('keyboard-session')?.focus(),
                        );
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
                    onClick={() => setSelectedSessionId(session.id)}
                    className={cn(
                      'cursor-grab rounded-lg border px-2 py-1.5 text-xs shadow-sm active:cursor-grabbing',
                      kindStyles[session.kind],
                      selectedSessionId === session.id &&
                        'ring-2 ring-gold-500 dark:ring-gold-400',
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
              {unscheduledWindow.hasMore ? (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-xs text-muted-foreground" aria-live="polite">
                    {t('listShowing', {
                      shown: unscheduledWindow.visible.length,
                      total: unscheduledWindow.total,
                    })}
                  </span>
                  <ListShowMoreToggle
                    expanded={unscheduledWindow.expanded}
                    onToggle={() => unscheduledWindow.setExpanded((value) => !value)}
                    showMoreLabel={t('showMore')}
                    showLessLabel={t('showLess')}
                  />
                </div>
              ) : null}
              </div>
              <p className="pt-2 text-xs text-muted-foreground">{t('dragHint')}</p>
            </TabsContent>
          </Tabs>
        </aside>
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
