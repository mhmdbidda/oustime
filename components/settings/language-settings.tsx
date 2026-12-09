'use client';

import { useState, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { CheckCircle2, Languages } from 'lucide-react';
import { usePathname, useRouter } from '@/i18n/navigation';
import { locales, type Locale } from '@/i18n/routing';
import { setLocalePreferenceAction } from '@/lib/actions/settings';
import { useErrorMessage } from '@/lib/hooks/use-error-message';
import { cn } from '@/lib/utils';

export function LanguageSettings() {
  const locale = useLocale();
  const t = useTranslations('Settings.language');
  const router = useRouter();
  const pathname = usePathname();
  const errorMessage = useErrorMessage();
  const [pending, startTransition] = useTransition();
  const [pendingLocale, setPendingLocale] = useState<Locale>();

  function handleChange(nextLocale: string) {
    if (nextLocale === locale || pending) {
      return;
    }

    const value = nextLocale as Locale;
    setPendingLocale(value);

    startTransition(async () => {
      const result = await setLocalePreferenceAction(value);

      if (!result.ok) {
        setPendingLocale(undefined);
        toast.error(errorMessage(result.code));
        return;
      }

      toast.success(t('saved'));
      router.replace(pathname, { locale: value });
      router.refresh();
    });
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {locales.map((option) => {
        const active = option === locale;
        const busy = pendingLocale === option;
        const title = option === 'en' ? t('english') : t('arabic');
        const description =
          option === 'en' ? t('englishDescription') : t('arabicDescription');

        return (
          <button
            key={option}
            type="button"
            onClick={() => handleChange(option)}
            disabled={pending}
            aria-pressed={active}
            className={cn(
              'flex items-start gap-3 rounded-xl border p-4 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60',
              active
                ? 'border-primary/50 bg-primary/5'
                : 'hover:border-primary/30 hover:bg-muted/40',
            )}
          >
            <span
              className={cn(
                'flex size-10 shrink-0 items-center justify-center rounded-lg',
                active ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground',
              )}
            >
              {option === 'ar' ? (
                <span className="text-sm font-semibold">ع</span>
              ) : (
                <Languages className="size-4" />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 text-sm font-semibold">
                {title}
                {busy ? (
                  <span className="text-xs font-normal text-muted-foreground">
                    {t('saved')}
                  </span>
                ) : null}
              </span>
              <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                {description}
              </span>
            </span>
            {active ? <CheckCircle2 className="size-5 shrink-0 text-primary" /> : null}
          </button>
        );
      })}
    </div>
  );
}
