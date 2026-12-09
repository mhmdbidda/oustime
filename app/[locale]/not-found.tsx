import { useTranslations } from 'next-intl';
import { FileQuestion } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';

export default function LocaleNotFound() {
  const t = useTranslations('Errors');

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-16">
      <div className="w-full max-w-md space-y-6 text-center">
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <FileQuestion className="size-7" />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">{t('notFoundTitle')}</h1>
          <p className="text-sm text-muted-foreground">{t('notFoundDescription')}</p>
        </div>
        <Button asChild>
          <Link href="/">{t('home')}</Link>
        </Button>
      </div>
    </main>
  );
}
