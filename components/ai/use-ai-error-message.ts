'use client';

import { useTranslations } from 'next-intl';

/** Map a stable AI error code to a translated message in the Ai.errors namespace. */
export function useAiErrorMessage() {
  const t = useTranslations('Ai.errors');
  const translate = t as unknown as (
    key: string,
    values?: Record<string, string | number>,
  ) => string;
  return (code: string, retryAfterSeconds?: number): string => {
    if (t.has(code as never)) {
      return translate(code, { seconds: retryAfterSeconds ?? 30 });
    }
    return t('generic');
  };
}
