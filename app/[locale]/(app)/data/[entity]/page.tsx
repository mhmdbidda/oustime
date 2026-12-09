import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Database, ShieldAlert } from 'lucide-react';
import { EmptyState } from '@/components/empty-state';
import { RetryButton } from '@/components/retry-button';
import { SupabaseNotice } from '@/components/supabase-notice';
import { ResourceView } from '@/components/data/resource-view';
import { requireSession } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { canEditData } from '@/lib/permissions';
import { getEntityDefinition } from '@/lib/data/entities';
import {
  buildSelectOptions,
  type DataTranslate,
} from '@/lib/data/options';
import {
  getDataLookups,
  listEntityRows,
} from '@/lib/supabase/queries/data';
import { isLocale, localePath } from '@/lib/locale';
import {
  isDataEntity,
  type ResourcePageData,
} from '@/lib/data/types';

const PAGE_SIZE = 20;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; entity: string }>;
}): Promise<Metadata> {
  const { locale, entity } = await params;
  const t = await getTranslations({ locale, namespace: 'Data' });

  if (!isDataEntity(entity)) {
    return { title: t('title') };
  }

  return { title: t(`entities.${entity}.title`) };
}

export default async function DataEntityPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; entity: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale, entity: entityParam } = await params;
  const query = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations('Data');
  const common = await getTranslations('Common');
  const resolvedLocale = isLocale(locale) ? locale : 'en';

  const translate: DataTranslate = (key, values) =>
    t(key as 'title', values);

  if (!isDataEntity(entityParam)) {
    return (
      <EmptyState
        icon={Database}
        title={t('notFoundTitle')}
        description={t('notFoundDescription')}
      />
    );
  }

  const entity = entityParam;
  const definition = getEntityDefinition(entity);

  if (!env.isSupabaseConfigured) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <h1 className="text-2xl font-bold tracking-tight">{t(`entities.${entity}.title`)}</h1>
        <SupabaseNotice />
        <EmptyState icon={Database} title={t('loadError')} />
      </div>
    );
  }

  const context = await requireSession(locale, { returnPath: `/data/${entity}` });

  if (!context.active || !context.role) {
    redirect(localePath(locale, '/onboarding'));
  }

  const organizationId = context.active.organization.id;
  const pageParam = Number(Array.isArray(query['page']) ? query['page'][0] : query['page']);
  const page = Number.isFinite(pageParam) && pageParam > 0 ? Math.floor(pageParam) : 1;
  const searchQuery = String(
    (Array.isArray(query['q']) ? query['q'][0] : query['q']) ?? '',
  );
  const filters: Record<string, string> = {};

  for (const filter of definition.filters) {
    const raw = query[filter.key];
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (value) {
      filters[filter.key] = value;
    }
  }

  const lookups = await getDataLookups(organizationId);
  const result = await listEntityRows(
    { organizationId, page, pageSize: PAGE_SIZE, query: searchQuery, filters },
    lookups,
    resolvedLocale,
    translate,
    entity,
  );

  if (result.status === 'error') {
    return (
      <div className="surface mx-auto flex max-w-xl flex-col items-center gap-4 px-6 py-12 text-center">
        <div className="flex size-12 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
          <ShieldAlert className="size-6" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-xl font-semibold">{t('errorTitle')}</h1>
          <p className="text-sm text-muted-foreground">{t('loadError')}</p>
        </div>
        <RetryButton label={common('retry')} />
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(result.total / PAGE_SIZE));

  const pageData: ResourcePageData = {
    entity,
    title: t(`entities.${entity}.title`),
    description: t(definition.descriptionKey as 'title'),
    singular: t(definition.singularKey as 'title'),
    searchPlaceholder: t(definition.searchPlaceholderKey as 'title'),
    searchQuery,
    searchable: definition.searchColumns.length > 0 || definition.searchRelations.length > 0,
    emptyTitle: t(definition.emptyTitleKey as 'title'),
    emptyDescription: t(definition.emptyDescriptionKey as 'title'),
    deleteDescription: t(definition.deleteDescriptionKey as 'title'),
    deleteWarning: definition.deleteWarningKey
      ? t(definition.deleteWarningKey as 'title')
      : undefined,
    addLabel: t('actions.add'),
    columns: definition.columns.map((column) => ({
      key: column.key,
      label: t(column.labelKey as 'title'),
      className: column.className,
    })),
    fields: definition.fields.map((field) => ({
      name: field.name,
      label: t(field.labelKey as 'title'),
      kind: field.kind,
      required: Boolean(field.required),
      options: field.options
        ? buildSelectOptions(field.options, lookups, resolvedLocale, translate)
        : [],
      placeholder: field.placeholderKey
        ? t(field.placeholderKey as 'title')
        : undefined,
      help: field.helpKey ? t(field.helpKey as 'title') : undefined,
      min: field.min,
      max: field.max,
      step: field.step,
      dir: field.dir,
      colSpan: field.colSpan ?? 1,
      defaultValue: field.defaultValue,
    })),
    filters: definition.filters.map((filter) => ({
      key: filter.key,
      label: t(filter.labelKey as 'title'),
      allLabel: t('actions.all'),
      options: buildSelectOptions(filter.options, lookups, resolvedLocale, translate),
      value: filters[filter.key] ?? '',
    })),
    rows: result.rows,
    total: result.total,
    page: Math.min(page, totalPages),
    pageSize: PAGE_SIZE,
    totalPages,
    canEdit: canEditData(context.role),
  };

  return <ResourceView data={pageData} />;
}
