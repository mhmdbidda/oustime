'use client';

import { useActionState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { CheckCircle2, KeyRound } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { ActionError } from '@/components/action-error';
import { FieldError } from '@/components/field-error';
import { PasswordInput } from '@/components/password-input';
import { SubmitButton } from '@/components/submit-button';
import { updatePasswordAction } from '@/lib/actions/auth';
import { initialAuthState } from '@/lib/actions/types';

export function ResetPasswordForm() {
  const locale = useLocale();
  const t = useTranslations('Auth.reset');
  const [state, formAction, pending] = useActionState(updatePasswordAction, initialAuthState);

  if (state.status === 'success') {
    return (
      <div className="space-y-5 rounded-xl border bg-card p-6 text-center shadow-soft">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-success/10 text-success">
          <CheckCircle2 className="size-6" />
        </div>
        <div className="space-y-2">
          <h2 className="text-lg font-semibold">{t('successTitle')}</h2>
          <p className="text-sm text-muted-foreground">{t('successDescription')}</p>
        </div>
        <Button className="w-full" asChild>
          <Link href="/dashboard">{t('continue')}</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <ActionError code={state.status === 'error' ? state.code : undefined} />

      <form action={formAction} className="space-y-4" noValidate>
        <input type="hidden" name="locale" value={locale} />

        <div className="space-y-2">
          <Label htmlFor="password">{t('passwordLabel')}</Label>
          <PasswordInput
            id="password"
            name="password"
            autoComplete="new-password"
            placeholder={t('passwordPlaceholder')}
            required
            aria-invalid={Boolean(state.fieldErrors?.password)}
          />
          <FieldError message={state.fieldErrors?.password} />
        </div>

        <div className="space-y-2">
          <Label htmlFor="confirmPassword">{t('confirmLabel')}</Label>
          <PasswordInput
            id="confirmPassword"
            name="confirmPassword"
            autoComplete="new-password"
            placeholder={t('confirmPlaceholder')}
            required
            aria-invalid={Boolean(state.fieldErrors?.confirmPassword)}
          />
          <FieldError message={state.fieldErrors?.confirmPassword} />
        </div>

        <SubmitButton pending={pending} pendingLabel={t('submitting')}>
          <KeyRound className="size-4" />
          {t('submit')}
        </SubmitButton>
      </form>
    </div>
  );
}
