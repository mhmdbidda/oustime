'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SubmitButton } from '@/components/submit-button';
import { ActionError } from '@/components/action-error';
import { OrgLogoUpload } from '@/components/org-logo-upload';
import { updateOrganizationAction } from '@/lib/actions/settings';
import { initialAuthState } from '@/lib/actions/types';
import {
  updateOrganizationSchema,
  type UpdateOrganizationInput,
} from '@/lib/validations';
import { isLocale } from '@/lib/locale';
import type { Organization } from '@/types/database';

type OrganizationFormProps = {
  organization: Organization;
};

export function OrganizationForm({ organization }: OrganizationFormProps) {
  const locale = useLocale();
  const t = useTranslations('Settings.organization');
  const common = useTranslations('Common');
  const router = useRouter();
  const [serverError, setServerError] = useState<string>();
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const defaultLocale = isLocale(organization.primary_locale)
    ? organization.primary_locale
    : 'en';
  const form = useForm<UpdateOrganizationInput>({
    resolver: zodResolver(updateOrganizationSchema),
    defaultValues: {
      organizationId: organization.id,
      name: organization.name,
      nameAr: organization.name_ar ?? '',
      slug: organization.slug,
      locale: defaultLocale,
    },
  });

  const watchedName = form.watch('name');
  const watchedNameAr = form.watch('nameAr');

  async function onSubmit(values: UpdateOrganizationInput) {
    setServerError(undefined);
    const formData = new FormData();
    formData.set('locale', locale);
    formData.set('name', values.name);
    if (values.nameAr) {
      formData.set('nameAr', values.nameAr);
    }
    formData.set('slug', values.slug);
    formData.set('primaryLocale', values.locale);
    if (logoFile) {
      formData.set('logo', logoFile);
    } else if (removeLogo) {
      formData.set('removeLogo', '1');
    }

    const result = await updateOrganizationAction(initialAuthState, formData);

    if (result.status === 'error') {
      setServerError(result.code);

      if (result.fieldErrors?.['logo']) {
        setLogoError(result.fieldErrors['logo']);
      }

      for (const [field, message] of Object.entries(result.fieldErrors ?? {})) {
        if (field === 'name' || field === 'nameAr' || field === 'slug' || field === 'locale') {
          form.setError(field, { message });
        }
      }

      return;
    }

    toast.success(t('saved'));
    setLogoFile(null);
    setRemoveLogo(false);
    setLogoError(null);
    form.reset(values);
    router.refresh();
  }

  return (
    <div className="max-w-xl space-y-5">
      <ActionError code={serverError} />
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <input type="hidden" {...form.register('organizationId')} />

          <FormField
            control={form.control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('name')}</FormLabel>
                <FormControl>
                  <Input placeholder={t('namePlaceholder')} {...field} />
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
                  {t('nameAr')}{' '}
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
                <FormLabel>{t('slug')}</FormLabel>
                <FormControl>
                  <Input
                    dir="ltr"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder="university-slug"
                    {...field}
                    onChange={(event) => field.onChange(event.target.value.toLowerCase())}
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
                <FormLabel>{t('locale')}</FormLabel>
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
            name={watchedName || organization.name}
            nameAr={watchedNameAr || null}
            locale={locale}
            currentLogoUrl={organization.logo_url}
            file={logoFile}
            onFileChange={setLogoFile}
            remove={removeLogo}
            onRemoveChange={setRemoveLogo}
            error={logoError}
            onError={setLogoError}
          />

          <SubmitButton pending={form.formState.isSubmitting} pendingLabel={common('saving')}>
            {common('save')}
          </SubmitButton>
        </form>
      </Form>
    </div>
  );
}
