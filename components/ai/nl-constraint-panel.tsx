'use client';

import { useState, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { CheckCircle2, Loader2, Sparkles, TriangleAlert, X } from 'lucide-react';
import { toast } from 'sonner';
import { useRouter } from '@/i18n/navigation';
import { parseConstraintTextAction, type ParseConstraintResult } from '@/lib/actions/ai';
import { saveConstraintAction } from '@/lib/actions/constraints';
import type { ResolvedConstraintPreview } from '@/lib/ai/parsers';
import type { Locale } from '@/i18n/routing';
import { AiSetupNotice } from '@/components/ai/ai-setup-notice';
import { useAiErrorMessage } from '@/components/ai/use-ai-error-message';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

const WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

type PreviewData = Extract<ParseConstraintResult, { ok: true }>;

function useParamsSummary() {
  const t = useTranslations('Constraints');
  const tDays = useTranslations('Days');
  const tValidation = useTranslations('Validation');

  return (preview: ResolvedConstraintPreview): { summary: string; errors: string[] } => {
    const { proposal } = preview;
    const dayName = (day: number): string => tDays(WEEKDAY_KEYS[day] ?? 'sun');
    const parts: string[] = [];

    if (proposal.day !== null && proposal.day !== undefined) {
      parts.push(`${t('fields.day')}: ${dayName(proposal.day)}`);
    }
    if (proposal.periodStart !== null && proposal.periodStart !== undefined) {
      parts.push(
        `${t('fields.periodStart')}–${t('fields.periodEnd')}: ${proposal.periodStart}–${proposal.periodEnd ?? ''}`,
      );
    }
    if (proposal.days && proposal.days.length > 0) {
      parts.push(`${t('fields.days')}: ${proposal.days.map(dayName).join(', ')}`);
    }
    const numericFields: Array<
      [
        'maxSessions' | 'maxHours' | 'maxConsecutive' | 'periodAfter' | 'maxExams' | 'minGapSlots',
        string,
      ]
    > = [
      ['maxSessions', 'fields.maxSessions'],
      ['maxHours', 'fields.maxHours'],
      ['maxConsecutive', 'fields.maxConsecutive'],
      ['periodAfter', 'fields.periodAfter'],
      ['maxExams', 'fields.maxExams'],
      ['minGapSlots', 'fields.minGapSlots'],
    ];
    for (const [field, labelKey] of numericFields) {
      const value = proposal[field];
      if (value !== null && value !== undefined) {
        parts.push(`${t(labelKey as never)}: ${value}`);
      }
    }
    if (proposal.roomType) {
      parts.push(`${t('fields.roomType')}: ${t(`roomTypes.${proposal.roomType}` as never)}`);
    }

    const errors = Object.entries(preview.fieldErrors)
      .filter(([, code]) => code !== 'unresolvedTarget')
      .map(([, code]) => {
        const key = code as never;
        return tValidation.has(key) ? tValidation(key) : code;
      });

    return { summary: parts.join(' · '), errors };
  };
}

export function NaturalLanguageConstraintPanel({
  canEdit,
  aiConfigured,
}: {
  canEdit: boolean;
  aiConfigured: boolean;
}) {
  const t = useTranslations('Ai.nl');
  const tAi = useTranslations('Ai');
  const tConstraints = useTranslations('Constraints');
  const common = useTranslations('Common');
  const aiError = useAiErrorMessage();
  const summarize = useParamsSummary();
  const locale = useLocale() as Locale;
  const router = useRouter();

  const [text, setText] = useState('');
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [retryAfterSeconds, setRetryAfterSeconds] = useState<number | undefined>(undefined);
  const [parsing, startParsing] = useTransition();
  const [saving, startSaving] = useTransition();

  if (!canEdit) return null;

  function runParse() {
    setErrorCode(null);
    setRetryAfterSeconds(undefined);
    startParsing(async () => {
      const result = await parseConstraintTextAction({ text, locale });
      if (!result.ok) {
        setErrorCode(result.code);
        setRetryAfterSeconds(result.retryAfterSeconds);
        setPreview(null);
        return;
      }
      setPreview(result);
      setSelected(
        new Set(result.proposals.flatMap((proposal, index) => (proposal.valid ? [index] : []))),
      );
    });
  }

  function runConfirm() {
    if (!preview) return;
    startSaving(async () => {
      let saved = 0;
      let failed = 0;
      const chosen = preview.proposals.filter(
        (proposal, index) => proposal.valid && proposal.form && selected.has(index),
      );
      for (const proposal of chosen) {
        const form = proposal.form;
        if (!form) continue;
        const result = await saveConstraintAction(form, locale);
        if (result.ok) saved += 1;
        else failed += 1;
      }
      if (saved > 0) {
        toast.success(t('savedSummary', { count: saved }));
        setPreview(null);
        setText('');
        router.refresh();
      }
      if (failed > 0) {
        toast.error(t('saveFailedSome', { count: failed }));
      }
    });
  }

  const selectedValidCount = preview
    ? preview.proposals.filter((proposal, index) => proposal.valid && selected.has(index)).length
    : 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Sparkles className="size-5 text-primary" />
          {t('title')}
        </CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!aiConfigured ? <AiSetupNotice /> : null}

        <div className="space-y-1.5">
          <Label htmlFor="nl-constraint-text">{t('label')}</Label>
          <Textarea
            id="nl-constraint-text"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={t('placeholder')}
            rows={3}
            disabled={!aiConfigured || parsing || saving}
            dir="auto"
          />
        </div>

        {errorCode ? (
          <p className="flex items-center gap-2 text-sm text-destructive" role="alert">
            <TriangleAlert className="size-4 shrink-0" />
            {aiError(errorCode, retryAfterSeconds)}
          </p>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            onClick={runParse}
            disabled={!aiConfigured || parsing || saving || text.trim().length < 3}
          >
            {parsing ? (
              <Loader2 className="me-1.5 size-4 animate-spin" />
            ) : (
              <Sparkles className="me-1.5 size-4" />
            )}
            {parsing ? t('parsing') : t('parse')}
          </Button>
          {preview ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setPreview(null);
                setSelected(new Set());
              }}
              disabled={saving}
            >
              <X className="me-1.5 size-4" />
              {t('clearPreview')}
            </Button>
          ) : null}
        </div>

        {preview ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground" dir="auto">
              {preview.summary}
            </p>
            <p className="text-sm font-medium">{t('previewTitle')}</p>
            {preview.proposals.length === 0 ? (
              <div className="rounded-lg border border-dashed p-4 text-sm">
                <p className="font-medium">{t('emptyTitle')}</p>
                <p className="mt-1 text-muted-foreground">{t('emptyDescription')}</p>
              </div>
            ) : (
              <ul className="space-y-2">
                {preview.proposals.map((proposalPreview, index) => {
                  const { summary, errors } = summarize(proposalPreview);
                  const targetText =
                    proposalPreview.targetLabel ?? proposalPreview.proposal.targetHint ?? null;
                  return (
                    <li
                      key={`${proposalPreview.proposal.name}-${index}`}
                      className="flex items-start gap-3 rounded-lg border p-3"
                    >
                      <Checkbox
                        checked={selected.has(index)}
                        disabled={!proposalPreview.valid || saving}
                        onCheckedChange={(checked) =>
                          setSelected((current) => {
                            const next = new Set(current);
                            if (checked) next.add(index);
                            else next.delete(index);
                            return next;
                          })
                        }
                        aria-label={tAi('include')}
                        className="mt-0.5 shrink-0"
                      />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                          <span dir="auto">{proposalPreview.proposal.name}</span>
                          <Badge variant={proposalPreview.valid ? 'success' : 'destructive'}>
                            {proposalPreview.valid ? t('validBadge') : t('invalidBadge')}
                          </Badge>
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {tConstraints(`types.${proposalPreview.proposal.type}` as never)} ·{' '}
                          {tConstraints(`natures.${proposalPreview.proposal.nature}` as never)} ·{' '}
                          {tConstraints(`scopes.${proposalPreview.proposal.scope}` as never)}
                          {targetText ? (
                            <>
                              {' · '}
                              <span dir="auto">{targetText}</span>
                            </>
                          ) : null}
                          {summary ? <> · {summary}</> : null}
                        </p>
                        {errors.length > 0 ? (
                          <ul className="list-inside list-disc text-xs text-destructive">
                            {proposalPreview.fieldErrors['targetId'] === 'unresolvedTarget' ? (
                              <li>{t('unresolvedTarget')}</li>
                            ) : null}
                            {errors.map((error, errorIndex) => (
                              <li key={`${error}-${errorIndex}`}>{error}</li>
                            ))}
                          </ul>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {preview.proposals.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  onClick={runConfirm}
                  disabled={saving || selectedValidCount === 0}
                >
                  {saving ? <Loader2 className="me-1.5 size-4 animate-spin" /> : null}
                  {saving ? t('saving') : t('confirmSelected')}
                </Button>
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <CheckCircle2 className="size-3.5" />
                  {selectedValidCount}
                  {saving ? ` · ${common('saving')}` : ''}
                </span>
              </div>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
