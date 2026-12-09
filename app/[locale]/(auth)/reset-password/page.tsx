import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { KeyRound } from 'lucide-react';
import { ResetPasswordForm } from '@/components/auth/reset-password-form';
import { SupabaseNotice } from '@/components/supabase-notice';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import { getSessionContext } from '@/lib/auth/session';
import { env } from '@/lib/env';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Auth.reset' });
  return { title: t('title') };
}

export default async function ResetPasswordPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('Auth.reset');
  const context = await getSessionContext();

  const canReset = !env.isSupabaseConfigured || Boolean(context);

  return (
    <div className="space-y-7">
      <div className="space-y-2 text-center">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('description')}</p>
      </div>

      {!env.isSupabaseConfigured ? <SupabaseNotice /> : null}

      {canReset ? (
        <ResetPasswordForm />
      ) : (
        <div className="space-y-5 rounded-xl border bg-card p-6 text-center shadow-soft">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-warning/10 text-warning">
            <KeyRound className="size-6" />
          </div>
          <div className="space-y-2">
            <h2 className="text-lg font-semibold">{t('invalidTitle')}</h2>
            <p className="text-sm text-muted-foreground">{t('invalidDescription')}</p>
          </div>
          <Button variant="outline" className="w-full" asChild>
            <Link href="/forgot-password">{t('requestNew')}</Link>
          </Button>
        </div>
      )}
    </div>
  );
}
