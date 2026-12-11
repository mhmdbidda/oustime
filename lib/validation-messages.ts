export const validationMessageKeys = [
  'required',
  'email',
  'passwordMin',
  'passwordMax',
  'passwordMismatch',
  'nameMin',
  'nameMax',
  'slug',
  'role',
  'orgNameMin',
  'orgNameMax',
  'selectRole',
  'generic',
  'tooLong',
  'code',
  'number',
  'numberRange',
  'integer',
  'date',
  'weekday',
  'periodRange',
  'weeklyOrDate',
  'exactlyOne',
  'fixedSlot',
  'maxItems',
  'invalidValue',
  'logoTooLarge',
  'logoInvalidType',
  'logoEmpty',
] as const;

export type ValidationMessageKey = (typeof validationMessageKeys)[number];

const knownKeys = new Set<string>(validationMessageKeys);

export function toValidationKey(message: string | undefined): ValidationMessageKey {
  if (message && knownKeys.has(message)) {
    return message as ValidationMessageKey;
  }

  return 'generic';
}

/** Translate a flat record of zod issue messages into localized strings. */
export function localizeFieldErrors(
  errors: Record<string, string | undefined>,
  translate: (key: ValidationMessageKey) => string,
): Record<string, string> {
  const result: Record<string, string> = {};

  for (const [field, message] of Object.entries(errors)) {
    if (message) {
      result[field] = translate(toValidationKey(message));
    }
  }

  return result;
}
