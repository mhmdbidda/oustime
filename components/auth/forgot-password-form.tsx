'use client';

import { useActionState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { MailCheck, Send } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ActionError } from '@/components/action-error';
import { FieldError } from '@/components/field-error';
import { SubmitButton } from '@/components/submit-button';
import { requestPasswordResetAction } from '@/lib/actions/auth';
import { initialAuthState } from '@/lib/actions/types';

export function ForgotPasswordForm() {
  const locale = useLocale();
  const t = useTranslations('Auth.forgot');
  const [state, formAction, pending] = useActionState(
    requestPasswordResetAction,
    initialAuthState,
  );

  if (state.status === 'success') {
    return (
      <div className="space-y-5 rounded-xl border bg-card p-6 text-center shadow-soft">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-success/10 text-success">
          <MailCheck className="size-6" />
        </div>
        <div className="space-y-2">
          <h2 className="text-lg font-semibold">{t('sentTitle')}</h2>
          <p className="text-sm text-muted-foreground">
            {t('sentDescription', { email: state.email ?? '' })}
          </p>
        </div>
        <Button variant="outline" className="w-full" asChild>
          <Link href="/login">{t('backToLogin')}</Link>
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
          <Label htmlFor="email">{t('emailLabel')}</Label>
          <Input
            id="email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder={t('emailPlaceholder')}
            required
            aria-invalid={Boolean(state.fieldErrors?.email)}
          />
          <FieldError message={state.fieldErrors?.email} />
        </div>

        <SubmitButton pending={pending} pendingLabel={t('submitting')}>
          <Send className="size-4" />
          {t('submit')}
        </SubmitButton>
      </form>

      <p className="text-center text-sm">
        <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">
          {t('backToLogin')}
        </Link>
      </p>
    </div>
  );
}
