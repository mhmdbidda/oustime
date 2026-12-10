import { getTranslations } from 'next-intl/server';
import { Skeleton } from '@/components/ui/skeleton';

export default async function ScheduleVersionsLoading() {
  const t = await getTranslations('Versions');

  return (
    <div className="space-y-5">
      <Skeleton className="h-8 w-40" />
      <div className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('title')}</h1>
        <Skeleton className="h-4 w-96" />
      </div>
      <Skeleton className="h-40 w-full" />
      {Array.from({ length: 3 }, (_, index) => (
        <Skeleton key={index} className="h-28 w-full" />
      ))}
    </div>
  );
}
