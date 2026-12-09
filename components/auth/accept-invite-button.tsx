'use client';

import { useActionState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Check } from 'lucide-react';
import { ActionError } from '@/components/action-error';
import { SubmitButton } from '@/components/submit-button';
import { acceptInvitationAction } from '@/lib/actions/auth';
import { initialAuthState } from '@/lib/actions/types';

export function AcceptInviteButton({ token }: { token: string }) {
  const locale = useLocale();
  const t = useTranslations('Auth.invite');
  const [state, formAction, pending] = useActionState(
    acceptInvitationAction,
    initialAuthState,
  );

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="token" value={token} />
      <ActionError code={state.status === 'error' ? state.code : undefined} />
      <SubmitButton pending={pending} pendingLabel={t('accepting')}>
        <Check className="size-4" />
        {t('accept')}
      </SubmitButton>
    </form>
  );
}
