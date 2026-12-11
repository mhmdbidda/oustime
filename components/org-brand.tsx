'use client';

import { useState } from 'react';
import Image from 'next/image';
import { resolveOrgBrand, type OrgBrandInput } from '@/lib/brand';
import { cn } from '@/lib/utils';

export type { OrgBrandInput };

const tileSizes = {
  sm: 'size-8 text-[11px]',
  md: 'size-10 text-sm',
  lg: 'size-12 text-base',
} as const;

export type OrgBrandSize = keyof typeof tileSizes;

type OrgBrandProps = {
  organization: OrgBrandInput;
  /** User locale; Arabic name is shown in Arabic when available. */
  locale: string;
  size?: OrgBrandSize;
  showName?: boolean;
  subtitle?: string;
  className?: string;
  nameClassName?: string;
};

/**
 * White-label organization brand: the organization's own logo when it
 * has one, otherwise a rounded teal tile with the organization's
 * initials and a small gold accent. If the logo image fails to load,
 * the tile is shown instead. The product itself has no logo/wordmark.
 */
export function OrgBrand({
  organization,
  locale,
  size = 'md',
  showName = true,
  subtitle,
  className,
  nameClassName,
}: OrgBrandProps) {
  const brand = resolveOrgBrand(organization, locale);
  const [imageFailed, setImageFailed] = useState(false);
  const useLogo = brand.hasLogo && !imageFailed;

  return (
    <span className={cn('inline-flex min-w-0 items-center gap-2.5', className)}>
      {useLogo && brand.logoUrl ? (
        <span
          className={cn(
            'relative shrink-0 overflow-hidden rounded-xl border border-border/70 bg-white dark:bg-white',
            tileSizes[size],
          )}
          role="img"
          aria-label={brand.displayName}
        >
          <Image
            src={brand.logoUrl}
            alt=""
            fill
            sizes="48px"
            unoptimized
            onError={() => setImageFailed(true)}
            className="object-contain p-0.5"
          />
        </span>
      ) : (
        <span
          aria-hidden="true"
          className={cn(
            'relative flex shrink-0 select-none items-center justify-center overflow-hidden rounded-xl bg-teal-700 font-bold tracking-wide text-white shadow-soft dark:bg-teal-300 dark:text-teal-950',
            tileSizes[size],
          )}
        >
          <span className="leading-none">{brand.initials}</span>
          <span className="absolute inset-x-2 bottom-1 h-0.5 rounded-full bg-gold-500" />
        </span>
      )}
      {showName ? (
        <span className="min-w-0">
          <span
            className={cn('block truncate text-sm font-semibold leading-tight', nameClassName)}
            dir="auto"
            title={brand.displayName}
          >
            {brand.displayName}
          </span>
          {subtitle ? (
            <span className="mt-0.5 block truncate text-xs text-muted-foreground">{subtitle}</span>
          ) : null}
        </span>
      ) : (
        <span className="sr-only">{brand.displayName}</span>
      )}
    </span>
  );
}
