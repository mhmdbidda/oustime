import { defaultLocale, locales, type Locale } from '@/i18n/routing';

export function isLocale(value: string | null | undefined): value is Locale {
  return typeof value === 'string' && (locales as readonly string[]).includes(value);
}

export function resolveLocale(value: string | null | undefined): Locale {
  return isLocale(value) ? value : defaultLocale;
}

export function localePath(locale: string, path: string): string {
  const safeLocale = resolveLocale(locale);
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `/${safeLocale}${normalized}`;
}

export function replacePathLocale(path: string, targetLocale: Locale): string {
  const segments = path.split('/');
  const first = segments[1];

  if (isLocale(first)) {
    segments[1] = targetLocale;
    return segments.join('/');
  }

  return `/${targetLocale}${path.startsWith('/') ? path : `/${path}`}`;
}
