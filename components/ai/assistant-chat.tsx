'use client';

import { useMemo, useRef, useState, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Bot, Loader2, Send, Sparkles, Trash2, TriangleAlert, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { useRouter } from '@/i18n/navigation';
import { applyAiSuggestionAction, chatAction, type ChatProposalView } from '@/lib/actions/ai';
import type { Locale } from '@/i18n/routing';
import { cn } from '@/lib/utils';
import { AiSetupNotice } from '@/components/ai/ai-setup-notice';
import { useAiErrorMessage } from '@/components/ai/use-ai-error-message';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';

const selectClass =
  'flex h-10 w-full items-center rounded-lg border border-input transition-colors hover:border-teal-300 dark:hover:border-teal-700 bg-background px-3 py-2 text-sm shadow-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

const EXAMPLE_KEYS = ['overload', 'rooms', 'unscheduled', 'conflicts'] as const;

interface ChatMessageView {
  role: 'user' | 'assistant';
  content: string;
  proposals?: ChatProposalView[];
  toolCallsUsed?: string[];
}

export interface AssistantScheduleOption {
  id: string;
  label: string;
}

export function AssistantChat({
  schedules,
  aiConfigured,
  canEdit,
}: {
  schedules: AssistantScheduleOption[];
  aiConfigured: boolean;
  canEdit: boolean;
}) {
  const t = useTranslations('Ai.assistant');
  const tAi = useTranslations('Ai');
  const common = useTranslations('Common');
  const tEditor = useTranslations('ScheduleEditor');
  const aiError = useAiErrorMessage();
  const locale = useLocale() as Locale;
  const router = useRouter();

  const [scheduleId, setScheduleId] = useState(schedules[0]?.id ?? '');
  const [messages, setMessages] = useState<ChatMessageView[]>([]);
  const [input, setInput] = useState('');
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [retryAfterSeconds, setRetryAfterSeconds] = useState<number | undefined>(undefined);
  const [appliedKeys, setAppliedKeys] = useState<Set<string>>(new Set());
  const [applyingKey, setApplyingKey] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [, startSend] = useTransition();
  const [, startApply] = useTransition();
  const counterRef = useRef(0);

  const examples = useMemo(
    () => EXAMPLE_KEYS.map((key) => ({ key, text: t(`examples.${key}` as never) })),
    [t],
  );

  function send(raw: string) {
    const content = raw.trim();
    if (!content || !scheduleId || !aiConfigured) return;
    setErrorCode(null);
    setRetryAfterSeconds(undefined);
    const nextMessages: ChatMessageView[] = [...messages, { role: 'user', content }];
    setMessages(nextMessages);
    setInput('');
    setSending(true);
    startSend(async () => {
      const result = await chatAction({
        scheduleId,
        locale,
        messages: nextMessages.map((message) => ({
          role: message.role,
          content: message.content,
        })),
      });
      setSending(false);
      if (!result.ok) {
        setErrorCode(result.code);
        setRetryAfterSeconds(result.retryAfterSeconds);
        return;
      }
      setMessages([
        ...nextMessages,
        {
          role: 'assistant',
          content: result.message,
          proposals: result.proposals,
          toolCallsUsed: result.toolCallsUsed,
        },
      ]);
    });
  }

  function proposalKey(messageIndex: number, proposalIndex: number): string {
    return `${messageIndex}:${proposalIndex}`;
  }

  function applyProposal(messageIndex: number, proposalIndex: number, proposal: ChatProposalView) {
    const key = proposalKey(messageIndex, proposalIndex);
    if (applyingKey || appliedKeys.has(key)) return;
    setApplyingKey(key);
    startApply(async () => {
      const result = await applyAiSuggestionAction({
        scheduleId,
        locale,
        changes: [
          {
            sessionId: proposal.sessionId,
            day: proposal.day,
            period: proposal.period,
            roomId: proposal.roomId,
          },
        ],
      });
      setApplyingKey(null);
      if (!result.ok) {
        toast.error(aiError(result.code));
        return;
      }
      setAppliedKeys((current) => new Set(current).add(key));
      toast.success(tAi('applied'));
      router.refresh();
    });
  }

  if (schedules.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-2 px-6 py-12 text-center">
          <Bot className="size-8 text-muted-foreground" />
          <p className="font-medium">{t('noScheduleTitle')}</p>
          <p className="text-sm text-muted-foreground">{t('noScheduleDescription')}</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {!aiConfigured ? <AiSetupNotice /> : null}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="size-5 text-primary" />
            {t('title')}
          </CardTitle>
          <CardDescription>{t('description')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-1.5 sm:max-w-md">
            <Label htmlFor="assistant-schedule">{t('scheduleLabel')}</Label>
            <select
              id="assistant-schedule"
              className={selectClass}
              value={scheduleId}
              onChange={(event) => {
                setScheduleId(event.target.value);
                setMessages([]);
                setErrorCode(null);
                setAppliedKeys(new Set());
                counterRef.current += 1;
              }}
              disabled={!aiConfigured}
            >
              {schedules.map((schedule) => (
                <option key={schedule.id} value={schedule.id}>
                  {schedule.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-3" aria-live="polite">
            {messages.length === 0 ? (
              <div className="rounded-xl border border-dashed p-5 text-center">
                <Bot className="mx-auto size-8 text-muted-foreground" />
                <p className="mt-2 font-medium">{t('emptyTitle')}</p>
                <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                  {t('emptyDescription')}
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {examples.map((example) => (
                    <Button
                      key={example.key}
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!aiConfigured}
                      onClick={() => send(example.text)}
                    >
                      {example.text}
                    </Button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((message, messageIndex) => (
                <div
                  key={`${message.role}-${messageIndex}`}
                  className={cn('flex', message.role === 'user' ? 'justify-end' : 'justify-start')}
                >
                  <div
                    className={cn(
                      'max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm shadow-sm sm:max-w-[75%]',
                      message.role === 'user'
                        ? 'bg-primary text-primary-foreground'
                        : 'border bg-muted/30',
                    )}
                  >
                    <p className="mb-1 flex items-center gap-1.5 text-[11px] font-medium opacity-80">
                      {message.role === 'user' ? (
                        <UserRound className="size-3.5" />
                      ) : (
                        <Bot className="size-3.5" />
                      )}
                    </p>
                    <p className="whitespace-pre-wrap" dir="auto">
                      {message.content}
                    </p>

                    {message.toolCallsUsed && message.toolCallsUsed.length > 0 ? (
                      <p className="mt-2 flex flex-wrap items-center gap-1 text-[11px] opacity-80">
                        {t('toolsUsed')}:
                        {message.toolCallsUsed.map((tool, toolIndex) => (
                          <Badge
                            key={`${tool}-${toolIndex}`}
                            variant="outline"
                            className="text-[10px]"
                          >
                            {t.has(`tools.${tool}` as never) ? t(`tools.${tool}` as never) : tool}
                          </Badge>
                        ))}
                      </p>
                    ) : null}

                    {message.proposals && message.proposals.length > 0 ? (
                      <ul className="mt-3 space-y-2">
                        {message.proposals.map((proposal, proposalIndex) => {
                          const key = proposalKey(messageIndex, proposalIndex);
                          const applied = appliedKeys.has(key);
                          return (
                            <li
                              key={key}
                              className="rounded-lg border bg-background p-2.5 text-foreground"
                            >
                              <p className="flex flex-wrap items-center gap-1.5 text-xs font-medium">
                                {t('proposalTitle')}
                                {proposal.valid ? (
                                  <Badge variant="success">{t('validBadge')}</Badge>
                                ) : (
                                  <Badge variant="destructive">{t('invalidBadge')}</Badge>
                                )}
                                {applied ? <Badge>{t('appliedBadge')}</Badge> : null}
                              </p>
                              <p className="mt-1 text-xs text-muted-foreground" dir="auto">
                                <span dir="auto">{proposal.sessionLabel}</span>
                                {' · '}
                                {proposal.slotLabel}
                                {proposal.roomLabel ? ` · ${proposal.roomLabel}` : ''}
                              </p>
                              <p className="mt-1 text-xs" dir="auto">
                                {proposal.reason}
                              </p>
                              {!proposal.valid && proposal.issues.length > 0 ? (
                                <ul className="mt-1 list-inside list-disc text-xs text-destructive">
                                  {proposal.issues.map((code) => (
                                    <li key={code}>
                                      {tEditor.has(`conflicts.${code}` as never)
                                        ? tEditor(`conflicts.${code}` as never)
                                        : code}
                                    </li>
                                  ))}
                                </ul>
                              ) : null}
                              {canEdit && proposal.valid && !applied ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  className="mt-2"
                                  disabled={applyingKey !== null}
                                  onClick={() =>
                                    applyProposal(messageIndex, proposalIndex, proposal)
                                  }
                                >
                                  {applyingKey === key ? (
                                    <Loader2 className="me-1.5 size-3.5 animate-spin" />
                                  ) : null}
                                  {applyingKey === key ? tAi('applying') : tAi('apply')}
                                </Button>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    ) : null}
                  </div>
                </div>
              ))
            )}
            {sending ? (
              <div className="flex justify-start" aria-busy="true">
                <div className="w-56 space-y-2 rounded-2xl border bg-muted/30 px-3.5 py-2.5">
                  <Skeleton className="h-3 w-full" />
                  <Skeleton className="h-3 w-2/3" />
                  <p className="text-xs text-muted-foreground">{t('sending')}</p>
                </div>
              </div>
            ) : null}
          </div>

          {errorCode ? (
            <div
              className="flex items-start justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm"
              role="alert"
            >
              <p className="flex items-center gap-2">
                <TriangleAlert className="size-4 shrink-0 text-destructive" />
                {aiError(errorCode, retryAfterSeconds)}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
                  if (lastUser) send(lastUser.content);
                }}
                disabled={!aiConfigured}
              >
                {common('retry')}
              </Button>
            </div>
          ) : null}

          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              send(input);
            }}
          >
            <Label htmlFor="assistant-input">{t('inputLabel')}</Label>
            <div className="flex items-end gap-2">
              <Textarea
                id="assistant-input"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder={t('placeholder')}
                rows={2}
                disabled={!aiConfigured}
                dir="auto"
                className="flex-1"
              />
              <Button
                type="submit"
                disabled={!aiConfigured || sending || input.trim().length === 0}
              >
                <Send className="me-1.5 size-4 rtl:-scale-x-100" />
                {t('send')}
              </Button>
            </div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground" aria-live="polite">
                {applyingKey ? tAi('applying') : ''}
              </p>
              {messages.length > 0 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setMessages([]);
                    setErrorCode(null);
                    setAppliedKeys(new Set());
                  }}
                >
                  <Trash2 className="me-1.5 size-3.5" />
                  {t('clearChat')}
                </Button>
              ) : null}
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
