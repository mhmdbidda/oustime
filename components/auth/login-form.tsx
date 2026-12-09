'use client';

import { useActionState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ArrowRight } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ActionError } from '@/components/action-error';
import { FieldError } from '@/components/field-error';
import { GoogleButton } from '@/components/google-button';
import { PasswordInput } from '@/components/password-input';
import { SubmitButton } from '@/components/submit-button';
import { signInAction } from '@/lib/actions/auth';
import { initialAuthState } from '@/lib/actions/types';

export function LoginForm({ next }: { next?: string }) {
  const locale = useLocale();
  const t = useTranslations('Auth.login');
  const [state, formAction, pending] = useActionState(signInAction, initialAuthState);
  const signupHref = next
    ? `/signup?next=${encodeURIComponent(next)}`
    : '/signup';

  return (
    <div className="space-y-6">
      <ActionError code={state.status === 'error' ? state.code : undefined} />

      <form action={formAction} className="space-y-4" noValidate>
        <input type="hidden" name="locale" value={locale} />
        {next ? <input type="hidden" name="next" value={next} /> : null}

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
            aria-describedby={state.fieldErrors?.email ? 'email-error' : undefined}
          />
          <div id="email-error">
            <FieldError message={state.fieldErrors?.email} />
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="password">{t('passwordLabel')}</Label>
            <Link
              href="/forgot-password"
              className="text-xs font-medium text-primary underline-offset-4 hover:underline"
            >
              {t('forgotPassword')}
            </Link>
          </div>
          <PasswordInput
            id="password"
            name="password"
            autoComplete="current-password"
            placeholder={t('passwordPlaceholder')}
            required
            aria-invalid={Boolean(state.fieldErrors?.password)}
            aria-describedby={state.fieldErrors?.password ? 'password-error' : undefined}
          />
          <div id="password-error">
            <FieldError message={state.fieldErrors?.password} />
          </div>
        </div>

        <SubmitButton pending={pending} pendingLabel={t('submitting')}>
          {t('submit')}
          <ArrowRight className="size-4 rtl:rotate-180" />
        </SubmitButton>
      </form>

      <GoogleButton next={next} label={t('google')} />

      <p className="text-center text-sm text-muted-foreground">
        {t('noAccount')}{' '}
        <Link href={signupHref} className="font-medium text-primary underline-offset-4 hover:underline">
          {t('signUp')}
        </Link>
      </p>
    </div>
  );
}
