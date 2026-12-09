'use client';

import { useEffect, useState } from 'react';
import { useTheme } from 'next-themes';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { CheckCircle2, Laptop, Moon, Sun, type LucideIcon } from 'lucide-react';
import { setThemePreferenceAction } from '@/lib/actions/settings';
import { useErrorMessage } from '@/lib/hooks/use-error-message';
import { cn } from '@/lib/utils';

type ThemeValue = 'light' | 'dark' | 'system';

const options: Array<{ value: ThemeValue; icon: LucideIcon }> = [
  { value: 'light', icon: Sun },
  { value: 'dark', icon: Moon },
  { value: 'system', icon: Laptop },
];

export function AppearanceSettings() {
  const t = useTranslations('Settings.appearance');
  const { theme, setTheme } = useTheme();
  const errorMessage = useErrorMessage();
  const [mounted, setMounted] = useState(false);
  const [pending, setPending] = useState<ThemeValue>();

  useEffect(() => {
    setMounted(true);
  }, []);

  const selected: ThemeValue = mounted
    ? ((theme as ThemeValue | undefined) ?? 'system')
    : 'system';

  async function handleChange(value: ThemeValue) {
    if (value === selected || pending) {
      return;
    }

    setPending(value);
    setTheme(value);
    const result = await setThemePreferenceAction(value);
    setPending(undefined);

    if (!result.ok) {
      toast.error(errorMessage(result.code));
      return;
    }

    toast.success(t('saved'));
  }

  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {options.map((option) => {
        const active = option.value === selected;
        const Icon = option.icon;
        const busy = pending === option.value;

        return (
          <button
            key={option.value}
            type="button"
            onClick={() => handleChange(option.value)}
            disabled={Boolean(pending)}
            aria-pressed={active}
            className={cn(
              'flex flex-col items-start gap-3 rounded-xl border p-4 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60',
              active
                ? 'border-primary/50 bg-primary/5'
                : 'hover:border-primary/30 hover:bg-muted/40',
            )}
          >
            <span className="flex w-full items-center justify-between">
              <span
                className={cn(
                  'flex size-10 items-center justify-center rounded-lg',
                  active ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground',
                )}
              >
                <Icon className="size-4" />
              </span>
              {active ? <CheckCircle2 className="size-5 text-primary" /> : null}
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold">
                {t(option.value)}
                {busy ? (
                  <span className="ms-2 text-xs font-normal text-muted-foreground">
                    {t('saved')}
                  </span>
                ) : null}
              </span>
              <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                {t(`${option.value}Description`)}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
