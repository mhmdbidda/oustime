import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { CalendarRange, Network, ShieldAlert } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/empty-state';
import { RetryButton } from '@/components/retry-button';
import { SupabaseNotice } from '@/components/supabase-notice';
import { ExportToolbar } from '@/components/schedule/export-toolbar';
import { OrgBrand } from '@/components/org-brand';
import { ScheduleExplainButton } from '@/components/schedule/explain-panel';
import { AdvisorPanel } from '@/components/ai/advisor-panel';
import { ExamCalendar, ScheduleGrid } from '@/components/schedule/schedule-grid';
import { Link } from '@/i18n/navigation';
import { requireSession } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { canEditData } from '@/lib/permissions';
import { getScheduleDetail } from '@/lib/supabase/queries/generation';
import {
  filterEntriesForView,
  isScheduleViewKind,
  resolveFocus,
  type ScheduleViewKind,
} from '@/lib/schedule/views';
import { localePath } from '@/lib/locale';
import { formatDate } from '@/lib/utils';
import type { ExportContext, ExportEntry } from '@/lib/generation/exports';
import type { SessionKind } from '@/lib/scheduler/types';
import type { Locale } from '@/i18n/routing';

const selectClass =
  'flex h-10 w-full items-center rounded-lg border border-input bg-background px-3 py-2 text-sm shadow-sm ring-offset-background transition-colors hover:border-teal-300 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:border-teal-700';

const SESSION_KINDS: readonly SessionKind[] = ['lecture', 'lab', 'section', 'exam'];

function referenceDateToday(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Schedules' });
  return { title: t('title') };
}

export default async function ScheduleDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ view?: string; focus?: string }>;
}) {
  const { locale, id } = await params;
  const query = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations('Schedules');
  const tGraph = await getTranslations('ConflictGraph');
  const tExports = await getTranslations('Exports');
  const common = await getTranslations('Common');
  const daysT = await getTranslations('Days');

  if (!env.isSupabaseConfigured) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <SupabaseNotice />
        <EmptyState icon={CalendarRange} title={t('title')} description={t('loadError')} />
      </div>
    );
  }

  const context = await requireSession(locale, { returnPath: `/schedules/${id}` });
  if (!context.active || !context.role) {
    redirect(localePath(locale, '/onboarding'));
  }

  const weekdayKeys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
  const result = await getScheduleDetail(context.active.organization.id, id, locale as Locale, {
    weekdayName: (day) => daysT(weekdayKeys[day] ?? 'sun'),
    periodLabel: (period) => t('periodLabel', { period: period + 1 }),
    slotLabel: (period) => t('slotLabel', { period: period + 1 }),
  });

  if (result.status === 'not_found') {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <EmptyState
          icon={CalendarRange}
          title={t('notFoundTitle')}
          description={t('notFoundDescription')}
          action={
            <Button variant="outline" asChild>
              <Link href="/schedules">{t('backToSchedules')}</Link>
            </Button>
          }
        />
      </div>
    );
  }

  if (result.status === 'error') {
    return (
      <div className="surface mx-auto flex max-w-xl flex-col items-center gap-4 px-6 py-12 text-center">
        <div className="flex size-12 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
          <ShieldAlert className="size-6" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-xl font-semibold">{t('errorTitle')}</h1>
          <p className="text-sm text-muted-foreground">{t('loadError')}</p>
        </div>
        <RetryButton label={common('retry')} />
      </div>
    );
  }

  const detail = result.detail;
  const schedule = detail.schedule;
  const isExam = schedule.mode === 'exam';

  const allowedViews: ScheduleViewKind[] = isExam
    ? ['exam', 'group', 'doctor', 'room', 'building']
    : ['group', 'doctor', 'room', 'building'];
  const requestedView: ScheduleViewKind =
    query.view && isScheduleViewKind(query.view) && allowedViews.includes(query.view)
      ? query.view
      : (allowedViews[0] ?? 'group');
  const options = detail.focusOptions[requestedView];
  const focusId = resolveFocus(detail.entries, requestedView, options, query.focus);
  const focusOption = options.find((option) => option.id === focusId);
  const visibleEntries = filterEntriesForView(detail.entries, requestedView, focusId);
  const kindLabels = Object.fromEntries(
    SESSION_KINDS.map((kind) => [kind, t(`kinds.${kind}`)]),
  ) as Record<SessionKind, string>;

  const exportEntries: ExportEntry[] = visibleEntries.map((entry) => ({
    sessionId: entry.sessionId,
    day: entry.day,
    period: entry.period,
    durationPeriods: entry.durationPeriods,
    dayLabel: detail.dayLabels[entry.day] ?? String(entry.day),
    periodLabel: detail.periodLabels[entry.period] ?? String(entry.period + 1),
    courseCode: entry.courseCode,
    courseName: entry.courseName,
    kindLabel: kindLabels[entry.kind],
    doctorName: entry.doctorName,
    roomLabel: entry.roomLabel,
    buildingLabel: entry.buildingLabel,
    groupsLabel: entry.groupsLabel,
  }));

  const viewLabel = t(`views.${requestedView}`);
  const fileBaseParts = [schedule.name, requestedView, focusOption?.label ?? '']
    .join(' ')
    .trim()
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  const exportContext: ExportContext = {
    title: schedule.name,
    subtitle: `${t(`modes.${schedule.mode}`)} · ${viewLabel}${focusOption ? ` · ${focusOption.label}` : ''}`,
    organization: {
      name:
        locale === 'ar' && context.active.organization.name_ar
          ? context.active.organization.name_ar
          : context.active.organization.name,
      logoUrl: context.active.organization.logo_url,
    },
    mode: schedule.mode,
    locale,
    periodLengthMinutes: detail.periodLengthMinutes,
    dayStartTime: detail.dayStartTime,
    examStartDate: detail.examStartDate,
    referenceDate: referenceDateToday(),
  };

  const runStats: Array<{ label: string; value: string }> = [
    ...(detail.run.score !== null
      ? [{ label: t('runScore'), value: detail.run.score.toFixed(3) }]
      : []),
    ...(detail.run.resolvedAlgorithm
      ? [{ label: t('runAlgorithm'), value: detail.run.resolvedAlgorithm }]
      : []),
    ...(detail.run.seed !== null ? [{ label: t('runSeed'), value: String(detail.run.seed) }] : []),
    ...(detail.run.runtimeMs !== null
      ? [{ label: t('runRuntime'), value: `${(detail.run.runtimeMs / 1000).toFixed(1)}s` }]
      : []),
    ...(detail.run.scheduledCount !== null
      ? [{ label: t('runScheduled'), value: String(detail.run.scheduledCount) }]
      : []),
    ...(detail.run.unscheduledCount !== null
      ? [{ label: t('runUnscheduled'), value: String(detail.run.unscheduledCount) }]
      : []),
    ...(detail.run.hardViolationCount !== null
      ? [{ label: t('runHardViolations'), value: String(detail.run.hardViolationCount) }]
      : []),
  ];

  return (
    <div className="space-y-6">
      <div className="hidden items-center justify-between border-b pb-4 print:flex">
        <OrgBrand
          organization={{
            name: context.active.organization.name,
            nameAr: context.active.organization.name_ar,
            logoUrl: context.active.organization.logo_url,
          }}
          locale={locale}
          size="lg"
        />
        <span className="text-sm text-muted-foreground" dir="auto">
          {schedule.name}
        </span>
      </div>

      <div className="space-y-3">
        <Button variant="ghost" size="sm" className="-ms-2 print:hidden" asChild>
          <Link href="/schedules">{t('backToSchedules')}</Link>
        </Button>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl" dir="auto">
              {schedule.name}
            </h1>
            <p className="text-sm text-muted-foreground">
              {t(`modes.${schedule.mode}`)} · {t('version', { version: schedule.version })} ·{' '}
              {t('created', {
                date: formatDate(schedule.created_at, locale, { dateStyle: 'medium' }),
              })}{' '}
              · {t('entriesCount', { count: detail.entries.length })}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Badge
              variant={
                schedule.status === 'published'
                  ? 'success'
                  : schedule.status === 'draft'
                    ? 'secondary'
                    : 'outline'
              }
            >
              {t(`status.${schedule.status}`)}
            </Badge>
            <Button variant="outline" size="sm" asChild>
              <Link href={`/schedules/${schedule.id}/versions`}>{t('versions')}</Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href={`/schedules/${schedule.id}/graph`}>
                <Network className="me-1.5 size-4" />
                {tGraph('title')}
              </Link>
            </Button>
            {canEditData(context.role) ? (
              <Button size="sm" asChild>
                <Link href={`/schedules/${schedule.id}/edit`}>{t('edit')}</Link>
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      <form
        method="get"
        action={localePath(locale, `/schedules/${schedule.id}`)}
        className="grid gap-3 rounded-xl border bg-background p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end print:hidden"
      >
        <div className="space-y-1.5">
          <label htmlFor="schedule-view" className="text-sm font-medium">
            {t('viewForLabel')}
          </label>
          <select
            id="schedule-view"
            name="view"
            className={selectClass}
            defaultValue={requestedView}
          >
            {allowedViews.map((view) => (
              <option key={view} value={view}>
                {t(`views.${view}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="schedule-focus" className="text-sm font-medium">
            {t('focusLabel')}
          </label>
          <select
            id="schedule-focus"
            name="focus"
            className={selectClass}
            defaultValue={focusId ?? ''}
          >
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit">{t('apply')}</Button>
      </form>

      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <span className="text-sm font-medium">{t('legendTitle')}</span>
        {SESSION_KINDS.map((kind) => (
          <Badge key={kind} variant="outline" className="gap-1.5">
            <span
              aria-hidden
              className={
                kind === 'lecture'
                  ? 'size-2.5 rounded-full bg-teal-600 print:bg-teal-700'
                  : kind === 'lab'
                    ? 'size-2.5 rounded-full bg-gold-500'
                    : kind === 'section'
                      ? 'size-2.5 rounded-full bg-teal-400'
                      : 'size-2.5 rounded-full bg-rose-500'
              }
            />
            {kindLabels[kind]}
          </Badge>
        ))}
        <span className="ms-auto hidden text-xs text-muted-foreground lg:block">
          {t('printHint')}
        </span>
      </div>

      {visibleEntries.length === 0 ? (
        <EmptyState
          icon={CalendarRange}
          illustration="calendar"
          title={t('emptyViewTitle')}
          description={t('emptyViewDescription')}
        />
      ) : requestedView === 'exam' ? (
        <ExamCalendar
          entries={visibleEntries}
          days={detail.days}
          dayLabels={detail.dayLabels}
          periodLabels={detail.periodLabels}
          kindLabels={kindLabels}
          explainScheduleId={schedule.id}
        />
      ) : (
        <ScheduleGrid
          entries={visibleEntries}
          days={detail.days}
          dayLabels={detail.dayLabels}
          periodsPerDay={detail.periodsPerDay}
          periodLabels={detail.periodLabels}
          view={requestedView}
          kindLabels={kindLabels}
          explainScheduleId={schedule.id}
        />
      )}

      <ExportToolbar
        entries={exportEntries}
        unscheduled={detail.unscheduled.map((entry) => ({
          label: entry.label,
          reasonCodes: entry.reasons,
        }))}
        context={exportContext}
        fileBase={fileBaseParts || `schedule-${schedule.id.slice(0, 8)}`}
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="print:hidden">
          <CardHeader>
            <CardTitle>{t('runSummaryTitle')}</CardTitle>
            <CardDescription>{t('runSummaryDescription')}</CardDescription>
          </CardHeader>
          <CardContent>
            {runStats.length === 0 ? (
              <EmptyState
                icon={CalendarRange}
                title={t('noRunTitle')}
                description={t('noRunDescription')}
                className="border-0 bg-muted/30 py-8"
              />
            ) : (
              <dl className="grid grid-cols-2 gap-3">
                {runStats.map((stat) => (
                  <div key={stat.label} className="rounded-lg border bg-muted/20 p-3">
                    <dt className="text-xs text-muted-foreground">{stat.label}</dt>
                    <dd
                      className="mt-1 truncate text-base font-semibold tabular-nums"
                      title={stat.value}
                      dir="auto"
                    >
                      {stat.value}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </CardContent>
        </Card>

        <Card className="print:hidden">
          <CardHeader>
            <CardTitle>
              {t('unscheduledTitle')}
              {detail.unscheduled.length > 0 ? (
                <Badge variant="destructive" className="ms-2">
                  {detail.unscheduled.length}
                </Badge>
              ) : null}
            </CardTitle>
            <CardDescription>{t('unscheduledDescription')}</CardDescription>
          </CardHeader>
          <CardContent>
            {detail.unscheduled.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('noRunDescription')}</p>
            ) : (
              <ul className="max-h-72 divide-y overflow-auto">
                {detail.unscheduled.map((entry) => (
                  <li
                    key={entry.sessionId}
                    className="flex flex-col gap-1.5 py-2.5 first:pt-0 last:pb-0"
                  >
                    <span className="flex items-start justify-between gap-2">
                      <span className="text-sm font-medium" dir="auto">
                        {entry.label}
                      </span>
                      <ScheduleExplainButton
                        scheduleId={schedule.id}
                        sessionId={entry.sessionId}
                        sessionLabel={entry.label}
                      />
                    </span>
                    <span className="flex flex-wrap gap-1">
                      {entry.reasons.map((reason) => {
                        const key = `reasons.${reason}` as Parameters<typeof t>[0];
                        return (
                          <Badge key={reason} variant="destructive">
                            {t.has(key) ? t(key) : reason}
                          </Badge>
                        );
                      })}
                    </span>
                    <AdvisorPanel
                      scheduleId={schedule.id}
                      sessionId={entry.sessionId}
                      sessionLabel={entry.label}
                      canEdit={canEditData(context.role)}
                    />
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-muted-foreground">{tExports('description')}</p>
          </CardContent>
        </Card>
      </div>

      <p className="hidden text-sm text-foreground print:block" dir="auto">
        {schedule.name} · {exportContext.subtitle}
      </p>
    </div>
  );
}
