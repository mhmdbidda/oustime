import { Skeleton } from '@/components/ui/skeleton';

export default function ConflictGraphLoading() {
  return (
    <div className="space-y-4" aria-busy="true">
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-24 w-full" />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Skeleton className="h-[520px] w-full lg:h-[620px]" />
        <Skeleton className="h-96 w-full" />
      </div>
    </div>
  );
}
