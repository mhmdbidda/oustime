import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { BarChart3 } from 'lucide-react';
import { BenchmarkPanel } from '@/components/benchmark/benchmark-panel';
import { EmptyState } from '@/components/empty-state';
import { SupabaseNotice } from '@/components/supabase-notice';
import { requireSession } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { localePath } from '@/lib/locale';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Benchmark' });
  return { title: t('title') };
}

export default async function BenchmarkPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('Benchmark');

  if (!env.isSupabaseConfigured) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <SupabaseNotice />
        <EmptyState icon={BarChart3} title={t('title')} description={t('loadError')} />
      </div>
    );
  }

  const context = await requireSession(locale, { returnPath: '/benchmark' });
  if (!context.active || !context.role) {
    redirect(localePath(locale, '/onboarding'));
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight sm:text-3xl">
          <BarChart3 className="size-7 text-primary" aria-hidden />
          {t('title')}
        </h1>
        <p className="text-sm text-muted-foreground">{t('description')}</p>
      </div>
      <BenchmarkPanel />
    </div>
  );
}
