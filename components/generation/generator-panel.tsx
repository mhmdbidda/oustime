'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  Database,
  Loader2,
  Play,
  Save,
  Server,
  Square,
  XCircle,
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
import type { Locale } from '@/i18n/routing';

const selectClass =
  'flex h-10 w-full items-center rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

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

  const previewWarnings: MapperWarning[] = preview?.ok ? preview.warnings : [];
  const sessionCount = preview?.ok ? preview.sessionCount : 0;
  const route = resolveSolveRoute(sessionCount, workerAvailable);
  const effectiveRoute = forceServer ? 'server' : route;

  const labelsBySession = useMemo(
    () => new Map(sessionLabels.map((label) => [label.sessionId, label])),
    [sessionLabels],
  );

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
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary">{t('sessionsCount', { count: preview.sessionCount })}</Badge>
                <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  {effectiveRoute === 'server' ? (
                    <Server className="size-4 shrink-0" />
                  ) : (
                    <Play className="size-4 shrink-0" />
                  )}
                  {forceServer || route === 'server'
                    ? route === 'server' && !forceServer
                      ? t('serverRoute')
                      : workerAvailable
                        ? t('serverRoute')
                        : t('serverRouteForced')
                    : t('workerRoute')}
                </span>
              </div>
              {preview.sessionCount > SERVER_SOLVE_SESSION_THRESHOLD ? (
                <p className="text-xs text-muted-foreground">
                  {t('sessionsCount', { count: preview.sessionCount })} ·{' '}
                  {SERVER_SOLVE_SESSION_THRESHOLD}+
                </p>
              ) : null}
            </>
          ) : null}

          {previewWarnings.length > 0 ? (
            <Alert>
              <AlertTriangle className="size-4" />
              <AlertDescription>
                <span className="font-medium">{t('warningsTitle')}</span>
                <ul className="mt-1 list-disc space-y-0.5 ps-5">
                  {previewWarnings.map((warning, index) => (
                    <li key={`${warning.code}-${warning.id ?? index}`}>{warningLabel(warning)}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="grid gap-4 pt-6 sm:grid-cols-2">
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
          <div className="space-y-1.5">
            <Label htmlFor="gen-mode">{t('modeLabel')}</Label>
            <select
              id="gen-mode"
              className={selectClass}
              value={mode}
              disabled={running}
              onChange={(event) => {
                setMode(event.target.value as 'timetable' | 'exam');
                setSummary(null);
                setSavedScheduleId(null);
                setPhase('idle');
                setErrorCode(null);
              }}
            >
              <option value="timetable">{t('modeTimetable')}</option>
              <option value="exam">{t('modeExam')}</option>
            </select>
          </div>
          <div className="space-y-1.5 sm:col-span-2 lg:col-span-1">
            <Label htmlFor="gen-algorithm">{t('algorithmLabel')}</Label>
            <select
              id="gen-algorithm"
              className={selectClass}
              value={algorithm}
              disabled={running}
              onChange={(event) =>
                setAlgorithm(event.target.value as 'greedy' | 'dsatur' | 'backtracking' | 'auto')
              }
            >
              <option value="auto">{t('algorithmAuto')}</option>
              <option value="greedy">{t('algorithmGreedy')}</option>
              <option value="dsatur">{t('algorithmDsatur')}</option>
              <option value="backtracking">{t('algorithmBacktracking')}</option>
            </select>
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

      <div className="flex flex-wrap items-center gap-2">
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
      </div>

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
            <div
              className="h-2 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-label={t('progressLabel')}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(displayPercent)}
            >
              <div
                className="h-full rounded-full bg-primary transition-[inline-size] duration-300"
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
                { label: t('statScheduled'), value: String(summary.scheduled) },
                { label: t('statUnscheduled'), value: String(summary.unscheduled.length) },
                { label: t('statScore'), value: summary.score.toFixed(3) },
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
                <div key={stat.label} className="rounded-lg border bg-muted/20 p-3">
                  <p className="text-xs text-muted-foreground">{stat.label}</p>
                  <p className="mt-1 truncate text-base font-semibold tabular-nums" title={stat.value} dir="auto">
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
                <div className="max-h-80 overflow-auto rounded-lg border">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/40 text-start">
                      <tr>
                        <th scope="col" className="px-3 py-2 text-start font-medium">{t('colSession')}</th>
                        <th scope="col" className="hidden px-3 py-2 text-start font-medium sm:table-cell">{t('colKind')}</th>
                        <th scope="col" className="px-3 py-2 text-start font-medium">{t('colReasons')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {summary.unscheduled.map((entry) => {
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
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

    </div>
  );
}
