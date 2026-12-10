'use client';

import { useCallback, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Info, Loader2, RotateCw, ShieldAlert, Sparkles } from 'lucide-react';
import { explainSessionAction } from '@/lib/actions/explain';
import { explainNarrativeAction, type ExplainNarrativeResult } from '@/lib/actions/ai';
import { useAiErrorMessage } from '@/components/ai/use-ai-error-message';
import {
  slotLabelFrom,
  summarizeBlockedSlots,
  type ExplainPanelData,
} from '@/lib/schedule/explain';
import { cn } from '@/lib/utils';
import type { Locale } from '@/i18n/routing';
import { ExplanationSections } from '@/components/schedule/explanation-sections';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';

export type ExplainLoader = () => Promise<ExplainPanelData>;

export type ExplainNarrativeLoader = () => Promise<ExplainNarrativeResult>;

type AiNarrativeData = Extract<ExplainNarrativeResult, { ok: true }>['data'];

type AiNarrativeState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; code: string; retryAfterSeconds?: number }
  | { status: 'ready'; data: AiNarrativeData };

interface ExplainSessionButtonProps {
  sessionId: string;
  sessionLabel: string;
  /** Recompute the explanation on open (server action or local engine). */
  load: ExplainLoader;
  /** Optional AI narration of the same explanation. */
  onExplainWithAi?: ExplainNarrativeLoader;
  variant?: 'icon' | 'button';
  className?: string;
}

/**
 * "Why?" trigger + slide-over panel. Opening the panel recomputes the
 * explanation for the session via `load` (the saved-schedule server
 * action, or a local engine call in the editor), so it always reflects
 * current placements rather than stored data.
 */
export function ExplainSessionButton({
  sessionId,
  sessionLabel,
  load,
  onExplainWithAi,
  variant = 'icon',
  className,
}: ExplainSessionButtonProps) {
  const t = useTranslations('Explain');
  const tAiExplain = useTranslations('Ai.explain');
  const common = useTranslations('Common');
  const aiError = useAiErrorMessage();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<ExplainPanelData | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [aiState, setAiState] = useState<AiNarrativeState>({ status: 'idle' });

  const runAiExplain = useCallback(async () => {
    if (!onExplainWithAi) return;
    setAiState({ status: 'loading' });
    try {
      const result = await onExplainWithAi();
      if (!result.ok) {
        setAiState({
          status: 'error',
          code: result.code,
          ...(result.retryAfterSeconds !== undefined
            ? { retryAfterSeconds: result.retryAfterSeconds }
            : {}),
        });
        return;
      }
      setAiState({ status: 'ready', data: result.data });
    } catch {
      setAiState({ status: 'error', code: 'generic' });
    }
  }, [onExplainWithAi]);

  const runLoad = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const result = await load();
      setData(result);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [load]);

  const summary = data ? summarizeBlockedSlots(data) : null;

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size={variant === 'button' ? 'sm' : 'icon'}
        className={cn(
          'print:hidden',
          variant === 'icon' ? 'size-7 shrink-0 text-muted-foreground' : undefined,
          className,
        )}
        data-session-id={sessionId}
        aria-label={t('openFor', { session: sessionLabel })}
        title={t('openFor', { session: sessionLabel })}
        onClick={(event) => {
          event.stopPropagation();
          setOpen(true);
          void runLoad();
        }}
        onPointerDown={(event) => event.stopPropagation()}
        onDragStart={(event) => event.stopPropagation()}
      >
        <Info className="size-4" />
        {variant === 'button' ? (
          <span>{t('open')}</span>
        ) : (
          <span className="sr-only">{t('open')}</span>
        )}
      </Button>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="end" className="w-[94vw] max-w-xl gap-0 overflow-y-auto p-0">
          <SheetHeader className="border-b px-5 py-4 pe-12">
            <SheetTitle>{t('title')}</SheetTitle>
            <SheetDescription>
              <span dir="auto">{sessionLabel}</span>
              {' · '}
              {t('description')}
            </SheetDescription>
          </SheetHeader>

          <div className="space-y-5 px-5 py-4" aria-busy={loading} aria-live="polite">
            {loading ? (
              <div className="space-y-3" role="status" aria-label={t('loading')}>
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-16 w-full" />
                <p className="text-sm text-muted-foreground">{t('loading')}</p>
              </div>
            ) : failed || !data ? (
              <div className="flex flex-col items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4">
                <p className="flex items-center gap-2 text-sm font-medium">
                  <ShieldAlert className="size-4 text-destructive" />
                  {t('loadError')}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void runLoad()}
                  disabled={loading}
                >
                  <RotateCw className="me-1.5 size-3.5" />
                  {common('retry')}
                </Button>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={data.scheduled ? 'success' : 'destructive'}>
                    {data.scheduled ? t('scheduled') : t('unscheduled')}
                  </Badge>
                  {data.chosenSlot ? (
                    <Badge variant="secondary" className="tabular-nums">
                      {t('chosenSlot')}:{' '}
                      {slotLabelFrom(data.dayLabels, data.periodLabels, data.chosenSlot)}
                    </Badge>
                  ) : null}
                  <span className="text-xs text-muted-foreground" dir="auto">
                    {sessionLabel}
                  </span>
                </div>
                {summary ? (
                  <p className="text-sm text-muted-foreground">
                    {t('summary', {
                      blocked: summary.totalBlocked,
                      feasible: summary.feasibleCount,
                      hits: data.constraintHits.length,
                    })}
                  </p>
                ) : null}

                {onExplainWithAi ? (
                  <section className="space-y-2 rounded-lg border bg-muted/20 p-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void runAiExplain()}
                      disabled={aiState.status === 'loading'}
                    >
                      {aiState.status === 'loading' ? (
                        <Loader2 className="me-1.5 size-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="me-1.5 size-3.5 text-primary" />
                      )}
                      {tAiExplain('button')}
                    </Button>
                    {aiState.status === 'loading' ? (
                      <div className="space-y-2" aria-busy="true">
                        <Skeleton className="h-4 w-2/3" />
                        <Skeleton className="h-20 w-full" />
                        <p className="text-xs text-muted-foreground">{tAiExplain('loading')}</p>
                      </div>
                    ) : aiState.status === 'error' ? (
                      <p className="flex items-center gap-2 text-sm text-destructive" role="alert">
                        <ShieldAlert className="size-4 shrink-0" />
                        {aiState.code === 'aiNotConfigured'
                          ? aiError('aiNotConfigured')
                          : aiError(aiState.code, aiState.retryAfterSeconds)}
                      </p>
                    ) : aiState.status === 'ready' ? (
                      <div className="space-y-1.5">
                        <p className="text-sm font-semibold" dir="auto">
                          {aiState.data.title}
                        </p>
                        <p className="text-sm" dir="auto">
                          {aiState.data.summary}
                        </p>
                        {aiState.data.bullets.length > 0 ? (
                          <ul className="list-inside list-disc space-y-0.5 text-sm text-muted-foreground">
                            {aiState.data.bullets.map((bullet, index) => (
                              <li key={`${bullet}-${index}`} dir="auto">
                                {bullet}
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </div>
                    ) : null}
                  </section>
                ) : null}

                <ExplanationSections data={data} />
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

interface ScheduleExplainButtonProps {
  scheduleId: string;
  sessionId: string;
  sessionLabel: string;
  variant?: 'icon' | 'button';
  className?: string;
}

/** Explain trigger for saved-schedule views: fetches the recomputed explanation via the server action. */
export function ScheduleExplainButton({
  scheduleId,
  sessionId,
  sessionLabel,
  variant,
  className,
}: ScheduleExplainButtonProps) {
  const locale = useLocale() as Locale;
  const load = useCallback(async (): Promise<ExplainPanelData> => {
    const result = await explainSessionAction({
      scheduleId,
      sessionId,
      locale,
    });
    if (!result.ok) throw new Error(result.code);
    return result.data;
  }, [locale, scheduleId, sessionId]);

  const loadNarrative = useCallback(
    () => explainNarrativeAction({ scheduleId, sessionId, locale }),
    [locale, scheduleId, sessionId],
  );

  return (
    <ExplainSessionButton
      sessionId={sessionId}
      sessionLabel={sessionLabel}
      load={load}
      onExplainWithAi={loadNarrative}
      variant={variant}
      className={className}
    />
  );
}
