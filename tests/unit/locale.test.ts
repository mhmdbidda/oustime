import { describe, expect, it } from 'vitest';
import { isLocale, localePath, replacePathLocale, resolveLocale } from '@/lib/locale';

describe('isLocale', () => {
  it('accepts supported locales', () => {
    expect(isLocale('en')).toBe(true);
    expect(isLocale('ar')).toBe(true);
  });

  it('rejects unsupported values', () => {
    expect(isLocale('fr')).toBe(false);
    expect(isLocale(null)).toBe(false);
    expect(isLocale(undefined)).toBe(false);
  });
});

describe('resolveLocale', () => {
  it('falls back to English', () => {
    expect(resolveLocale('ar')).toBe('ar');
    expect(resolveLocale('fr')).toBe('en');
    expect(resolveLocale(null)).toBe('en');
  });
});

describe('localePath', () => {
  it('prefixes paths with the resolved locale', () => {
    expect(localePath('ar', '/dashboard')).toBe('/ar/dashboard');
    expect(localePath('en', 'settings')).toBe('/en/settings');
  });

  it('falls back to the default locale for unknown values', () => {
    expect(localePath('fr', '/dashboard')).toBe('/en/dashboard');
  });
});

describe('replacePathLocale', () => {
  it('replaces an existing locale prefix', () => {
    expect(replacePathLocale('/ar/settings?tab=members', 'en')).toBe('/en/settings?tab=members');
    expect(replacePathLocale('/en/dashboard', 'ar')).toBe('/ar/dashboard');
  });

  it('adds a prefix when the path is missing one', () => {
    expect(replacePathLocale('/dashboard', 'ar')).toBe('/ar/dashboard');
    expect(replacePathLocale('/', 'ar')).toBe('/ar/');
  });
});
