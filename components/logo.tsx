import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/utils';

type LogoProps = {
  className?: string;
  label: string;
  onClick?: () => void;
  /** Kept for call-site compatibility; white-label pages show no wordmark. */
  showText?: boolean;
};

/**
 * Neutral mark for pages with no organization (landing, auth): a generic
 * calendar glyph in teal with a small gold accent. It intentionally has
 * no wordmark — the product carries no fixed name or logo. Organization
 * pages use OrgBrand instead.
 */
export function Logo({ className, label, onClick }: LogoProps) {
  return (
    <Link
      href="/"
      onClick={onClick}
      className={cn(
        'group inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white shadow-soft transition-colors hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 dark:bg-teal-300 dark:text-teal-950 dark:hover:bg-teal-200',
        className,
      )}
      aria-label={label}
    >
      <span className="relative flex items-center justify-center">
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
          <path d="M7.5 13h3v3h-3z" fill="#c0a017" stroke="none" />
          <path d="M13.5 13h3v3h-3z" fill="currentColor" stroke="none" opacity="0.85" />
        </svg>
        <span
          aria-hidden="true"
          className="absolute -bottom-1 start-0 h-0.5 w-full rounded-full bg-gold-500"
        />
      </span>
    </Link>
  );
}

export const NeutralBrand = Logo;
