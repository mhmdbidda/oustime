'use client';

import { useTranslations } from 'next-intl';

/**
 * Resolves a server action error code to a translated message, falling back to
 * the generic error when the code is unknown.
 */
export function useErrorMessage() {
  const t = useTranslations('Auth.errors');

  return (code?: string): string => {
    if (!code) {
      return t('generic');
    }

    const key = code as Parameters<typeof t>[0];

    return t.has(key) ? t(key) : t('generic');
  };
}
