'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Mail, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { SubmitButton } from '@/components/submit-button';
import { ActionError } from '@/components/action-error';
import { updateProfileAction } from '@/lib/actions/settings';
import { initialAuthState, type AuthActionState } from '@/lib/actions/types';
import { updateProfileSchema, type UpdateProfileInput } from '@/lib/validations';
import type { Role } from '@/lib/permissions';

export function ProfileForm({
  fullName,
  email,
  role,
}: {
  fullName: string;
  email: string;
  role: Role;
}) {
  const locale = useLocale();
  const t = useTranslations('Settings.profile');
  const common = useTranslations('Common');
  const roles = useTranslations('Roles');
  const roleDescriptions = useTranslations('RoleDescriptions');
  const router = useRouter();
  const [serverError, setServerError] = useState<string>();
  const form = useForm<UpdateProfileInput>({
    resolver: zodResolver(updateProfileSchema),
    defaultValues: { fullName },
  });

  async function onSubmit(values: UpdateProfileInput) {
    setServerError(undefined);
    const formData = new FormData();
    formData.set('locale', locale);
    formData.set('fullName', values.fullName);

    const result: AuthActionState = await updateProfileAction(initialAuthState, formData);

    if (result.status === 'error') {
      setServerError(result.code);
      if (result.fieldErrors?.fullName) {
        form.setError('fullName', { message: result.fieldErrors.fullName });
      }
      return;
    }

    toast.success(t('saved'));
    form.reset(values);
    router.refresh();
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <label className="text-sm font-medium" htmlFor="profile-email">
            {t('email')}
          </label>
          <div className="relative">
            <Input
              id="profile-email"
              value={email}
              readOnly
              disabled
              dir="ltr"
              className="ps-9"
            />
            <Mail className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-muted-foreground" />
          </div>
          <p className="text-xs text-muted-foreground">{t('emailHint')}</p>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium">{t('role')}</p>
          <div className="flex items-start gap-3 rounded-lg border bg-muted/30 p-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <ShieldCheck className="size-4" />
            </span>
            <div className="min-w-0 space-y-1">
              <Badge variant="secondary">{roles(role)}</Badge>
              <p className="text-xs leading-5 text-muted-foreground">
                {roleDescriptions(role)}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-md">
        <ActionError code={serverError} />
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="max-w-md space-y-4" noValidate>
          <FormField
            control={form.control}
            name="fullName"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('fullName')}</FormLabel>
                <FormControl>
                  <Input
                    autoComplete="name"
                    placeholder={t('fullNamePlaceholder')}
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <SubmitButton pending={form.formState.isSubmitting} pendingLabel={common('saving')}>
            {common('save')}
          </SubmitButton>
        </form>
      </Form>
    </div>
  );
}
