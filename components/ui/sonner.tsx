'use client';

import { useTheme } from 'next-themes';
import { useLocale } from 'next-intl';
import { Toaster as Sonner, type ToasterProps } from 'sonner';

function Toaster(props: ToasterProps) {
  const { theme = 'system' } = useTheme();
  const locale = useLocale();

  return (
    <Sonner
      theme={theme as ToasterProps['theme']}
      className="toaster group"
      dir={locale === 'ar' ? 'rtl' : 'ltr'}
      position="bottom-right"
      toastOptions={{
        classNames: {
          toast:
            'group toast group-[.toaster]:rounded-2xl group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lift',
          description: 'group-[.toast]:text-muted-foreground',
          actionButton:
            'group-[.toast]:bg-primary group-[.toast]:text-primary-foreground',
          cancelButton:
            'group-[.toast]:bg-muted group-[.toast]:text-muted-foreground',
        },
      }}
      {...props}
    />
  );
}

export { Toaster };
