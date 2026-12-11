'use client';

import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useLocale, useTranslations } from 'next-intl';
import { Building2, LogOut, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ActionError } from '@/components/action-error';
import { OrgLogoUpload } from '@/components/org-logo-upload';
import { SubmitButton } from '@/components/submit-button';
import { createOrganizationAction, signOutAction } from '@/lib/actions/auth';
import { initialOnboardingState, type OnboardingActionState } from '@/lib/actions/types';
import { createOrganizationSchema, type CreateOrganizationInput } from '@/lib/validations';
import type { Locale } from '@/i18n/routing';
import { isLocale } from '@/lib/locale';
import { suggestSlug } from '@/lib/utils';

export function OnboardingForm({
  email,
  defaultName,
}: {
  email: string;
  defaultName: string;
}) {
  const locale = useLocale();
  const t = useTranslations('Auth.onboarding');
  const common = useTranslations('Common');
  const preferredLocale: Locale = isLocale(locale) ? locale : 'en';
  const [serverState, setServerState] = useState<OnboardingActionState>(initialOnboardingState);
  const [slugEdited, setSlugEdited] = useState(false);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);

  const form = useForm<CreateOrganizationInput>({
    resolver: zodResolver(createOrganizationSchema),
    defaultValues: {
      name: defaultName,
      nameAr: '',
      slug: defaultName ? suggestSlug(defaultName) : '',
      locale: preferredLocale,
    },
  });

  const name = form.watch('name');
  const nameAr = form.watch('nameAr');

  useEffect(() => {
    if (slugEdited) {
      return;
    }

    const trimmed = name.trim();
    form.setValue('slug', trimmed.length >= 2 ? suggestSlug(trimmed) : '', {
      shouldValidate: false,
    });
  }, [name, slugEdited, form]);

  async function onSubmit(values: CreateOrganizationInput) {
    setServerState(initialOnboardingState);

    const formData = new FormData();
    formData.set('locale', values.locale);
    formData.set('name', values.name);
    if (values.nameAr) {
      formData.set('nameAr', values.nameAr);
    }
    formData.set('slug', values.slug);
    if (logoFile) {
      formData.set('logo', logoFile);
    }

    const result = await createOrganizationAction(initialOnboardingState, formData);

    if (result.status === 'error') {
      setServerState(result);

      if (result.fieldErrors?.['logo']) {
        setLogoError(result.fieldErrors['logo']);
      }

      for (const [field, message] of Object.entries(result.fieldErrors ?? {})) {
        if (field in values) {
          form.setError(field as keyof CreateOrganizationInput, { message });
        }
      }
    }
  }

  return (
    <div className="space-y-6">
      <ol className="flex items-center gap-2" aria-label={t('steps')}>
        {[
          { label: t('stepOrganization'), state: 'done' },
          { label: t('stepLogo'), state: 'done' },
          { label: t('stepLanguage'), state: 'done' },
        ].map((step, index) => (
          <li key={step.label} className="flex flex-1 items-center gap-2">
            <span
              aria-hidden="true"
              className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold tabular-nums text-primary-foreground shadow-soft"
            >
              {index + 1}
            </span>
            <span className="truncate text-xs font-semibold sm:text-sm">{step.label}</span>
            {index < 2 ? (
              <span aria-hidden="true" className="h-0.5 min-w-3 flex-1 rounded-full bg-gold-500/70" />
            ) : null}
          </li>
        ))}
      </ol>

      <div className="flex items-start gap-3 rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">
        <Building2 className="mt-0.5 size-4 shrink-0 text-primary" />
        <span>{t('signedInAs', { email })}</span>
      </div>

      <ActionError code={serverState.status === 'error' ? serverState.code : undefined} />

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <FormField
            control={form.control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('nameLabel')}</FormLabel>
                <FormControl>
                  <Input placeholder={t('namePlaceholder')} autoComplete="organization" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="nameAr"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  {t('nameArLabel')}{' '}
                  <span className="text-xs font-normal text-muted-foreground">
                    ({common('optional')})
                  </span>
                </FormLabel>
                <FormControl>
                  <Input dir="rtl" placeholder={t('nameArPlaceholder')} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="slug"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('slugLabel')}</FormLabel>
                <FormControl>
                  <Input
                    dir="ltr"
                    placeholder={t('slugPlaceholder')}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    {...field}
                    onChange={(event) => {
                      setSlugEdited(true);
                      field.onChange(event.target.value.toLowerCase());
                    }}
                  />
                </FormControl>
                <FormDescription>{t('slugHint')}</FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="locale"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('localeLabel')}</FormLabel>
                <Select value={field.value} onValueChange={field.onChange}>
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="en">{common('english')}</SelectItem>
                    <SelectItem value="ar">{common('arabic')}</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />

          <OrgLogoUpload
            name={name || t('namePlaceholder')}
            nameAr={nameAr || null}
            locale={locale}
            currentLogoUrl={null}
            file={logoFile}
            onFileChange={setLogoFile}
            remove={false}
            onRemoveChange={() => undefined}
            error={logoError}
            onError={setLogoError}
          />

          <SubmitButton pending={form.formState.isSubmitting} pendingLabel={t('submitting')}>
            <Sparkles className="size-4" />
            {t('submit')}
          </SubmitButton>
        </form>
      </Form>

      <form action={signOutAction} className="pt-2">
        <input type="hidden" name="locale" value={locale} />
        <Button type="submit" variant="ghost" size="sm" className="w-full">
          <LogOut className="size-4 rtl:rotate-180" />
          {t('signOut')}
        </Button>
      </form>
    </div>
  );
}
