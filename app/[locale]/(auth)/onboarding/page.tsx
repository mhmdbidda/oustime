import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Building2 } from 'lucide-react';
import { OnboardingForm } from '@/components/auth/onboarding-form';
import { SupabaseNotice } from '@/components/supabase-notice';
import { getSessionContext } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { localePath } from '@/lib/locale';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Auth.onboarding' });
  return { title: t('title') };
}

export default async function OnboardingPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('Auth.onboarding');

  if (!env.isSupabaseConfigured) {
    return (
      <div className="space-y-6">
        <SupabaseNotice />
      </div>
    );
  }

  const context = await getSessionContext();

  if (!context) {
    redirect(
      localePath(locale, `/login?next=${encodeURIComponent(localePath(locale, '/onboarding'))}`),
    );
  }

  if (context.active) {
    redirect(localePath(locale, '/dashboard'));
  }

  const defaultName =
    context.profile?.full_name ??
    (typeof context.user.user_metadata['full_name'] === 'string'
      ? context.user.user_metadata['full_name']
      : '');

  return (
    <div className="space-y-7">
      <div className="space-y-2 text-center">
        <div className="mx-auto mb-3 flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Building2 className="size-5" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('description')}</p>
      </div>

      <OnboardingForm email={context.user.email ?? ''} defaultName={defaultName} />
    </div>
  );
}
