import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ArrowRight, CalendarRange, Database, ShieldAlert } from 'lucide-react';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/empty-state';
import { RetryButton } from '@/components/retry-button';
import { SupabaseNotice } from '@/components/supabase-notice';
import { Link } from '@/i18n/navigation';
import { requireSession } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { listSchedules } from '@/lib/supabase/queries/generation';
import { localePath } from '@/lib/locale';
import { formatDate } from '@/lib/utils';
import type { Schedule } from '@/types/database';

const statusVariant: Record<Schedule['status'], BadgeProps['variant']> = {
  draft: 'secondary',
  published: 'success',
  archived: 'outline',
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Schedules' });
  return { title: t('title') };
}

export default async function SchedulesPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('Schedules');
  const common = await getTranslations('Common');

  if (!env.isSupabaseConfigured) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <SupabaseNotice />
        <EmptyState icon={Database} title={t('title')} description={t('loadError')} />
      </div>
    );
  }

  const context = await requireSession(locale, { returnPath: '/schedules' });
  if (!context.active || !context.role) {
    redirect(localePath(locale, '/onboarding'));
  }

  const result = await listSchedules(context.active.organization.id);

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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('title')}</h1>
          <p className="text-sm text-muted-foreground">{t('description')}</p>
        </div>
        <Button asChild>
          <Link href="/generate">
            <CalendarRange className="size-4" />
            {t('generateCta')}
          </Link>
        </Button>
      </div>

      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold">{t('listTitle')}</h2>
          <p className="text-sm text-muted-foreground">{t('listDescription')}</p>
        </div>
        {result.schedules.length === 0 ? (
          <EmptyState
            icon={CalendarRange}
            title={t('emptyTitle')}
            description={t('emptyDescription')}
            action={
              <Button asChild>
                <Link href="/generate">{t('generateCta')}</Link>
              </Button>
            }
          />
        ) : (
          <ul className="divide-y rounded-xl border bg-background">
            {result.schedules.map((schedule) => (
              <li key={schedule.id}>
                <Link
                  href={`/schedules/${schedule.id}`}
                  className="group flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/40"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium" dir="auto">
                      {schedule.name}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {t(`modes.${schedule.mode}`)} · {t('version', { version: schedule.version })} ·{' '}
                      {t('created', {
                        date: formatDate(schedule.created_at, locale, { dateStyle: 'medium' }),
                      })}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <Badge variant={statusVariant[schedule.status]}>
                      {t(`status.${schedule.status}`)}
                    </Badge>
                    <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
