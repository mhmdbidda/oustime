'use client';

import { useEffect } from 'react';
import { NextIntlClientProvider, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import arMessages from '@/messages/ar.json';
import enMessages from '@/messages/en.json';

function GlobalErrorContent({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations('Errors');

  useEffect(() => {
    console.error('Global application error', error.digest ?? error.name);
  }, [error]);

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-16">
      <div className="w-full max-w-md space-y-5 text-center">
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
          <span aria-hidden="true" className="text-2xl font-bold">
            !
          </span>
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">{t('title')}</h1>
          <p className="text-sm text-muted-foreground">{t('description')}</p>
        </div>
        {error.digest ? (
          <p className="text-xs text-muted-foreground">{t('reference', { id: error.digest })}</p>
        ) : null}
        <Button type="button" onClick={reset}>
          {t('retry')}
        </Button>
      </div>
    </main>
  );
}

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const locale =
    typeof window !== 'undefined' && window.location.pathname.split('/')[1] === 'ar' ? 'ar' : 'en';
  const dir = locale === 'ar' ? 'rtl' : 'ltr';
  const messages = locale === 'ar' ? arMessages : enMessages;

  return (
    <html lang={locale} dir={dir}>
      <body style={{ fontFamily: 'system-ui, sans-serif', margin: 0 }}>
        <NextIntlClientProvider locale={locale} messages={messages}>
          <GlobalErrorContent error={error} reset={reset} />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
