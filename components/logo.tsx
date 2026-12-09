import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/utils';

type LogoProps = {
  className?: string;
  showText?: boolean;
  label: string;
  onClick?: () => void;
};

export function Logo({ className, showText = true, label, onClick }: LogoProps) {
  return (
    <Link
      href="/"
      onClick={onClick}
      className={cn('group inline-flex items-center gap-2.5', className)}
      aria-label={label}
    >
      <span className="relative flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-indigo-500 text-primary-foreground shadow-sm">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="size-5"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="3" y="4.5" width="18" height="16" rx="3" />
          <path d="M3 9.5h18M8 3v3M16 3v3" />
          <path d="M7.5 13h3v3h-3zM13.5 13h3v3h-3z" fill="currentColor" stroke="none" />
        </svg>
      </span>
      {showText ? (
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold leading-tight tracking-tight">
            {label}
          </span>
        </span>
      ) : null}
    </Link>
  );
}
