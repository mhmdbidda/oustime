'use client';

import { useState, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  BarChart3,
  CalendarDays,
  Copy,
  Eye,
  GitCompareArrows,
  History,
  RotateCcw,
  Send,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import { Link, useRouter } from '@/i18n/navigation';
import { createScheduleVersionAction, publishScheduleAction } from '@/lib/actions/schedule-editor';
import { ListShowMoreToggle, useListWindow } from '@/components/paged-list';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { CopyButton } from '@/components/copy-button';
import { formatDate } from '@/lib/utils';
import type { Schedule } from '@/types/database';
import type { Locale } from '@/i18n/routing';

interface VersionsPanelProps {
  schedule: Schedule;
  versions: Schedule[];
  shareUrls: Record<string, string | null>;
  canEdit: boolean;
}

export function VersionsPanel({ schedule, versions, shareUrls, canEdit }: VersionsPanelProps) {
  const t = useTranslations('Versions');
  const common = useTranslations('Common');
  const statusT = useTranslations('Schedules.status');
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<Schedule | null>(null);
  const [publishTarget, setPublishTarget] = useState<Schedule | null>(null);

  const versionsWindow = useListWindow(versions);
  const current = versions.find((version) => version.id === schedule.id) ?? schedule;
  const previousVersion = versions.find((version) => version.version < current.version);
  const defaultFrom = previousVersion?.id ?? versions[1]?.id ?? current.id;

  function createVersion(): void {
    if (pending) return;
    startTransition(async () => {
      const result = await createScheduleVersionAction({
        scheduleId: schedule.id,
        locale,
      });
      if (!result.ok) {
        toast.error(t('actionFailed'));
        return;
      }
      toast.success(t('versionSaved'));
      router.push(`/schedules/${result.scheduleId}/versions`);
      router.refresh();
    });
  }

  function restore(version: Schedule): void {
    setRestoreTarget(null);
    if (pending) return;
    setPendingId(version.id);
    startTransition(async () => {
      const result = await createScheduleVersionAction({
        scheduleId: version.id,
        locale,
      });
      setPendingId(null);
      if (!result.ok) {
        toast.error(t('actionFailed'));
        return;
      }
      toast.success(t('restored'));
      router.push(`/schedules/${result.scheduleId}/versions`);
      router.refresh();
    });
  }

  function confirmTogglePublish(): void {
    const version = publishTarget;
    setPublishTarget(null);
    if (version) togglePublish(version);
  }

  function togglePublish(version: Schedule): void {
    if (pending) return;
    setPendingId(version.id);
    startTransition(async () => {
      const publish = version.status !== 'published';
      const result = await publishScheduleAction({
        scheduleId: version.id,
        locale,
        publish,
      });
      setPendingId(null);
      if (!result.ok) {
        toast.error(t('actionFailed'));
        return;
      }
      toast.success(publish ? t('published') : t('unpublished'));
      router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <Button variant="ghost" size="sm" className="-ms-2" asChild>
          <Link href={`/schedules/${schedule.id}`}>{t('backToSchedule')}</Link>
        </Button>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('title')}</h1>
            <p className="max-w-3xl text-sm text-muted-foreground" dir="auto">
              {t('description', { name: schedule.name })}
            </p>
          </div>
          {canEdit ? (
            <Button onClick={createVersion} disabled={pending}>
              <Sparkles className="me-1.5 size-4" />
              {t('saveNewVersion')}
            </Button>
          ) : null}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <GitCompareArrows className="size-4" />
            {t('compareTitle')}
          </CardTitle>
          <CardDescription>{t('compareDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            method="get"
            action={`/${locale}/schedules/${schedule.id}/versions/compare`}
            className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
          >
            <div className="space-y-1.5">
              <label htmlFor="compare-from" className="text-sm font-medium">
                {t('fromVersion')}
              </label>
              <select
                id="compare-from"
                name="from"
                defaultValue={defaultFrom}
                className="flex h-10 w-full items-center rounded-lg border border-input transition-colors hover:border-teal-300 dark:hover:border-teal-700 bg-background px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {versions.map((version) => (
                  <option key={version.id} value={version.id}>
                    {t('versionOption', {
                      version: version.version,
                      date: formatDate(version.created_at, locale, { dateStyle: 'medium' }),
                    })}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="compare-to" className="text-sm font-medium">
                {t('toVersion')}
              </label>
              <select
                id="compare-to"
                name="to"
                defaultValue={current.id}
                className="flex h-10 w-full items-center rounded-lg border border-input transition-colors hover:border-teal-300 dark:hover:border-teal-700 bg-background px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {versions.map((version) => (
                  <option key={version.id} value={version.id}>
                    {t('versionOption', {
                      version: version.version,
                      date: formatDate(version.created_at, locale, { dateStyle: 'medium' }),
                    })}
                  </option>
                ))}
              </select>
            </div>
            <Button type="submit" variant="outline">
              <BarChart3 className="me-1.5 size-4" />
              {t('compare')}
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="space-y-3">
        {versionsWindow.visible.map((version) => {
          const isCurrent = version.id === schedule.id;
          const shareUrl = shareUrls[version.id] ?? null;
          const isPublished = version.status === 'published';
          return (
            <div
              key={version.id}
              className={
                isCurrent
                  ? 'rounded-2xl border border-gold-500/50 bg-background p-4 shadow-[inset_3px_0_0_hsl(var(--gold))] [border-inline-start-width:3px] shadow-soft'
                  : 'rounded-2xl border bg-background p-4 shadow-soft'
              }
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <History className="size-4 text-muted-foreground" />
                    <span className="font-semibold">
                      {t('versionLabel', { version: version.version })}
                    </span>
                    <Badge
                      variant={
                        isPublished
                          ? 'success'
                          : version.status === 'draft'
                            ? 'secondary'
                            : 'outline'
                      }
                    >
                      {statusT(version.status)}
                    </Badge>
                    {isCurrent ? <Badge variant="gold">{t('current')}</Badge> : null}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {formatDate(version.created_at, locale, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                    {isPublished && version.published_at
                      ? ` · ${t('publishedAt', {
                          date: formatDate(version.published_at, locale, { dateStyle: 'medium' }),
                        })}`
                      : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" size="sm" asChild>
                    <Link href={`/schedules/${version.id}`}>
                      <Eye className="me-1.5 size-4" />
                      {t('open')}
                    </Link>
                  </Button>
                  {canEdit ? (
                    <>
                      <Button variant="outline" size="sm" asChild>
                        <Link href={`/schedules/${version.id}/edit`}>
                          <CalendarDays className="me-1.5 size-4" />
                          {t('edit')}
                        </Link>
                      </Button>
                      {!isCurrent ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setRestoreTarget(version)}
                          disabled={pending}
                        >
                          <RotateCcw className="me-1.5 size-4" />
                          {pendingId === version.id ? t('restoring') : t('restore')}
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant={isPublished ? 'outline' : 'default'}
                        onClick={() => setPublishTarget(version)}
                        disabled={pending}
                      >
                        <Send className="me-1.5 size-4" />
                        {isPublished ? t('unpublish') : t('publish')}
                      </Button>
                    </>
                  ) : null}
                </div>
              </div>

              {isPublished && shareUrl ? (
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border bg-muted/30 p-2.5">
                  <span className="text-xs font-medium text-muted-foreground">
                    {t('shareLink')}
                  </span>
                  <code
                    className="min-w-0 flex-1 truncate rounded bg-background px-2 py-1 text-xs"
                    dir="ltr"
                  >
                    {shareUrl}
                  </code>
                  <CopyButton
                    value={shareUrl}
                    label={common('copyLink')}
                    copiedMessage={common('copied')}
                    size="sm"
                  />
                  <Button variant="ghost" size="sm" asChild>
                    <a href={shareUrl} target="_blank" rel="noreferrer">
                      <Copy className="me-1.5 size-4" />
                      {t('openPublic')}
                    </a>
                  </Button>
                </div>
              ) : null}
            </div>
          );
        })}
        {versionsWindow.hasMore ? (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs text-muted-foreground" aria-live="polite">
              {t('listShowing', {
                shown: versionsWindow.visible.length,
                total: versionsWindow.total,
              })}
            </span>
            <ListShowMoreToggle
              expanded={versionsWindow.expanded}
              onToggle={() => versionsWindow.setExpanded((value) => !value)}
              showMoreLabel={t('showMore')}
              showLessLabel={t('showLess')}
            />
          </div>
        ) : null}
      </div>

      <ConfirmDialog
        open={publishTarget !== null}
        onOpenChange={(next) => {
          if (!next) setPublishTarget(null);
        }}
        title={publishTarget?.status === 'published' ? t('unpublishTitle') : t('publishTitle')}
        description={
          publishTarget?.status === 'published'
            ? t('unpublishDescription', { name: publishTarget.name })
            : t('publishDescription', { name: publishTarget?.name ?? '' })
        }
        confirmLabel={publishTarget?.status === 'published' ? t('unpublish') : t('publish')}
        pending={pending}
        onConfirm={confirmTogglePublish}
      />

      <AlertDialog
        open={restoreTarget !== null}
        onOpenChange={(next) => {
          if (!next) setRestoreTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('restoreTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('restoreDescription', { version: restoreTarget?.version ?? '' })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{common('cancel')}</AlertDialogCancel>
            <Button onClick={() => restoreTarget && restore(restoreTarget)} disabled={pending}>
              <RotateCcw className="me-1.5 size-4" />
              {t('restore')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
