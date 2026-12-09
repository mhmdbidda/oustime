'use client';

import { useActionState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ArrowRight, MailCheck } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ActionError } from '@/components/action-error';
import { FieldError } from '@/components/field-error';
import { GoogleButton } from '@/components/google-button';
import { PasswordInput } from '@/components/password-input';
import { SubmitButton } from '@/components/submit-button';
import { signUpAction } from '@/lib/actions/auth';
import { initialAuthState } from '@/lib/actions/types';

export function SignupForm({ next }: { next?: string }) {
  const locale = useLocale();
  const t = useTranslations('Auth.signup');
  const [state, formAction, pending] = useActionState(signUpAction, initialAuthState);

  if (state.status === 'success') {
    return (
      <div className="space-y-5 rounded-xl border bg-card p-6 text-center shadow-soft">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-success/10 text-success">
          <MailCheck className="size-6" />
        </div>
        <div className="space-y-2">
          <h2 className="text-lg font-semibold">{t('checkEmailTitle')}</h2>
          <p className="text-sm text-muted-foreground">
            {t('checkEmailDescription', { email: state.email ?? '' })}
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
        {next ? <input type="hidden" name="next" value={next} /> : null}

        <div className="space-y-2">
          <Label htmlFor="fullName">{t('fullNameLabel')}</Label>
          <Input
            id="fullName"
            name="fullName"
            autoComplete="name"
            placeholder={t('fullNamePlaceholder')}
            required
            aria-invalid={Boolean(state.fieldErrors?.fullName)}
          />
          <FieldError message={state.fieldErrors?.fullName} />
        </div>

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
          <p className="text-xs text-muted-foreground">{t('passwordHint')}</p>
        </div>

        <SubmitButton pending={pending} pendingLabel={t('submitting')}>
          {t('submit')}
          <ArrowRight className="size-4 rtl:rotate-180" />
        </SubmitButton>
      </form>

      <GoogleButton next={next} label={t('google')} />

      <p className="text-center text-sm text-muted-foreground">
        {t('hasAccount')}{' '}
        <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">
          {t('signIn')}
        </Link>
      </p>
    </div>
  );
}
