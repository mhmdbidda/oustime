'use client';

import { useTranslations } from 'next-intl';
import { Sparkles } from 'lucide-react';

/** Shown instead of failing when NVIDIA_API_KEY is missing on the server. */
export function AiSetupNotice() {
  const t = useTranslations('Ai');
  return (
    <div
      className="flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm"
      role="status"
    >
      <Sparkles className="mt-0.5 size-4 shrink-0 text-amber-600" />
      <div className="space-y-1">
        <p className="font-medium">{t('setupTitle')}</p>
        <p className="text-muted-foreground">{t('setupDescription')}</p>
      </div>
    </div>
  );
}
