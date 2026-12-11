import { describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import ar from '@/messages/ar.json';
import { validationMessageKeys } from '@/lib/validation-messages';

type Messages = Record<string, unknown>;

function flatten(value: unknown, prefix = '', result: Record<string, unknown> = {}) {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value as Messages)) {
      flatten(child, prefix ? `${prefix}.${key}` : key, result);
    }
    return result;
  }

  result[prefix] = value;
  return result;
}

function placeholders(value: string): string[] {
  return Array.from(value.matchAll(/\{([a-zA-Z0-9_]+)\}/g))
    .map((match) => match[1] ?? '')
    .sort();
}

const enMessages = flatten(en);
const arMessages = flatten(ar);

describe('translation catalogs', () => {
  it('expose exactly the same keys in English and Arabic', () => {
    const enKeys = Object.keys(enMessages).sort();
    const arKeys = Object.keys(arMessages).sort();

    expect(arKeys).toEqual(enKeys);
  });

  it('use non-empty string values', () => {
    for (const [key, value] of Object.entries({ ...enMessages, ...arMessages })) {
      expect(typeof value, `${key} should be a string`).toBe('string');
      expect((value as string).trim().length, `${key} should not be empty`).toBeGreaterThan(0);
    }
  });

  it('keep ICU placeholders consistent across languages', () => {
    for (const key of Object.keys(enMessages)) {
      const english = enMessages[key];
      const arabic = arMessages[key];

      if (typeof english !== 'string' || typeof arabic !== 'string') {
        continue;
      }

      expect(placeholders(arabic), `${key} placeholders`).toEqual(placeholders(english));
    }
  });

  it('define every validation message used by zod schemas', () => {
    const validation = en.Validation as unknown as Messages;
    const arabicValidation = ar.Validation as unknown as Messages;

    for (const key of validationMessageKeys) {
      expect(typeof validation[key], `Validation.${key}`).toBe('string');
      expect(typeof arabicValidation[key], `Arabic Validation.${key}`).toBe('string');
    }
  });

  it('define every server action error code', () => {
    const errorCodes = [
      'invalidCredentials',
      'invalidInput',
      'emailNotConfirmed',
      'emailExists',
      'weakPassword',
      'rateLimited',
      'generic',
      'notConfigured',
      'invalidInvite',
      'inviteExpired',
      'inviteRevoked',
      'alreadyMember',
      'unauthorized',
      'lastAdmin',
      'cannotRemoveSelf',
      'notFound',
      'inviteExists',
      'googleFailed',
      'passwordUpdateFailed',
      'sessionExpired',
      'slugTaken',
      'emailInvalid',
      'organizationExists',
      'invalidLink',
      'notAuthenticated',
      'inviteEmailMismatch',
      'inviteUsed',
      'missingFields',
      'duplicate',
      'demoDataExists',
      'demoExamNoCourses',
      'logoUploadFailed',
    ];

    for (const code of errorCodes) {
      expect(typeof en.Auth.errors[code as keyof typeof en.Auth.errors], code).toBe('string');
      expect(typeof ar.Auth.errors[code as keyof typeof ar.Auth.errors], code).toBe('string');
    }
  });
});
