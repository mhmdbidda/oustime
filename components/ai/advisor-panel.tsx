'use client';

import { useState, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Loader2, Sparkles, TriangleAlert, Wrench } from 'lucide-react';
import { toast } from 'sonner';
import { useRouter } from '@/i18n/navigation';
import {
  advisorSuggestionsAction,
  applyAiSuggestionAction,
  type AdvisorSuggestionView,
} from '@/lib/actions/ai';
import type { EditorValidationSummary, ScheduleEditorEntry } from '@/lib/schedule/editor';
import type { Locale } from '@/i18n/routing';
import { useAiErrorMessage } from '@/components/ai/use-ai-error-message';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

interface AdvisorPanelProps {
  scheduleId: string;
  sessionId: string;
  sessionLabel: string;
  canEdit: boolean;
  disabled?: boolean;
  /** Editor integration: receive the persisted entries instead of a page refresh. */
  onApplied?: (entries: ScheduleEditorEntry[], validation: EditorValidationSummary) => void;
}

type AdvisorState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; code: string; retryAfterSeconds?: number }
  | {
      status: 'ready';
      aiStatus: 'ok' | 'notConfigured' | 'rateLimited' | 'failed';
      suggestions: AdvisorSuggestionView[];
    };

function formatDelta(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return rounded > 0 ? `+${rounded}` : String(rounded);
}

export function AdvisorPanel({
  scheduleId,
  sessionId,
  sessionLabel,
  canEdit,
  disabled = false,
  onApplied,
}: AdvisorPanelProps) {
  const t = useTranslations('Ai.advisor');
  const tAi = useTranslations('Ai');
  const aiError = useAiErrorMessage();
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [state, setState] = useState<AdvisorState>({ status: 'idle' });
  const [appliedIds, setAppliedIds] = useState<Set<string>>(new Set());
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [, startFetch] = useTransition();
  const [, startApply] = useTransition();

  function load() {
    if (state.status === 'loading') return;
    setState({ status: 'loading' });
    startFetch(async () => {
      const result = await advisorSuggestionsAction({ scheduleId, sessionId, locale });
      if (!result.ok) {
        setState({
          status: 'error',
          code: result.code,
          ...(result.retryAfterSeconds !== undefined
            ? { retryAfterSeconds: result.retryAfterSeconds }
            : {}),
        });
        return;
      }
      setState({ status: 'ready', aiStatus: result.aiStatus, suggestions: result.suggestions });
    });
  }

  function applySuggestion(suggestion: AdvisorSuggestionView) {
    if (applyingId) return;
    setApplyingId(suggestion.id);
    startApply(async () => {
      const result = await applyAiSuggestionAction({
        scheduleId,
        locale,
        changes: suggestion.changes,
      });
      setApplyingId(null);
      if (!result.ok) {
        setState({ status: 'error', code: result.code });
        return;
      }
      setAppliedIds((current) => new Set(current).add(suggestion.id));
      setState({ status: 'idle' });
      toast.success(t('appliedToast'));
      if (onApplied) onApplied(result.entries, result.validation);
      else router.refresh();
    });
  }

  return (
    <div
      className="space-y-2"
      onPointerDown={(event) => event.stopPropagation()}
      onDragStart={(event) => event.stopPropagation()}
    >
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="print:hidden"
        disabled={disabled || state.status === 'loading'}
        onClick={(event) => {
          event.stopPropagation();
          load();
        }}
      >
        {state.status === 'loading' ? (
          <Loader2 className="me-1.5 size-3.5 animate-spin" />
        ) : (
          <Sparkles className="me-1.5 size-3.5" />
        )}
        {t('button')}
      </Button>

      {state.status === 'loading' ? (
        <div className="space-y-2 rounded-lg border p-3" aria-busy="true">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-16 w-full" />
          <p className="text-xs text-muted-foreground">{t('loading')}</p>
        </div>
      ) : state.status === 'error' ? (
        <div
          className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm"
          role="alert"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
          <span>{aiError(state.code, state.retryAfterSeconds)}</span>
        </div>
      ) : state.status === 'ready' ? (
        <div className="space-y-2 rounded-lg border p-3">
          <p className="flex items-center gap-1.5 text-sm font-medium">
            <Wrench className="size-4 text-primary" />
            {t('title')}
          </p>
          <p className="text-xs text-muted-foreground">{t('description')}</p>
          {state.aiStatus !== 'ok' ? (
            <p className="text-xs text-amber-700 dark:text-amber-400">{t('deterministicNote')}</p>
          ) : null}
          <span className="sr-only">{sessionLabel}</span>

          {state.suggestions.length === 0 ? (
            <div className="rounded-md border border-dashed p-3 text-sm">
              <p className="font-medium">{t('emptyTitle')}</p>
              <p className="mt-1 text-xs text-muted-foreground">{t('emptyDescription')}</p>
            </div>
          ) : (
            <ol className="space-y-2">
              {state.suggestions.map((suggestion, index) => {
                const applied = appliedIds.has(suggestion.id);
                return (
                  <li key={suggestion.id} className="rounded-md border bg-muted/20 p-2.5 text-sm">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge>{t(`kinds.${suggestion.kind}` as never)}</Badge>
                      {suggestion.impact ? (
                        <Badge variant="secondary">
                          {t(`impact.${suggestion.impact}` as never)}
                        </Badge>
                      ) : null}
                      <Badge variant="outline" className="tabular-nums">
                        {t('scoreDelta', { delta: formatDelta(suggestion.scoreDelta) })}
                      </Badge>
                      <span className="text-xs tabular-nums text-muted-foreground">
                        #{index + 1}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-muted-foreground" dir="auto">
                      {suggestion.otherSessionLabel
                        ? `${t('swappedWith', { session: suggestion.otherSessionLabel })} · `
                        : ''}
                      {t('atSlot', { slot: suggestion.slotLabel })}
                      {suggestion.roomLabel
                        ? ` · ${t('inRoom', { room: suggestion.roomLabel })}`
                        : ` · ${t('noRoom')}`}
                    </p>
                    {suggestion.reason ? (
                      <p className="mt-1 text-xs" dir="auto">
                        {suggestion.reason}
                      </p>
                    ) : null}
                    {canEdit ? (
                      <Button
                        type="button"
                        size="sm"
                        className="mt-2"
                        disabled={applied || applyingId !== null}
                        onClick={() => applySuggestion(suggestion)}
                      >
                        {applied
                          ? tAi('applied')
                          : applyingId === suggestion.id
                            ? tAi('applying')
                            : tAi('apply')}
                      </Button>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      ) : null}
    </div>
  );
}
