'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { BarChart3, Download, Play, RotateCw, ShieldAlert, Square } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import { EmptyState } from '@/components/empty-state';
import {
  BENCHMARK_MAX_NODES,
  BENCHMARK_TIMEOUT_MS,
  benchmarkRowsToCsv,
  toBenchmarkChartData,
  type BenchmarkMetric,
  type BenchmarkMode,
  type BenchmarkProgress,
  type BenchmarkRow,
} from '@/lib/benchmark/benchmark';
import {
  isBenchmarkWorkerResponseMessage,
  type BenchmarkWorkerRequest,
} from '@/lib/benchmark/worker-protocol';
import type { ResolvedAlgorithm } from '@/lib/scheduler/types';
import type { Locale } from '@/i18n/routing';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type BenchmarkPhase = 'idle' | 'running' | 'done' | 'error';
type BenchmarkErrorKind = 'failed' | 'unavailable' | 'invalidSeed';

const ALGORITHMS: readonly ResolvedAlgorithm[] = ['greedy', 'dsatur', 'backtracking'];

function algorithmLabelKey(algorithm: ResolvedAlgorithm): string {
  switch (algorithm) {
    case 'greedy':
      return 'algorithmGreedy';
    case 'dsatur':
      return 'algorithmDsatur';
    default:
      return 'algorithmBacktracking';
  }
}

function ChartCard({
  title,
  data,
  greedyLabel,
  dsaturLabel,
  backtrackingLabel,
  formatter,
}: {
  title: string;
  data: ReturnType<typeof toBenchmarkChartData>;
  greedyLabel: string;
  dsaturLabel: string;
  backtrackingLabel: string;
  formatter?: (value: number) => string;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="h-72 w-full" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 12, bottom: 8, left: 0 }}>
              <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                axisLine={{ stroke: 'hsl(var(--border))' }}
                tickLine={false}
                interval={0}
                angle={-30}
                textAnchor="end"
                height={64}
              />
              <YAxis
                tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                axisLine={false}
                tickLine={false}
                width={52}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: 'hsl(var(--popover))',
                  border: '1px solid hsl(var(--border))',
                  borderRadius: 12,
                  color: 'hsl(var(--popover-foreground))',
                  fontSize: 12,
                  boxShadow: '0 12px 32px -12px rgb(4 38 43 / 0.25)',
                }}
                cursor={{ fill: 'hsl(var(--accent) / 0.5)' }}
                formatter={(value: number | string) =>
                  formatter ? formatter(Number(value)) : String(value)
                }
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar
                dataKey="greedy"
                name={greedyLabel}
                fill="hsl(var(--chart-1))"
                radius={[4, 4, 0, 0]}
              />
              <Bar
                dataKey="dsatur"
                name={dsaturLabel}
                fill="hsl(var(--chart-2))"
                radius={[4, 4, 0, 0]}
              />
              <Bar
                dataKey="backtracking"
                name={backtrackingLabel}
                fill="hsl(var(--chart-5))"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}

export function BenchmarkPanel() {
  const t = useTranslations('Benchmark');
  const tGenerate = useTranslations('Generate');
  const common = useTranslations('Common');
  const locale = useLocale() as Locale;

  const [seedText, setSeedText] = useState('42');
  const [phase, setPhase] = useState<BenchmarkPhase>('idle');
  const [rows, setRows] = useState<BenchmarkRow[]>([]);
  const [progress, setProgress] = useState<BenchmarkProgress>({
    completed: 0,
    total: 0,
    current: null,
  });
  const [errorKind, setErrorKind] = useState<BenchmarkErrorKind | null>(null);
  const workerRef = useRef<Worker | null>(null);

  const running = phase === 'running';
  const numberFormat = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const formatInt = useCallback((value: number) => numberFormat.format(value), [numberFormat]);

  const modeLabel = useCallback(
    (mode: BenchmarkMode): string => (mode === 'rooms' ? t('modeRooms') : t('modeSlotsOnly')),
    [t],
  );
  const algorithmLabel = useCallback(
    (algorithm: ResolvedAlgorithm): string => tGenerate(algorithmLabelKey(algorithm) as never),
    [tGenerate],
  );

  const chartData = useMemo(() => {
    const build = (metric: BenchmarkMetric) =>
      toBenchmarkChartData(rows, metric).map((point) => ({
        ...point,
        label: `${formatInt(point.sessionCount)} · ${modeLabel(point.mode)}`,
      }));
    return {
      runtimeMs: build('runtimeMs'),
      colorsUsed: build('colorsUsed'),
      score: build('score'),
      backtracks: build('backtracks'),
    };
  }, [formatInt, modeLabel, rows]);

  const percent = progress.total > 0 ? Math.round((progress.completed / progress.total) * 100) : 0;

  const stopWorker = useCallback(() => {
    workerRef.current?.terminate();
    workerRef.current = null;
  }, []);

  const handleFailure = useCallback(
    (kind: BenchmarkErrorKind) => {
      stopWorker();
      setPhase('error');
      setErrorKind(kind);
    },
    [stopWorker],
  );

  const run = useCallback(() => {
    const seed = Number(seedText);
    if (!Number.isInteger(seed) || seed < 0 || seed > 1_000_000_000) {
      setPhase('error');
      setErrorKind('invalidSeed');
      return;
    }
    if (typeof Worker === 'undefined') {
      setPhase('error');
      setErrorKind('unavailable');
      return;
    }

    stopWorker();
    setRows([]);
    setErrorKind(null);
    setProgress({ completed: 0, total: 0, current: null });
    setPhase('running');

    let worker: Worker;
    try {
      worker = new Worker(new URL('../../lib/benchmark/benchmark.worker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      handleFailure('failed');
      return;
    }
    workerRef.current = worker;
    const jobId =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `benchmark-${Date.now()}`;

    worker.onmessage = (event: MessageEvent<unknown>) => {
      const message = event.data;
      if (!isBenchmarkWorkerResponseMessage(message) || message.jobId !== jobId) return;
      if (message.type === 'progress') {
        setProgress({
          completed: message.completed,
          total: message.total,
          current: message.current,
        });
        if (message.row) {
          const finishedRow = message.row;
          setRows((previous) =>
            previous.some(
              (row) =>
                row.sessionCount === finishedRow.sessionCount &&
                row.mode === finishedRow.mode &&
                row.algorithm === finishedRow.algorithm,
            )
              ? previous
              : [...previous, finishedRow],
          );
        }
        return;
      }
      stopWorker();
      if (message.type === 'result') {
        setRows(message.rows);
        setProgress((previous) => ({
          completed: message.rows.length,
          total: previous.total || message.rows.length,
          current: previous.current,
        }));
        setPhase('done');
        toast.success(t('doneDescription', { count: message.rows.length }));
      } else {
        handleFailure('failed');
      }
    };
    worker.onerror = () => handleFailure('failed');
    const request: BenchmarkWorkerRequest = {
      type: 'benchmark',
      jobId,
      options: {
        seed,
        timeoutMsPerRun: BENCHMARK_TIMEOUT_MS,
        maxNodesPerRun: BENCHMARK_MAX_NODES,
      },
    };
    worker.postMessage(request);
  }, [handleFailure, seedText, stopWorker, t]);

  const cancel = useCallback(() => {
    stopWorker();
    setPhase('idle');
  }, [stopWorker]);

  const exportCsv = useCallback(() => {
    if (rows.length === 0) return;
    const csv = `\uFEFF${benchmarkRowsToCsv(rows)}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `benchmark-seed-${seedText || '42'}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }, [rows, seedText]);

  const current = progress.current;

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="space-y-4 pt-6">
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-40 space-y-1.5">
              <Label htmlFor="benchmark-seed">{t('seedLabel')}</Label>
              <Input
                id="benchmark-seed"
                type="number"
                min={0}
                step={1}
                value={seedText}
                disabled={running}
                onChange={(event) => setSeedText(event.target.value)}
                dir="ltr"
              />
            </div>
            <p className="pb-2 text-xs text-muted-foreground">{t('seedHint')}</p>
            <div className="ms-auto flex flex-wrap gap-2">
              <Button type="button" onClick={run} disabled={running}>
                {running ? (
                  <span className="animate-pulse">{t('running')}</span>
                ) : (
                  <>
                    <Play className="me-1.5 size-4" />
                    {t('run')}
                  </>
                )}
              </Button>
              {running ? (
                <Button type="button" variant="outline" onClick={cancel}>
                  <Square className="me-1.5 size-4" />
                  {t('cancel')}
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                onClick={exportCsv}
                disabled={rows.length === 0}
              >
                <Download className="me-1.5 size-4" />
                {t('exportCsv')}
              </Button>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            {t('budgetHint', {
              seconds: BENCHMARK_TIMEOUT_MS / 1000,
              nodes: formatInt(BENCHMARK_MAX_NODES),
            })}
          </p>

          {running || progress.total > 0 ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span id="benchmark-progress-label">{t('progressLabel')}</span>
                <span className="text-muted-foreground">
                  {t('completedRuns', { completed: progress.completed, total: progress.total })}
                </span>
              </div>
              <div
                role="progressbar"
                aria-labelledby="benchmark-progress-label"
                aria-valuemin={0}
                aria-valuemax={progress.total}
                aria-valuenow={progress.completed}
                aria-valuetext={t('completedRuns', {
                  completed: progress.completed,
                  total: progress.total,
                })}
                className="h-2.5 overflow-hidden rounded-full bg-muted"
              >
                <div
                  className={cn(
                    'h-full rounded-full bg-gradient-to-r from-primary to-gold-500 transition-[width] duration-300',
                    running && 'animate-pulse',
                  )}
                  style={{ width: `${percent}%` }}
                />
              </div>
              {running && current ? (
                <p className="text-xs text-muted-foreground" aria-live="polite">
                  {t('currentRun', {
                    algorithm: algorithmLabel(current.algorithm),
                    count: formatInt(current.sessionCount),
                    mode: modeLabel(current.mode),
                  })}
                </p>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {phase === 'error' ? (
        <Alert variant="destructive">
          <ShieldAlert className="size-4" />
          <AlertTitle>{t('errorTitle')}</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-3">
            <span>
              {errorKind === 'unavailable'
                ? t('workerUnavailable')
                : errorKind === 'invalidSeed'
                  ? t('invalidSeed')
                  : t('loadError')}
            </span>
            <Button type="button" variant="outline" size="sm" onClick={run}>
              <RotateCw className="me-1.5 size-3.5" />
              {common('retry')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {rows.length === 0 && phase !== 'running' ? (
        <EmptyState
          icon={BarChart3}
          illustration="chart"
          title={t('emptyTitle')}
          description={t('emptyDescription')}
          action={
            <Button type="button" onClick={run} disabled={running}>
              <Play className="me-1.5 size-4" />
              {t('run')}
            </Button>
          }
        />
      ) : null}

      {rows.length > 0 ? (
        <>
          <div className="space-y-3">
            <h2 className="text-lg font-semibold">{t('chartsTitle')}</h2>
            <div className="grid gap-4 xl:grid-cols-2">
              <ChartCard
                title={t('runtimeChart')}
                data={chartData.runtimeMs}
                greedyLabel={algorithmLabel('greedy')}
                dsaturLabel={algorithmLabel('dsatur')}
                backtrackingLabel={algorithmLabel('backtracking')}
                formatter={(value) => `${formatInt(Math.round(value))} ms`}
              />
              <ChartCard
                title={t('colorsChart')}
                data={chartData.colorsUsed}
                greedyLabel={algorithmLabel('greedy')}
                dsaturLabel={algorithmLabel('dsatur')}
                backtrackingLabel={algorithmLabel('backtracking')}
              />
              <ChartCard
                title={t('scoreChart')}
                data={chartData.score}
                greedyLabel={algorithmLabel('greedy')}
                dsaturLabel={algorithmLabel('dsatur')}
                backtrackingLabel={algorithmLabel('backtracking')}
                formatter={(value) => value.toFixed(1)}
              />
              <ChartCard
                title={t('backtracksChart')}
                data={chartData.backtracks}
                greedyLabel={algorithmLabel('greedy')}
                dsaturLabel={algorithmLabel('dsatur')}
                backtrackingLabel={algorithmLabel('backtracking')}
                formatter={(value) => formatInt(value)}
              />
            </div>
          </div>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">{t('tableTitle')}</CardTitle>
              <CardDescription>{t('notesDescription')}</CardDescription>
            </CardHeader>
            <CardContent className="max-h-[28rem] overflow-auto p-0">
              <table className="w-full min-w-[880px] border-collapse text-sm">
                <thead className="sticky top-0 z-10 bg-teal-50 dark:bg-teal-950">
                  <tr className="border-b text-start">
                    {[
                      t('colDataset'),
                      t('colMode'),
                      t('colAlgorithm'),
                      t('colScheduled'),
                      t('colColors'),
                      t('colScore'),
                      t('colRuntime'),
                      t('colNodes'),
                      t('colBacktracks'),
                      t('colFlags'),
                    ].map((label) => (
                      <th key={label} scope="col" className="px-3 py-2 text-start font-medium">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr
                      key={`${row.sessionCount}-${row.mode}-${row.algorithm}`}
                      className="border-b last:border-b-0"
                    >
                      <td className="px-3 py-2 tabular-nums" dir="ltr">
                        {row.sessionCount}
                      </td>
                      <td className="px-3 py-2">{modeLabel(row.mode)}</td>
                      <td className="px-3 py-2">{algorithmLabel(row.algorithm)}</td>
                      <td className="px-3 py-2 tabular-nums">
                        {formatInt(row.scheduled)}/{formatInt(row.sessionCount)}
                      </td>
                      <td className="px-3 py-2 tabular-nums">{formatInt(row.colorsUsed)}</td>
                      <td className="px-3 py-2 tabular-nums">{row.score.toFixed(1)}</td>
                      <td className="px-3 py-2 tabular-nums">
                        {formatInt(Math.round(row.runtimeMs))} ms
                      </td>
                      <td className="px-3 py-2 tabular-nums">{formatInt(row.nodesExplored)}</td>
                      <td className="px-3 py-2 tabular-nums">{formatInt(row.backtracks)}</td>
                      <td className="px-3 py-2">
                        {row.timedOut || row.hitNodeLimit ? (
                          <span className="flex flex-wrap gap-1">
                            {row.timedOut ? (
                              <Badge variant="destructive">{t('timedOutBadge')}</Badge>
                            ) : null}
                            {row.hitNodeLimit ? (
                              <Badge variant="secondary">{t('nodeLimitBadge')}</Badge>
                            ) : null}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">{t('noFlags')}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </>
      ) : null}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t('notesTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm leading-6 text-muted-foreground">{t('notesDescription')}</p>
          {phase === 'done' ? (
            <p className="mt-3 text-sm text-muted-foreground">
              {t('doneDescription', { count: rows.length })}
            </p>
          ) : null}
          <p className="sr-only">
            {ALGORITHMS.map((algorithm) => algorithmLabel(algorithm)).join(' · ')}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
