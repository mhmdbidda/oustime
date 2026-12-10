import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { ShieldAlert, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/empty-state';
import { RetryButton } from '@/components/retry-button';
import { SupabaseNotice } from '@/components/supabase-notice';
import { ConstraintsManager } from '@/components/constraints/constraints-manager';
import { Link } from '@/i18n/navigation';
import { isAiConfigured } from '@/lib/ai/config';
import { requireSession } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { canEditData } from '@/lib/permissions';
import { getConstraintEditorData } from '@/lib/supabase/queries/constraints';
import { localePath } from '@/lib/locale';
import type { Locale } from '@/i18n/routing';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Constraints' });
  return { title: t('title') };
}

export default async function ConstraintsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('Constraints');
  const common = await getTranslations('Common');

  if (!env.isSupabaseConfigured) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <SupabaseNotice />
        <EmptyState icon={SlidersHorizontal} title={t('title')} description={t('loadError')} />
      </div>
    );
  }

  const context = await requireSession(locale, { returnPath: '/constraints' });
  if (!context.active || !context.role) {
    redirect(localePath(locale, '/onboarding'));
  }

  const result = await getConstraintEditorData(context.active.organization.id, locale as Locale);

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
        <Button variant="outline" asChild>
          <Link href="/data">{t('backToData')}</Link>
        </Button>
      </div>
    );
  }

  return (
    <ConstraintsManager
      data={result.data}
      canEdit={canEditData(context.role)}
      aiConfigured={isAiConfigured()}
    />
  );
}
