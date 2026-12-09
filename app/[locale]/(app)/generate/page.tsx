import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Database } from 'lucide-react';
import { EmptyState } from '@/components/empty-state';
import { GeneratorPanel } from '@/components/generation/generator-panel';
import { SupabaseNotice } from '@/components/supabase-notice';
import { requireSession } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { canEditData } from '@/lib/permissions';
import { localePath } from '@/lib/locale';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Generate' });
  return { title: t('title') };
}

export default async function GeneratePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('Generate');

  if (!env.isSupabaseConfigured) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <SupabaseNotice />
        <EmptyState icon={Database} title={t('title')} description={t('loadError')} />
      </div>
    );
  }

  const context = await requireSession(locale, { returnPath: '/generate' });
  if (!context.active || !context.role) {
    redirect(localePath(locale, '/onboarding'));
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('description')}</p>
      </div>
      <GeneratorPanel canEdit={canEditData(context.role)} />
    </div>
  );
}
