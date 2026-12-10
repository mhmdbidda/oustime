import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ArrowLeft, Database } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/empty-state';
import { SupabaseNotice } from '@/components/supabase-notice';
import { ImportWizard, type ImportWizardEntity } from '@/components/data/import-wizard';
import { Link } from '@/i18n/navigation';
import { isAiConfigured } from '@/lib/ai/config';
import { requireSession } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { canEditData } from '@/lib/permissions';
import { getEntityDefinition } from '@/lib/data/entities';
import { importDefinitions } from '@/lib/data/import-fields';
import { localePath } from '@/lib/locale';
import { DATA_ENTITIES } from '@/lib/data/types';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Data.import' });
  return { title: t('title') };
}

export default async function DataImportPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('Data');
  const importT = await getTranslations('Data.import');

  if (!env.isSupabaseConfigured) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <SupabaseNotice />
        <EmptyState icon={Database} title={importT('title')} description={t('loadError')} />
      </div>
    );
  }

  const context = await requireSession(locale, { returnPath: '/data/import' });

  if (!context.active || !context.role) {
    redirect(localePath(locale, '/onboarding'));
  }

  const canEdit = canEditData(context.role);

  const entities: ImportWizardEntity[] = DATA_ENTITIES.map((entity) => {
    const definition = getEntityDefinition(entity);

    return {
      value: entity,
      label: t(`entities.${entity}.title`),
      description: t(definition.descriptionKey as 'title'),
      fields: importDefinitions[entity].map((field) => ({
        key: field.key,
        label: t(field.labelKey as 'title'),
        help: field.helpKey ? t(field.helpKey as 'title') : undefined,
        required: field.required,
      })),
    };
  });

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <Button variant="ghost" size="sm" className="-ms-2" asChild>
          <Link href="/data">
            <ArrowLeft className="size-4 rtl:rotate-180" />
            {t('actions.backToOverview')}
          </Link>
        </Button>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{importT('title')}</h1>
        <p className="text-sm text-muted-foreground">{importT('description')}</p>
      </div>

      {!canEdit ? (
        <Alert>
          <AlertDescription>{t('readOnly')}</AlertDescription>
        </Alert>
      ) : (
        <ImportWizard entities={entities} aiConfigured={isAiConfigured()} />
      )}
    </div>
  );
}
