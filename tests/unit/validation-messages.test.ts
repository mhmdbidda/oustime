import { describe, expect, it } from 'vitest';
import { localizeFieldErrors, toValidationKey } from '@/lib/validation-messages';

describe('toValidationKey', () => {
  it('keeps known translation keys', () => {
    expect(toValidationKey('email')).toBe('email');
    expect(toValidationKey('passwordMismatch')).toBe('passwordMismatch');
  });

  it('falls back to generic for unknown or missing messages', () => {
    expect(toValidationKey('some raw zod message')).toBe('generic');
    expect(toValidationKey(undefined)).toBe('generic');
  });
});

describe('localizeFieldErrors', () => {
  it('translates each field and drops empty entries', () => {
    const result = localizeFieldErrors(
      {
        email: 'email',
        fullName: 'nameMin',
        password: 'unknown',
        confirmPassword: undefined,
      },
      (key) => `t:${key}`,
    );

    expect(result).toEqual({
      email: 't:email',
      fullName: 't:nameMin',
      password: 't:generic',
    });
  });

  it('returns an empty object when there are no errors', () => {
    expect(localizeFieldErrors({}, (key) => key)).toEqual({});
  });
});
