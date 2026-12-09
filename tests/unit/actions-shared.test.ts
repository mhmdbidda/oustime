import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  fieldErrorsFromZod,
  mapAuthError,
  mapDatabaseError,
  readLocale,
  readText,
} from '@/lib/actions/shared';

describe('fieldErrorsFromZod', () => {
  it('keeps the first message for each failing field', () => {
    const schema = z.object({
      email: z.string().email('email'),
      name: z.string().min(2, 'nameMin'),
    });
    const result = schema.safeParse({ email: 'invalid', name: '' });

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(fieldErrorsFromZod(result.error)).toEqual({
        email: 'email',
        name: 'nameMin',
      });
    }
  });
});

describe('readLocale', () => {
  it('reads a supported locale from form data', () => {
    const formData = new FormData();
    formData.set('locale', 'ar');
    expect(readLocale(formData)).toBe('ar');
  });

  it('falls back to English for missing or invalid values', () => {
    expect(readLocale(new FormData())).toBe('en');

    const formData = new FormData();
    formData.set('locale', 'fr');
    expect(readLocale(formData)).toBe('en');
  });
});

describe('readText', () => {
  it('trims string values', () => {
    const formData = new FormData();
    formData.set('name', '  Example University  ');
    expect(readText(formData, 'name')).toBe('Example University');
  });

  it('returns an empty string for missing values', () => {
    expect(readText(new FormData(), 'name')).toBe('');
  });
});

describe('mapAuthError', () => {
  it('maps invalid credentials', () => {
    expect(mapAuthError('Invalid login credentials', 400)).toBe('invalidCredentials');
  });

  it('maps unconfirmed emails', () => {
    expect(mapAuthError('Email not confirmed', 400)).toBe('emailNotConfirmed');
  });

  it('maps duplicate registrations', () => {
    expect(mapAuthError('User already registered', 400)).toBe('emailExists');
  });

  it('maps weak passwords', () => {
    expect(mapAuthError('Password should be at least 8 characters', 422)).toBe('weakPassword');
  });

  it('maps rate limits by message or status', () => {
    expect(mapAuthError('Email rate limit exceeded', 429)).toBe('rateLimited');
    expect(mapAuthError(undefined, 429)).toBe('rateLimited');
  });

  it('falls back to a generic error', () => {
    expect(mapAuthError('Unknown failure', 500)).toBe('generic');
    expect(mapAuthError(undefined, undefined)).toBe('generic');
  });
});

describe('mapDatabaseError', () => {
  it('maps last-admin database exceptions', () => {
    expect(mapDatabaseError('last_admin')).toBe('lastAdmin');
  });

  it('maps row-level security failures', () => {
    expect(mapDatabaseError('new row violates row-level security policy', '42501')).toBe(
      'unauthorized',
    );
  });

  it('maps unique violations', () => {
    expect(mapDatabaseError('duplicate key value violates unique constraint', '23505')).toBe(
      'duplicate',
    );
  });

  it('falls back to a generic error', () => {
    expect(mapDatabaseError('boom')).toBe('generic');
    expect(mapDatabaseError(undefined, undefined)).toBe('generic');
  });
});
