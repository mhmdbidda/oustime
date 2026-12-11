import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { CalendarRange, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/empty-state';
import { RetryButton } from '@/components/retry-button';
import { SupabaseNotice } from '@/components/supabase-notice';
import { ScheduleEditor } from '@/components/schedule/schedule-editor';
import { Link } from '@/i18n/navigation';
import { requireSession } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { canEditData } from '@/lib/permissions';
import { getScheduleEditorData } from '@/lib/supabase/queries/schedule-editor';
import { localePath } from '@/lib/locale';
import type { Locale } from '@/i18n/routing';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'ScheduleEditor' });
  return { title: t('title') };
}

export default async function ScheduleEditPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('ScheduleEditor');
  const schedulesT = await getTranslations('Schedules');
  const common = await getTranslations('Common');
  const daysT = await getTranslations('Days');

  if (!env.isSupabaseConfigured) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 px-4 pt-8">
        <SupabaseNotice />
        <EmptyState icon={CalendarRange} title={t('title')} description={t('loadError')} />
      </div>
    );
  }

  const context = await requireSession(locale, { returnPath: `/schedules/${id}/edit` });
  if (!context.active || !context.role) {
    redirect(localePath(locale, '/onboarding'));
  }

  if (!canEditData(context.role)) {
    redirect(localePath(locale, `/schedules/${id}`));
  }

  const weekdayKeys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
  const result = await getScheduleEditorData(
    context.active.organization.id,
    id,
    locale as Locale,
    {
      weekdayName: (day) => daysT(weekdayKeys[day] ?? 'sun'),
      periodLabel: (period) => schedulesT('periodLabel', { period: period + 1 }),
    },
  );

  if (result.status === 'not_found') {
    return (
      <div className="mx-auto max-w-2xl space-y-4 px-4 pt-8">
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
      <div className="surface mx-auto mt-8 flex max-w-xl flex-col items-center gap-4 px-6 py-12 text-center">
        <div className="flex size-12 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
          <ShieldAlert className="size-6" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-xl font-semibold">{t('errorTitle')}</h1>
          <p className="text-sm text-muted-foreground">{t('loadError')}</p>
        </div>
        <RetryButton label={common('retry')} />
        <Button variant="outline" asChild>
          <Link href={`/schedules/${id}`}>{schedulesT('backToSchedules')}</Link>
        </Button>
      </div>
    );
  }

  return <ScheduleEditor data={result.data} canEdit />;
}
