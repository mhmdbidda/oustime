import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { EmptyIllustration, type EmptyIllustrationVariant } from '@/components/empty-illustration';

type EmptyStateProps = {
  icon: LucideIcon;
  /** Optional SVG illustration shown above the icon chip. */
  illustration?: EmptyIllustrationVariant;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
  titleAs?: 'h1' | 'h2' | 'p';
};

export function EmptyState({
  icon: Icon,
  illustration,
  title,
  description,
  action,
  className,
  titleAs = 'p',
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed px-6 py-10 text-center',
        className,
      )}
    >
      {illustration ? <EmptyIllustration variant={illustration} /> : null}
      <div className="flex size-11 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-900/50 dark:text-teal-200">
        <Icon className="size-5" />
      </div>
      <div className="space-y-1">
        {titleAs === 'h1' ? (
          <h1 className="text-sm font-semibold">{title}</h1>
        ) : titleAs === 'h2' ? (
          <h2 className="text-sm font-semibold">{title}</h2>
        ) : (
          <p className="text-sm font-semibold">{title}</p>
        )}
        {description ? (
          <p className="mx-auto max-w-sm text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {action}
    </div>
  );
}
