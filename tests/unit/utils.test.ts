import { describe, expect, it } from 'vitest';
import {
  cn,
  formatDate,
  getInitials,
  safeRedirectPath,
  slugify,
  suggestSlug,
  truncate,
} from '@/lib/utils';

describe('cn', () => {
  it('merges conditional classes and resolves Tailwind conflicts', () => {
    expect(cn('p-2', false && 'hidden', 'p-4')).toBe('p-4');
    expect(cn('text-sm', undefined, null, 'font-semibold')).toBe('text-sm font-semibold');
  });
});

describe('getInitials', () => {
  it('uses the first and last word', () => {
    expect(getInitials('Ada Lovelace')).toBe('AL');
    expect(getInitials('  Dr. Layla   Hassan  ')).toBe('DH');
  });

  it('falls back to two letters for a single name', () => {
    expect(getInitials('Ada')).toBe('AD');
  });

  it('returns a placeholder for empty names', () => {
    expect(getInitials('')).toBe('?');
    expect(getInitials('   ')).toBe('?');
  });
});

describe('slugify', () => {
  it('removes accents and punctuation', () => {
    expect(slugify('Université de Montréal')).toBe('universite-de-montreal');
    expect(slugify('  Computer   Science!  ')).toBe('computer-science');
  });

  it('limits slugs to 50 characters', () => {
    expect(slugify('a'.repeat(80)).length).toBe(50);
  });

  it('returns an empty string when no latin characters remain', () => {
    expect(slugify('جامعة الملك سعود')).toBe('');
  });
});

describe('suggestSlug', () => {
  it('uses the slugified name when long enough', () => {
    expect(suggestSlug('Example University')).toBe('example-university');
  });

  it('generates a unique fallback for short or non-latin names', () => {
    expect(suggestSlug('علوم')).toMatch(/^org-[a-z0-9]+$/);
    expect(suggestSlug('A')).toMatch(/^org-[a-z0-9]+$/);
  });

  it('produces different fallbacks', () => {
    expect(suggestSlug('X')).not.toBe(suggestSlug('X'));
  });
});

describe('safeRedirectPath', () => {
  it('accepts local paths', () => {
    expect(safeRedirectPath('/en/dashboard')).toBe('/en/dashboard');
    expect(safeRedirectPath('/ar/settings?tab=members')).toBe('/ar/settings?tab=members');
  });

  it('rejects absolute and protocol-relative URLs', () => {
    expect(safeRedirectPath('https://evil.example')).toBe('/');
    expect(safeRedirectPath('//evil.example')).toBe('/');
    expect(safeRedirectPath('/\\evil.example')).toBe('/');
  });

  it('rejects control characters', () => {
    expect(safeRedirectPath('/en\u0000/dashboard')).toBe('/');
    expect(safeRedirectPath('/en/\n/dashboard')).toBe('/');
  });

  it('uses the provided fallback', () => {
    expect(safeRedirectPath(undefined, '/en/login')).toBe('/en/login');
    expect(safeRedirectPath('', '/en/login')).toBe('/en/login');
  });
});

describe('formatDate', () => {
  it('formats valid dates for the requested locale', () => {
    const value = '2026-12-09T12:00:00Z';
    const expected = new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date(value));
    expect(formatDate(value, 'en', { dateStyle: 'medium' })).toBe(expected);
  });

  it('returns an empty string for invalid dates', () => {
    expect(formatDate('not-a-date', 'en')).toBe('');
  });
});

describe('truncate', () => {
  it('leaves short strings unchanged', () => {
    expect(truncate('short', 10)).toBe('short');
  });

  it('adds an ellipsis when trimming', () => {
    expect(truncate('abcdef', 4)).toBe('abc…');
    expect(truncate('abcdef', 1)).toBe('…');
  });
});
