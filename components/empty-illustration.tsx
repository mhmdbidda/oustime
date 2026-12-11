import { cn } from '@/lib/utils';

export type EmptyIllustrationVariant = 'calendar' | 'graph' | 'check' | 'chart';

/**
 * Friendly hand-drawn style empty-state illustrations built from simple
 * SVG shapes in the brand palette (teal strokes, gold accents). Purely
 * decorative — always rendered with aria-hidden.
 */
export function EmptyIllustration({
  variant = 'calendar',
  className,
}: {
  variant?: EmptyIllustrationVariant;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 120 84"
      fill="none"
      aria-hidden="true"
      className={cn('h-20 w-28', className)}
    >
      {variant === 'calendar' ? (
        <>
          <rect x="22" y="18" width="76" height="56" rx="10" className="fill-teal-50 stroke-teal-600 dark:fill-teal-900/40 dark:stroke-teal-300" strokeWidth="2.5" />
          <path d="M22 34h76" className="stroke-teal-600 dark:stroke-teal-300" strokeWidth="2.5" />
          <path d="M38 12v10M82 12v10" className="stroke-gold-600 dark:stroke-gold-400" strokeWidth="3" strokeLinecap="round" />
          <rect x="32" y="44" width="14" height="10" rx="2" className="fill-gold-500/80" />
          <rect x="54" y="44" width="14" height="10" rx="2" className="fill-teal-500/50 dark:fill-teal-400/50" />
          <rect x="32" y="60" width="14" height="10" rx="2" className="fill-teal-500/30 dark:fill-teal-400/40" />
          <path d="M76 64l6 6 12-12" className="stroke-gold-600 dark:stroke-gold-400" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : variant === 'graph' ? (
        <>
          <g className="stroke-teal-600/60 dark:stroke-teal-300/70" strokeWidth="2">
            <path d="M34 52L58 26l28 20" />
            <path d="M34 52l52 14" />
            <path d="M58 26l28 40" />
          </g>
          <circle cx="34" cy="52" r="8" className="fill-teal-600 dark:fill-teal-300" />
          <circle cx="58" cy="26" r="8" className="fill-gold-500" />
          <circle cx="86" cy="46" r="8" className="fill-teal-400 dark:fill-teal-400" />
          <circle cx="86" cy="66" r="8" className="fill-teal-800 dark:fill-teal-100" />
          <circle cx="58" cy="26" r="13" className="stroke-gold-500/50" strokeWidth="1.5" strokeDasharray="3 4" />
        </>
      ) : variant === 'chart' ? (
        <>
          <path d="M18 72h88" className="stroke-teal-600 dark:stroke-teal-300" strokeWidth="2.5" strokeLinecap="round" />
          <rect x="28" y="44" width="14" height="28" rx="3" className="fill-teal-600 dark:fill-teal-300" />
          <rect x="52" y="30" width="14" height="42" rx="3" className="fill-gold-500" />
          <rect x="76" y="52" width="14" height="20" rx="3" className="fill-teal-400 dark:fill-teal-400" />
          <path d="M28 38l24-14 24 10 22-16" className="stroke-teal-700 dark:stroke-teal-200" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : (
        <>
          <circle cx="60" cy="42" r="30" className="fill-teal-50 stroke-teal-600 dark:fill-teal-900/40 dark:stroke-teal-300" strokeWidth="2.5" />
          <path d="M44 42l12 12 22-26" className="stroke-gold-600 dark:stroke-gold-400" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M18 20l4 4M102 20l-4 4" className="stroke-gold-500" strokeWidth="2.5" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}
