/**
 * White-label organization branding helpers (pure, no UI/DB imports).
 *
 * The product has no fixed logo or wordmark: each organization shows its
 * own logo when one is uploaded, otherwise a teal initials tile with a
 * gold accent (rendered by OrgBrand). These helpers decide the display
 * name, the initials, and which treatment applies so server components,
 * client components, and export renderers all agree.
 */

export interface OrgBrandInput {
  name: string;
  nameAr?: string | null;
  logoUrl?: string | null;
}

export interface ResolvedOrgBrand {
  /** Name shown to the user: Arabic name in Arabic when available. */
  displayName: string;
  /** 1–2 character tile content used when there is no logo image. */
  initials: string;
  logoUrl: string | null;
  /** True when a usable logo URL is present; false renders the tile. */
  hasLogo: boolean;
}

function firstCodePoint(word: string): string {
  return Array.from(word)[0] ?? '';
}

export function localizedOrgName(organization: OrgBrandInput, locale: string): string {
  const arabic = organization.nameAr?.trim();
  if (locale === 'ar' && arabic) {
    return arabic;
  }
  return organization.name.trim();
}

/**
 * Initials for the fallback tile: first character of the first and last
 * words of the localized name, or the first two characters for a
 * single-word name. Unicode-safe (Arabic names keep whole code points)
 * and upper-cased for Latin scripts (a no-op for Arabic).
 */
export function orgInitials(organization: OrgBrandInput, locale: string): string {
  const displayName = localizedOrgName(organization, locale);
  const words = displayName.split(/\s+/).filter(Boolean);

  if (words.length === 0) {
    return '?';
  }

  if (words.length === 1) {
    return Array.from(words[0] ?? '')
      .slice(0, 2)
      .join('')
      .toUpperCase();
  }

  const first = firstCodePoint(words[0] ?? '');
  const last = firstCodePoint(words[words.length - 1] ?? '');
  return `${first}${last}`.toUpperCase();
}

export function resolveOrgBrand(organization: OrgBrandInput, locale: string): ResolvedOrgBrand {
  const displayName = localizedOrgName(organization, locale);
  const logoUrl = organization.logoUrl?.trim() ? organization.logoUrl.trim() : null;

  return {
    displayName,
    initials: orgInitials(organization, locale),
    logoUrl,
    hasLogo: logoUrl !== null,
  };
}
