import type { Metadata } from 'next';
import dynamic from 'next/dynamic';
import { redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ArrowLeft, CalendarRange, Network, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/empty-state';
import { RetryButton } from '@/components/retry-button';
import { SupabaseNotice } from '@/components/supabase-notice';
import { Skeleton } from '@/components/ui/skeleton';
import { Link } from '@/i18n/navigation';
import { requireSession } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { getConflictGraphData } from '@/lib/supabase/queries/graph';
import { localePath } from '@/lib/locale';
import type { Locale } from '@/i18n/routing';

const ConflictGraphVisualizer = dynamic(
  () =>
    import('@/components/schedule/conflict-graph-visualizer').then(
      (module) => module.ConflictGraphVisualizer,
    ),
  {
    loading: () => (
      <div aria-busy="true" className="space-y-3">
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-[min(620px,calc(100dvh-20rem))] min-h-[320px] w-full rounded-xl" />
      </div>
    ),
  },
);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'ConflictGraph' });
  return { title: t('title') };
}

export default async function ConflictGraphPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('ConflictGraph');
  const common = await getTranslations('Common');
  const schedulesT = await getTranslations('Schedules');
  const daysT = await getTranslations('Days');

  if (!env.isSupabaseConfigured) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <SupabaseNotice />
        <EmptyState icon={Network} title={t('title')} description={t('loadError')} />
      </div>
    );
  }

  const context = await requireSession(locale, {
    returnPath: `/schedules/${id}/graph`,
  });
  if (!context.active || !context.role) {
    redirect(localePath(locale, '/onboarding'));
  }

  const weekdayKeys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
  const result = await getConflictGraphData(context.active.organization.id, id, locale as Locale, {
    weekdayName: (day) => daysT(weekdayKeys[day] ?? 'sun'),
    periodLabel: (period) => schedulesT('periodLabel', { period: period + 1 }),
  });

  if (result.status === 'not_found') {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <EmptyState
          icon={CalendarRange}
          title={schedulesT('notFoundTitle')}
          description={schedulesT('notFoundDescription')}
          action={
            <Button variant="outline" asChild>
              <Link href="/schedules">{schedulesT('backToSchedules')}</Link>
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
          <h1 className="text-xl font-semibold">{t('title')}</h1>
          <p className="text-sm text-muted-foreground">{t('loadError')}</p>
        </div>
        <RetryButton label={common('retry')} />
      </div>
    );
  }

  const { data } = result;
  const { schedule, graph } = data;

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Button variant="ghost" size="sm" className="-ms-2" asChild>
          <Link href={`/schedules/${schedule.id}`}>
            <ArrowLeft className="me-1.5 size-4 rtl:rotate-180" />
            {t('backToSchedule')}
          </Link>
        </Button>
        <div className="space-y-1.5">
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight sm:text-3xl">
            <Network className="size-7 text-primary" aria-hidden />
            {t('title')}
          </h1>
          <p className="text-sm text-muted-foreground">
            <span dir="auto">{schedule.name}</span>
            {' · '}
            {t('description')}
          </p>
        </div>
      </div>

      {graph.nodes.length === 0 ? (
        <EmptyState
          icon={Network}
          title={t('emptyTitle')}
          description={t('emptyDescription')}
          action={
            <Button variant="outline" asChild>
              <Link href={`/schedules/${schedule.id}`}>{t('backToSchedule')}</Link>
            </Button>
          }
        />
      ) : (
        <ConflictGraphVisualizer
          scheduleId={schedule.id}
          graph={graph}
          dayLabels={data.dayLabels}
          periodLabels={data.periodLabels}
          groupOptions={data.groupOptions}
          doctorOptions={data.doctorOptions}
        />
      )}
    </div>
  );
}
