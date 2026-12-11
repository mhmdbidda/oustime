import { Skeleton } from '@/components/ui/skeleton';

export default function ConflictGraphLoading() {
  return (
    <div className="space-y-4" aria-busy="true">
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-24 w-full" />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Skeleton className="h-[min(620px,calc(100dvh-20rem))] min-h-[320px] w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    </div>
  );
}
