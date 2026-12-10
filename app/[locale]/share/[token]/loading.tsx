import { getTranslations } from 'next-intl/server';
import { Skeleton } from '@/components/ui/skeleton';

export default async function PublicScheduleLoading() {
  const t = await getTranslations('PublicSchedule');

  return (
    <main className="mx-auto max-w-6xl space-y-5 px-4 py-8 sm:px-6">
      <div className="space-y-2">
        <Skeleton className="h-8 w-32" />
        <Skeleton className="h-7 w-80" />
        <Skeleton className="h-4 w-96" />
      </div>
      <p className="sr-only">{t('loading')}</p>
      <Skeleton className="h-[28rem] w-full" />
    </main>
  );
}
