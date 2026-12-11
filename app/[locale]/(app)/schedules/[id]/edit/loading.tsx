import { getTranslations } from 'next-intl/server';
import { Skeleton } from '@/components/ui/skeleton';

export default async function ScheduleEditLoading() {
  const t = await getTranslations('ScheduleEditor');

  return (
    <div className="space-y-4 px-4 py-6" aria-busy="true">
      <Skeleton className="h-8 w-40" />
      <div className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('title')}</h1>
        <Skeleton className="h-4 w-72" />
      </div>
      <Skeleton className="h-12 w-full" />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Skeleton className="h-[calc(100dvh-16rem)] min-h-80 w-full" />
        <Skeleton className="h-[calc(100dvh-16rem)] min-h-80 w-full" />
      </div>
    </div>
  );
}
