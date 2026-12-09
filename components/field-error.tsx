'use client';

import { useTranslations } from 'next-intl';
import { toValidationKey } from '@/lib/validation-messages';

export function FieldError({ message }: { message?: string }) {
  const t = useTranslations('Validation');

  if (!message) {
    return null;
  }

  return (
    <p className="text-xs font-medium text-destructive" role="alert">
      {t(toValidationKey(message))}
    </p>
  );
}
