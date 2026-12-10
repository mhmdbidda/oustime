import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { CalendarRange, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/empty-state';
import { RetryButton } from '@/components/retry-button';
import { SupabaseNotice } from '@/components/supabase-notice';
import { VersionsPanel } from '@/components/schedule/versions-panel';
import { Link } from '@/i18n/navigation';
import { requireSession } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { canEditData } from '@/lib/permissions';
import { absoluteUrl } from '@/lib/env';
import { getScheduleVersions } from '@/lib/supabase/queries/schedule-editor';
import { localePath } from '@/lib/locale';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Versions' });
  return { title: t('title') };
}

export default async function ScheduleVersionsPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('Versions');
  const schedulesT = await getTranslations('Schedules');
  const common = await getTranslations('Common');

  if (!env.isSupabaseConfigured) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <SupabaseNotice />
        <EmptyState icon={CalendarRange} title={t('title')} description={t('loadError')} />
      </div>
    );
  }

  const context = await requireSession(locale, { returnPath: `/schedules/${id}/versions` });
  if (!context.active || !context.role) {
    redirect(localePath(locale, '/onboarding'));
  }

  const result = await getScheduleVersions(context.active.organization.id, id);
  if (result.status === 'not_found') {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <EmptyState
          icon={CalendarRange}
          titleAs="h1"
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
          <h1 className="text-xl font-semibold">{t('errorTitle')}</h1>
          <p className="text-sm text-muted-foreground">{t('loadError')}</p>
        </div>
        <RetryButton label={common('retry')} />
      </div>
    );
  }

  const shareUrls: Record<string, string | null> = {};
  for (const version of result.data.versions) {
    shareUrls[version.id] = version.share_token
      ? absoluteUrl(`/${locale}/share/${version.share_token}`)
      : null;
  }

  return (
    <VersionsPanel
      schedule={result.data.schedule}
      versions={result.data.versions}
      shareUrls={shareUrls}
      canEdit={canEditData(context.role)}
    />
  );
}
