'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  AlertTriangle,
  CalendarDays,
  CalendarRange,
  Check,
  CheckCircle2,
  ChevronDown,
  Database,
  GraduationCap,
  Loader2,
  Network,
  Play,
  Route,
  Save,
  Search,
  Server,
  Sparkles,
  Square,
  XCircle,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { Link } from '@/i18n/navigation';
import {
  loadGenerationInputAction,
  previewGenerationAction,
  saveGenerationResultAction,
  type GenerationPreviewResult,
} from '@/lib/actions/generation';
import {
  toPersistableResult,
  type MapperWarning,
  type PersistableGenerationResult,
  type SessionLabel,
} from '@/lib/generation/mapper';
import { resolveSolveRoute, SERVER_SOLVE_SESSION_THRESHOLD } from '@/lib/generation/run-solve';
import { groupMapperWarnings } from '@/lib/generation/warnings';
import {
  isWorkerResponseMessage,
  type WorkerSolveRequest,
} from '@/lib/generation/worker-protocol';
import type { ScheduleResult, SchedulerInput, UnscheduledReasonCode } from '@/lib/scheduler/types';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { ListShowMoreToggle, useListWindow } from '@/components/paged-list';
import { cn } from '@/lib/utils';
import type { Locale } from '@/i18n/routing';

type Phase =
  | 'idle'
  | 'loading-input'
  | 'running-worker'
  | 'running-server'
  | 'saving'
  | 'done'
  | 'error'
  | 'cancelled';

interface ResultSummary {
  scheduled: number;
  unscheduled: PersistableGenerationResult['unscheduled'];
  score: number;
  stats: ScheduleResult['stats'];
  hardViolations: number | null;
}

function sessionLabelText(label: SessionLabel | undefined, locale: string): string {
  if (!label) return '';
  const name =
    locale === 'ar' && label.courseNameAr ? label.courseNameAr : label.courseName;
  return [label.courseCode, name].filter(Boolean).join(' · ') || label.sessionId;
}

export function GeneratorPanel({ canEdit }: { canEdit: boolean }) {
  const t = useTranslations('Generate');
  const tSchedules = useTranslations('Schedules');
  const locale = useLocale() as Locale;

  const [mode, setMode] = useState<'timetable' | 'exam'>('timetable');
  const [algorithm, setAlgorithm] = useState<'greedy' | 'dsatur' | 'backtracking' | 'auto'>('auto');
  const [seedText, setSeedText] = useState('1');
  const [timeoutText, setTimeoutText] = useState('30');
  const [optimize, setOptimize] = useState(true);
  const [name, setName] = useState('');

  const [preview, setPreview] = useState<GenerationPreviewResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(canEdit);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [sessionLabels, setSessionLabels] = useState<SessionLabel[]>([]);

  const [phase, setPhase] = useState<Phase>('idle');
  const [stage, setStage] = useState<'preparing' | 'solving' | 'saving'>('preparing');
  const [workerPercent, setWorkerPercent] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [summary, setSummary] = useState<ResultSummary | null>(null);
  const [savedScheduleId, setSavedScheduleId] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [forceServer, setForceServer] = useState(false);
  const [workerAvailable, setWorkerAvailable] = useState(false);
  // null = follow the default (collapsed when there are > 2 grouped lines).
  const [warningsOpen, setWarningsOpen] = useState<boolean | null>(null);
  const [unscheduledQuery, setUnscheduledQuery] = useState('');

  const workerRef = useRef<Worker | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const rejectRef = useRef<((error: Error) => void) | null>(null);
  const startedAtRef = useRef<number>(0);
  const persistableRef = useRef<PersistableGenerationResult | null>(null);

  useEffect(() => {
    setWorkerAvailable(typeof Worker !== 'undefined');
  }, []);

  useEffect(() => {
    if (!canEdit) return;
    let cancelled = false;
    setPreviewLoading(true);
    setPreviewFailed(false);
    previewGenerationAction({ mode })
      .then((result) => {
        if (cancelled) return;
        setPreview(result);
        if (result.ok) setSessionLabels(result.sessionLabels);
      })
      .catch(() => {
        if (!cancelled) setPreviewFailed(true);
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [canEdit, mode]);

  const running =
    phase === 'loading-input' || phase === 'running-worker' || phase === 'running-server' || phase === 'saving';

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      if (startedAtRef.current > 0) {
        setElapsedSec(Math.floor((Date.now() - startedAtRef.current) / 1000));
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [running]);

  useEffect(() => {
    setWarningsOpen(null);
  }, [mode]);

  const groupedWarnings = useMemo(
    () => groupMapperWarnings(preview?.ok ? preview.warnings : []),
    [preview],
  );
  const warningsExpanded = warningsOpen ?? groupedWarnings.length <= 2;
  const sessionCount = preview?.ok ? preview.sessionCount : 0;
  const route = resolveSolveRoute(sessionCount, workerAvailable);
  const effectiveRoute = forceServer ? 'server' : route;

  const labelsBySession = useMemo(
    () => new Map(sessionLabels.map((label) => [label.sessionId, label])),
    [sessionLabels],
  );

  const filteredUnscheduled = useMemo(() => {
    const all = summary?.unscheduled ?? [];
    const normalized = unscheduledQuery.trim().toLowerCase();
    if (!normalized) return all;
    return all.filter((entry) =>
      (sessionLabelText(labelsBySession.get(entry.sessionId), locale) || entry.sessionId)
        .toLowerCase()
        .includes(normalized),
    );
  }, [labelsBySession, locale, summary, unscheduledQuery]);
  const unscheduledWindow = useListWindow(filteredUnscheduled);

  const displayPercent = useMemo(() => {
    if (phase === 'saving') return 97;
    if (summary) return 100;
    if (phase === 'running-worker') {
      return Math.min(92, Math.max(workerPercent, 15 + elapsedSec * 4));
    }
    if (phase === 'running-server') return Math.min(92, elapsedSec * 5);
    if (phase === 'loading-input') return 8;
    return 0;
  }, [elapsedSec, phase, summary, workerPercent]);

  const errorLabel = useCallback(
    (code: string): string => {
      const key = `errors.${code}` as Parameters<typeof t>[0];
      return t.has(key) ? t(key) : t('errors.generic');
    },
    [t],
  );

  const reasonLabel = useCallback(
    (code: UnscheduledReasonCode | string): string => {
      const key = `reasons.${code}` as Parameters<typeof tSchedules>[0];
      return tSchedules.has(key) ? tSchedules(key) : code;
    },
    [tSchedules],
  );

  const kindLabel = useCallback(
    (kind: string): string => {
      const key = `kinds.${kind}` as Parameters<typeof tSchedules>[0];
      return tSchedules.has(key) ? tSchedules(key) : kind;
    },
    [tSchedules],
  );

  const warningLabel = useCallback(
    (warning: MapperWarning): string => {
      const key = `warnings.${warning.code}` as Parameters<typeof t>[0];
      return t.has(key) ? t(key) : t('warnings.unsupportedConstraint');
    },
    [t],
  );

  function runInWorker(input: SchedulerInput, requestOptions: WorkerSolveRequest['options']): Promise<ScheduleResult> {
    return new Promise<ScheduleResult>((resolve, reject) => {
      rejectRef.current = reject;
      let worker: Worker;
      try {
        worker = new Worker(new URL('../../lib/generation/scheduler.worker.ts', import.meta.url), {
          type: 'module',
        });
      } catch {
        reject(new Error('workerFailed'));
        return;
      }
      workerRef.current = worker;
      const jobId =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `job-${Date.now()}`;
      worker.onmessage = (event: MessageEvent<unknown>) => {
        const message = event.data;
        if (!isWorkerResponseMessage(message) || message.jobId !== jobId) return;
        if (message.type === 'progress') {
          setStage(message.stage);
          setWorkerPercent(message.percent);
          return;
        }
        worker.terminate();
        if (workerRef.current === worker) workerRef.current = null;
        rejectRef.current = null;
        if (message.type === 'result') resolve(message.result);
        else reject(new Error(message.message || 'workerFailed'));
      };
      worker.onerror = () => {
        worker.terminate();
        if (workerRef.current === worker) workerRef.current = null;
        rejectRef.current = null;
        reject(new Error('workerFailed'));
      };
      worker.postMessage({ type: 'solve', jobId, input, options: requestOptions } satisfies WorkerSolveRequest);
    });
  }

  async function savePersistable(persistable: PersistableGenerationResult): Promise<boolean> {
    persistableRef.current = persistable;
    setPhase('saving');
    setStage('saving');
    const result = await saveGenerationResultAction({
      ...persistable,
      name: name.trim() || undefined,
      locale,
    });
    if (!result.ok) {
      setSaveFailed(true);
      setPhase('error');
      setErrorCode(result.code);
      return false;
    }
    setSaveFailed(false);
    setSavedScheduleId(result.scheduleId);
    setPhase('done');
    toast.success(t('savedNotice'));
    return true;
  }

  interface ServerResponseBody {
    ok: boolean;
    code?: string;
    scheduleId?: string;
    score?: number;
    stats?: ScheduleResult['stats'];
    scheduledCount?: number;
    unscheduled?: PersistableGenerationResult['unscheduled'];
    sessionLabels?: SessionLabel[];
  }

  async function runOnServer(): Promise<void> {
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase('running-server');
    setStage('solving');
    const response = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        mode,
        algorithm,
        seed: Number(seedText),
        timeoutMs: Number(timeoutText) * 1000,
        optimize,
        name: name.trim() || undefined,
        locale,
      }),
      signal: controller.signal,
    });
    const body = (await response.json().catch(() => null)) as ServerResponseBody | null;
    if (abortRef.current === controller) abortRef.current = null;
    if (!response.ok || !body?.ok) {
      throw new Error(body?.code === 'notConfigured' ? 'notConfigured' : body?.code ?? 'serverFailed');
    }
    if (!body.scheduleId || !body.stats || body.score === undefined) {
      throw new Error('serverFailed');
    }
    if (body.sessionLabels) setSessionLabels(body.sessionLabels);
    setSavedScheduleId(body.scheduleId);
    setSaveFailed(false);
    persistableRef.current = null;
    setSummary({
      scheduled: body.scheduledCount ?? body.stats.sessionsScheduled,
      unscheduled: body.unscheduled ?? [],
      score: body.score,
      stats: body.stats,
      hardViolations: null,
    });
    setPhase('done');
    toast.success(t('savedNotice'));
  }

  async function handleRun(override?: { forceServer?: boolean }): Promise<void> {
    if (running || !preview?.ok) return;
    const seed = Number(seedText);
    const timeoutSec = Number(timeoutText);
    if (
      !Number.isInteger(seed) ||
      seed < 0 ||
      seed > 2_147_483_647 ||
      !Number.isFinite(timeoutSec) ||
      timeoutSec < 5 ||
      timeoutSec > 300
    ) {
      toast.error(t('errors.invalidInput'));
      return;
    }
    const useServer =
      override?.forceServer === true || forceServer || effectiveRoute === 'server';
    setErrorCode(null);
    setSummary(null);
    setSavedScheduleId(null);
    setSaveFailed(false);
    persistableRef.current = null;
    setWorkerPercent(0);
    setElapsedSec(0);
    startedAtRef.current = Date.now();

    try {
      if (useServer) {
        await runOnServer();
        return;
      }
      setPhase('loading-input');
      setStage('preparing');
      const loaded = await loadGenerationInputAction({ mode });
      if (!loaded.ok) throw new Error(loaded.code);
      setSessionLabels(loaded.sessionLabels);
      setPhase('running-worker');
      setStage('solving');
      const result = await runInWorker(loaded.input, {
        algorithm,
        seed,
        timeoutMs: Math.round(timeoutSec * 1000),
        optimize,
      });
      const persistable = toPersistableResult(result);
      setSummary({
        scheduled: result.placements.length,
        unscheduled: persistable.unscheduled,
        score: result.score,
        stats: result.stats,
        hardViolations: result.violations.filter((violation) => violation.nature === 'hard').length,
      });
      const saved = await savePersistable(persistable);
      if (!saved) return;
    } catch (error) {
      const code = error instanceof Error ? error.message : 'generic';
      if (code === 'cancelled') {
        setPhase('cancelled');
        setSummary(null);
        return;
      }
      setPhase('error');
      setErrorCode(code === 'workerFailed' ? 'workerFailed' : code);
      if (code !== 'cancelled') toast.error(errorLabel(code === 'generic' ? 'generic' : code));
    } finally {
      abortRef.current = null;
    }
  }

  function handleCancel(): void {
    workerRef.current?.terminate();
    workerRef.current = null;
    abortRef.current?.abort();
    const reject = rejectRef.current;
    rejectRef.current = null;
    setPhase('cancelled');
    setSummary(null);
    reject?.(new Error('cancelled'));
  }

  async function handleRetrySave(): Promise<void> {
    const persistable = persistableRef.current;
    if (!persistable || running) return;
    setErrorCode(null);
    startedAtRef.current = Date.now();
    const saved = await savePersistable(persistable);
    if (!saved) toast.error(errorLabel(errorCode ?? 'generic'));
  }

  const modeOptions = [
    {
      value: 'timetable' as const,
      label: t('modeTimetable'),
      hint: t('modeTimetableHint'),
      Icon: CalendarDays,
    },
    {
      value: 'exam' as const,
      label: t('modeExam'),
      hint: t('modeExamHint'),
      Icon: GraduationCap,
    },
  ];

  const algorithmOptions = [
    {
      value: 'auto' as const,
      label: t('algorithmAuto'),
      hint: t('algoAutoHint'),
      Icon: Sparkles,
    },
    {
      value: 'greedy' as const,
      label: t('algorithmGreedy'),
      hint: t('algoGreedyHint'),
      Icon: Zap,
    },
    {
      value: 'dsatur' as const,
      label: t('algorithmDsatur'),
      hint: t('algoDsaturHint'),
      Icon: Network,
    },
    {
      value: 'backtracking' as const,
      label: t('algorithmBacktracking'),
      hint: t('algoBacktrackingHint'),
      Icon: Route,
    },
  ];

  const flowSteps = [t('stepMode'), t('stepAlgorithm'), t('stepOptions'), t('stepRun')];
  const flowCurrent = summary || running ? 3 : 0;

  if (!canEdit) {
    return (
      <Alert>
        <AlertTriangle className="size-4" />
        <AlertDescription>{t('readOnly')}</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      <ol className="flex items-start gap-1 sm:gap-2" aria-label={t('run')}>
        {flowSteps.map((label, index) => {
          const isDone = index < flowCurrent;
          const isCurrent = index === flowCurrent;
          return (
            <li key={label} className="flex min-w-0 flex-1 items-start gap-2 last:flex-none">
              <span className="flex flex-col items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className={
                    isDone
                      ? 'flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-soft'
                      : isCurrent
                        ? 'flex size-8 shrink-0 items-center justify-center rounded-full bg-gold-500 text-xs font-bold tabular-nums text-teal-950 shadow-gold ring-2 ring-gold-300 dark:ring-gold-600'
                        : 'flex size-8 shrink-0 items-center justify-center rounded-full border bg-muted text-xs font-semibold tabular-nums text-muted-foreground'
                  }
                >
                  {isDone ? <Check className="size-4" /> : index + 1}
                </span>
                <span
                  className={
                    isCurrent
                      ? 'text-center text-[11px] font-semibold sm:text-xs'
                      : 'text-center text-[11px] font-medium text-muted-foreground sm:text-xs'
                  }
                  aria-current={isCurrent ? 'step' : undefined}
                >
                  {label}
                </span>
              </span>
              {index < flowSteps.length - 1 ? (
                <span
                  aria-hidden="true"
                  className={
                    isDone
                      ? 'mt-4 h-0.5 flex-1 rounded-full bg-gold-500/80'
                      : 'mt-4 h-0.5 flex-1 rounded-full bg-border'
                  }
                />
              ) : null}
            </li>
          );
        })}
      </ol>

      <Card>
        <CardHeader>
          <CardTitle>{t('previewTitle')}</CardTitle>
          <CardDescription>{t('previewDescription')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {previewLoading ? (
            <div className="space-y-2" aria-busy="true">
              <span className="sr-only">{t('loadingPreview')}</span>
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-4 w-72 max-w-full" />
            </div>
          ) : previewFailed || (preview && !preview.ok) ? (
            <Alert variant="destructive">
              <AlertTriangle className="size-4" />
              <AlertDescription>
                {preview && !preview.ok ? errorLabel(preview.code) : t('loadError')}
              </AlertDescription>
            </Alert>
          ) : preview?.ok && preview.sessionCount === 0 ? (
            <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed p-4">
              <p className="flex items-center gap-2 font-medium">
                <Database className="size-4 text-muted-foreground" />
                {t('emptySessionsTitle')}
              </p>
              <p className="text-sm text-muted-foreground">{t('emptySessionsDescription')}</p>
              <Button variant="outline" size="sm" asChild>
                <Link href="/data/sessions">{t('goToData')}</Link>
              </Button>
            </div>
          ) : preview?.ok ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1" role="status">
              <Badge variant="secondary" className="tabular-nums">
                {t('sessionsCount', { count: preview.sessionCount })}
              </Badge>
              <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                {effectiveRoute === 'server' ? (
                  <Server className="size-4 shrink-0" aria-hidden />
                ) : (
                  <Play className="size-4 shrink-0" aria-hidden />
                )}
                {effectiveRoute === 'server' ? t('routeServerShort') : t('routeWorkerShort')}
                {preview.sessionCount > SERVER_SOLVE_SESSION_THRESHOLD ? (
                  <span className="tabular-nums">({SERVER_SOLVE_SESSION_THRESHOLD}+)</span>
                ) : null}
              </span>
            </div>
          ) : null}

          {groupedWarnings.length > 0 ? (
            <div className="rounded-lg border bg-amber-50/60 dark:bg-amber-500/5">
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-sm font-medium transition-colors hover:bg-amber-100/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-amber-500/10"
                aria-expanded={warningsExpanded}
                aria-controls="generator-preview-warnings"
                onClick={() => setWarningsOpen(!warningsExpanded)}
              >
                <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden />
                <span>{t('warningsTitle')}</span>
                <Badge variant="warning" className="tabular-nums">
                  {t('warningsCount', { count: groupedWarnings.length })}
                </Badge>
                {warningsExpanded ? (
                  <span className="sr-only">{t('hideWarnings')}</span>
                ) : (
                  <span className="sr-only">{t('showWarnings')}</span>
                )}
                <ChevronDown
                  aria-hidden
                  className={cn(
                    'ms-auto size-4 shrink-0 text-muted-foreground transition-transform',
                    warningsExpanded && 'rotate-180',
                  )}
                />
              </button>
              {warningsExpanded ? (
                <ul
                  id="generator-preview-warnings"
                  className="space-y-1 px-3 pb-2.5 ps-9 text-sm text-muted-foreground"
                >
                  {groupedWarnings.map((group) => (
                    <li key={group.warning.code}>
                      {warningLabel(group.warning)}
                      {group.count > 1 ? (
                        <span className="ms-1.5 font-medium tabular-nums text-foreground">
                          ×{group.count}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="flex size-6 items-center justify-center rounded-full bg-gold-500 text-[11px] font-bold tabular-nums text-teal-950"
            >
              3
            </span>
            {t('stepOptions')}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 pb-6 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="gen-name">{t('nameLabel')}</Label>
            <Input
              id="gen-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t('namePlaceholder')}
              disabled={running}
              maxLength={160}
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label className="flex items-center gap-1.5">
              <span aria-hidden="true" className="flex size-5 items-center justify-center rounded-full bg-primary text-[10px] font-bold tabular-nums text-primary-foreground">1</span>
              {t('modeLabel')}
            </Label>
            <div role="radiogroup" aria-label={t('modeLabel')} className="grid gap-2 sm:grid-cols-2">
              {modeOptions.map((option) => {
                const selected = mode === option.value;
                const Icon = option.Icon;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={running}
                    onClick={() => {
                      setMode(option.value);
                      setSummary(null);
                      setSavedScheduleId(null);
                      setPhase('idle');
                      setErrorCode(null);
                    }}
                    className={
                      selected
                        ? 'flex items-start gap-3 rounded-2xl border border-gold-500 bg-gold-50 p-3 text-start shadow-soft ring-1 ring-gold-500 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 dark:bg-gold-500/10'
                        : 'flex items-start gap-3 rounded-2xl border bg-background p-3 text-start transition-all hover:border-teal-300 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 dark:hover:border-teal-700'
                    }
                  >
                    <span
                      className={
                        selected
                          ? 'flex size-9 shrink-0 items-center justify-center rounded-lg bg-teal-700 text-white dark:bg-teal-300 dark:text-teal-950'
                          : 'flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground'
                      }
                    >
                      <Icon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2 text-sm font-semibold">
                        {option.label}
                        {selected ? <Check className="size-4 shrink-0 text-gold-700 dark:text-gold-300" /> : null}
                      </span>
                      <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">
                        {option.hint}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label className="flex items-center gap-1.5">
              <span aria-hidden="true" className="flex size-5 items-center justify-center rounded-full bg-primary text-[10px] font-bold tabular-nums text-primary-foreground">2</span>
              {t('algorithmLabel')}
            </Label>
            <div
              role="radiogroup"
              aria-label={t('algorithmLabel')}
              className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4"
            >
              {algorithmOptions.map((option) => {
                const selected = algorithm === option.value;
                const Icon = option.Icon;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={running}
                    onClick={() => setAlgorithm(option.value)}
                    className={
                      selected
                        ? 'flex h-full flex-col items-start gap-2 rounded-2xl border border-gold-500 bg-gold-50 p-3 text-start shadow-soft ring-1 ring-gold-500 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 dark:bg-gold-500/10'
                        : 'flex h-full flex-col items-start gap-2 rounded-2xl border bg-background p-3 text-start transition-all hover:border-teal-300 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 dark:hover:border-teal-700'
                    }
                  >
                    <span className="flex w-full items-center justify-between">
                      <span
                        className={
                          selected
                            ? 'flex size-9 items-center justify-center rounded-lg bg-teal-700 text-white dark:bg-teal-300 dark:text-teal-950'
                            : 'flex size-9 items-center justify-center rounded-lg bg-muted text-muted-foreground'
                        }
                      >
                        <Icon className="size-4" />
                      </span>
                      {selected ? (
                        <Check className="size-4 text-gold-700 dark:text-gold-300" />
                      ) : null}
                    </span>
                    <span className="text-sm font-semibold">{option.label}</span>
                    <span className="text-xs leading-5 text-muted-foreground">{option.hint}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">{t('algorithmHint')}</p>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="gen-seed">{t('seedLabel')}</Label>
              <Input
                id="gen-seed"
                type="number"
                dir="ltr"
                value={seedText}
                min={0}
                max={2147483647}
                disabled={running}
                onChange={(event) => setSeedText(event.target.value)}
              />
              <p className="text-xs text-muted-foreground">{t('seedHint')}</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gen-timeout">{t('timeoutLabel')}</Label>
              <Input
                id="gen-timeout"
                type="number"
                dir="ltr"
                value={timeoutText}
                min={5}
                max={300}
                disabled={running}
                onChange={(event) => setTimeoutText(event.target.value)}
              />
              <p className="text-xs text-muted-foreground">{t('timeoutHint')}</p>
            </div>
          </div>
          <div className="flex items-start gap-3 sm:col-span-2">
            <Switch
              id="gen-optimize"
              checked={optimize}
              disabled={running}
              onCheckedChange={setOptimize}
            />
            <div>
              <Label htmlFor="gen-optimize">{t('optimizeLabel')}</Label>
              <p className="text-xs text-muted-foreground">{t('optimizeHint')}</p>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="border-gold-500/40 shadow-soft">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="flex size-6 items-center justify-center rounded-full bg-gold-500 text-[11px] font-bold tabular-nums text-teal-950"
            >
              4
            </span>
            {t('stepRun')}
            {preview?.ok ? (
              <Badge variant="gold" className="ms-1 tabular-nums">
                {t('sessionsCount', { count: preview.sessionCount })}
              </Badge>
            ) : null}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2 pb-6">
        <Button
          type="button"
          disabled={running || !preview?.ok || preview.sessionCount === 0}
          onClick={() => void handleRun()}
        >
          {running ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
          {running ? t('running') : t('run')}
        </Button>
        {running ? (
          <Button type="button" variant="outline" onClick={handleCancel}>
            <Square className="size-4" />
            {t('cancel')}
          </Button>
        ) : null}
        {phase === 'error' && errorCode === 'workerFailed' ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setForceServer(true);
              void handleRun({ forceServer: true });
            }}
          >
            <Server className="size-4" />
            {t('runOnServer')}
          </Button>
        ) : null}
        </CardContent>
      </Card>

      {running || phase === 'cancelled' ? (
        <Card>
          <CardContent className="space-y-3 pt-6">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="flex items-center gap-2 font-medium">
                {phase === 'cancelled' ? (
                  <XCircle className="size-4 text-muted-foreground" />
                ) : (
                  <Loader2 className="size-4 animate-spin" />
                )}
                {phase === 'cancelled'
                  ? t('cancelledTitle')
                  : stage === 'saving'
                    ? t('stages.saving')
                    : stage === 'solving'
                      ? t('stages.solving')
                      : t('stages.preparing')}
              </span>
              <span className="text-xs tabular-nums text-muted-foreground">
                {t('elapsed', { seconds: elapsedSec })}
              </span>
            </div>
            <ol className="flex items-center gap-2 text-xs">
              {(['preparing', 'solving', 'saving'] as const).map((stageKey, index) => {
                const order = { preparing: 0, solving: 1, saving: 2 } as const;
                const done = order[stage] > index;
                const current = stage === stageKey && phase !== 'cancelled';
                return (
                  <li key={stageKey} className="flex items-center gap-1.5 last:flex-none [&:not(:last-child)]:flex-1">
                    <span
                      aria-hidden="true"
                      className={
                        done
                          ? 'flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground'
                          : current
                            ? 'flex size-5 shrink-0 items-center justify-center rounded-full bg-gold-500 tabular-nums text-[10px] font-bold text-teal-950'
                            : 'flex size-5 shrink-0 items-center justify-center rounded-full border bg-muted tabular-nums text-[10px] font-semibold text-muted-foreground'
                      }
                    >
                      {done ? <Check className="size-3" /> : index + 1}
                    </span>
                    <span className={current || done ? 'font-medium' : 'text-muted-foreground'} aria-current={current ? 'step' : undefined}>
                      {t(`stages.${stageKey}`)}
                    </span>
                    {index < 2 ? <span aria-hidden="true" className={done ? 'h-px flex-1 bg-gold-500/70' : 'h-px flex-1 bg-border'} /> : null}
                  </li>
                );
              })}
            </ol>
            <div
              className="h-2.5 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-label={t('progressLabel')}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(displayPercent)}
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-primary to-gold-500 transition-[inline-size] duration-300"
                style={{ inlineSize: `${phase === 'cancelled' ? Math.round(displayPercent) : Math.round(displayPercent)}%` }}
              />
            </div>
            {phase === 'cancelled' ? (
              <p className="text-sm text-muted-foreground">{t('cancelledDescription')}</p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {phase === 'error' && errorCode && !saveFailed ? (
        <Alert variant="destructive">
          <AlertTriangle className="size-4" />
          <AlertDescription>{errorLabel(errorCode)}</AlertDescription>
        </Alert>
      ) : null}

      {summary ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CheckCircle2 className="size-5 text-success" />
              {t('resultTitle')}
            </CardTitle>
            <CardDescription>{t('resultDescription')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {saveFailed ? (
              <Alert variant="destructive">
                <AlertTriangle className="size-4" />
                <AlertDescription className="flex flex-wrap items-center gap-2">
                  <span>{t('saveFailed')}</span>
                  <Button type="button" size="sm" variant="outline" onClick={() => void handleRetrySave()}>
                    <Save className="size-4" />
                    {t('saveRetry')}
                  </Button>
                </AlertDescription>
              </Alert>
            ) : null}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                { label: t('statScheduled'), value: String(summary.scheduled), keyMetric: true },
                { label: t('statUnscheduled'), value: String(summary.unscheduled.length) },
                { label: t('statScore'), value: summary.score.toFixed(3), keyMetric: true },
                {
                  label: t('statRuntime'),
                  value: t('runtimeValue', { seconds: (summary.stats.runtimeMs / 1000).toFixed(1) }),
                },
                {
                  label: t('statAlgorithm'),
                  value: `${summary.stats.algorithm} (${summary.stats.requestedAlgorithm})`,
                },
                { label: t('statColors'), value: String(summary.stats.colorsUsed) },
                { label: t('statRooms'), value: String(summary.stats.roomsAssigned) },
                {
                  label: t('statHardViolations'),
                  value: summary.hardViolations === null ? '—' : String(summary.hardViolations),
                },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className={
                    'keyMetric' in stat && stat.keyMetric
                      ? 'rounded-xl border border-gold-500/40 bg-gold-50/60 p-3 dark:bg-gold-500/10'
                      : 'rounded-xl border bg-muted/20 p-3'
                  }
                >
                  <p className="text-xs text-muted-foreground">{stat.label}</p>
                  <p
                    className={
                      'keyMetric' in stat && stat.keyMetric
                        ? 'mt-1 truncate text-xl font-bold tabular-nums text-gold-800 dark:text-gold-300'
                        : 'mt-1 truncate text-base font-semibold tabular-nums'
                    }
                    title={stat.value}
                    dir="auto"
                  >
                    {stat.value}
                  </p>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {summary.stats.timedOut ? <Badge variant="warning">{t('timedOutBadge')}</Badge> : null}
              {summary.stats.hitNodeLimit ? <Badge variant="warning">{t('nodeLimitBadge')}</Badge> : null}
              {summary.stats.aborted ? <Badge variant="destructive">{t('abortedBadge')}</Badge> : null}
            </div>
            {savedScheduleId ? (
              <Button asChild>
                <Link href={`/schedules/${savedScheduleId}`}>
                  <CalendarRange className="size-4" />
                  {t('viewSchedule')}
                </Link>
              </Button>
            ) : null}

            {summary.unscheduled.length === 0 ? (
              <div className="rounded-lg border border-dashed p-4">
                <p className="flex items-center gap-2 text-sm font-medium">
                  <CheckCircle2 className="size-4 text-success" />
                  {t('noUnscheduledTitle')}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">{t('noUnscheduledDescription')}</p>
              </div>
            ) : (
              <div className="space-y-2">
                <div>
                  <h3 className="text-sm font-semibold">{t('unscheduledTitle')}</h3>
                  <p className="text-sm text-muted-foreground">{t('unscheduledDescription')}</p>
                </div>
                {summary.unscheduled.length > 20 ? (
                  <div className="relative">
                    <Search
                      aria-hidden
                      className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                      value={unscheduledQuery}
                      onChange={(event) => setUnscheduledQuery(event.target.value)}
                      aria-label={t('unscheduledSearchPlaceholder')}
                      placeholder={t('unscheduledSearchPlaceholder')}
                      className="ps-9"
                    />
                  </div>
                ) : null}
                <div className="max-h-80 overflow-auto contain-paint rounded-lg border">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-teal-50 text-start dark:bg-teal-950">
                      <tr>
                        <th scope="col" className="px-3 py-2 text-start font-medium">{t('colSession')}</th>
                        <th scope="col" className="hidden px-3 py-2 text-start font-medium sm:table-cell">{t('colKind')}</th>
                        <th scope="col" className="px-3 py-2 text-start font-medium">{t('colReasons')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {unscheduledWindow.visible.map((entry) => {
                        const label = labelsBySession.get(entry.sessionId);
                        return (
                          <tr key={entry.sessionId}>
                            <td className="px-3 py-2 font-medium" dir="auto">
                              {sessionLabelText(label, locale) || entry.sessionId}
                            </td>
                            <td className="hidden px-3 py-2 text-muted-foreground sm:table-cell">
                              {label ? kindLabel(label.kind) : '—'}
                            </td>
                            <td className="px-3 py-2">
                              <span className="flex flex-wrap gap-1">
                                {entry.reasons.map((reason) => (
                                  <Badge key={reason} variant="destructive">
                                    {reasonLabel(reason)}
                                  </Badge>
                                ))}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {unscheduledWindow.hasMore ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-muted-foreground" aria-live="polite">
                      {t('unscheduledShowing', {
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
            )}
          </CardContent>
        </Card>
      ) : null}

    </div>
  );
}
