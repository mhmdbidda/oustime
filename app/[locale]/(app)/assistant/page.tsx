import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { ShieldAlert, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/empty-state';
import { RetryButton } from '@/components/retry-button';
import { SupabaseNotice } from '@/components/supabase-notice';
import { AssistantChat, type AssistantScheduleOption } from '@/components/ai/assistant-chat';
import { Link } from '@/i18n/navigation';
import { isAiConfigured } from '@/lib/ai/config';
import { requireSession } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { canEditData } from '@/lib/permissions';
import { listSchedules } from '@/lib/supabase/queries/generation';
import { localePath } from '@/lib/locale';
import { formatDate } from '@/lib/utils';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Ai.assistant' });
  return { title: t('title') };
}

export default async function AssistantPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('Ai.assistant');
  const tSchedules = await getTranslations('Schedules');
  const common = await getTranslations('Common');

  if (!env.isSupabaseConfigured) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <SupabaseNotice />
        <EmptyState icon={Sparkles} title={t('title')} description={t('description')} />
      </div>
    );
  }

  const context = await requireSession(locale, { returnPath: '/assistant' });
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
          <h1 className="text-xl font-semibold">{t('title')}</h1>
          <p className="text-sm text-muted-foreground">{tSchedules('loadError')}</p>
        </div>
        <RetryButton label={common('retry')} />
        <Button variant="outline" asChild>
          <Link href="/schedules">{tSchedules('title')}</Link>
        </Button>
      </div>
    );
  }

  const schedules: AssistantScheduleOption[] = result.schedules.map((schedule) => ({
    id: schedule.id,
    label: `${schedule.name} · ${tSchedules(`modes.${schedule.mode}` as never)} · v${schedule.version} · ${formatDate(schedule.created_at, locale, { dateStyle: 'medium' })}`,
  }));

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('description')}</p>
      </div>
      <AssistantChat
        schedules={schedules}
        aiConfigured={isAiConfigured()}
        canEdit={canEditData(context.role)}
      />
    </div>
  );
}
