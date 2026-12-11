'use client';

import { useActionState, useEffect, useRef, useState, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { cn, formatDate } from '@/lib/utils';
import { useErrorMessage } from '@/lib/hooks/use-error-message';
import { deleteEntityAction, saveEntityAction } from '@/lib/actions/data';
import {
  initialEntityFormState,
  type EntityFormState,
} from '@/lib/data/schemas';
import type {
  DataCell,
  DataRow,
  ResourceField,
  ResourcePageData,
} from '@/lib/data/types';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { EmptyIllustration } from '@/components/empty-illustration';
import { Textarea } from '@/components/ui/textarea';
import { ActionError } from '@/components/action-error';
import { FieldError } from '@/components/field-error';

const selectClass =
  'flex h-10 w-full items-center rounded-lg border border-input transition-colors hover:border-teal-300 dark:hover:border-teal-700 bg-background px-3 py-2 text-sm shadow-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

function cellDisplayName(row: DataRow): string {
  const first = Object.values(row.cells)[0];
  if (!first) return row.id;
  if (first.kind === 'list') return first.values[0] ?? row.id;
  if (first.kind === 'boolean') return row.id;
  return first.value || row.id;
}

function CellValue({ cell, locale }: { cell: DataCell | undefined; locale: string }) {
  const t = useTranslations('Data');

  if (!cell) {
    return <span className="text-muted-foreground">—</span>;
  }

  switch (cell.kind) {
    case 'text':
      return (
        <span
          dir={cell.dir}
          className={cn('block truncate', cell.muted && 'text-muted-foreground')}
          title={cell.value || undefined}
        >
          {cell.value || '—'}
        </span>
      );
    case 'badge':
      return (
        <Badge variant={cell.tone as BadgeProps['variant']} className="whitespace-nowrap">
          {cell.value}
        </Badge>
      );
    case 'boolean':
      return cell.value ? (
        <Badge variant="success" className="gap-1">
          <Check className="size-3" />
          {t('values.yes')}
        </Badge>
      ) : (
        <Badge variant="outline">{t('values.no')}</Badge>
      );
    case 'list':
      return cell.values.length === 0 ? (
        <span className="text-muted-foreground">—</span>
      ) : (
        <span className="flex flex-wrap gap-1">
          {cell.values.slice(0, 3).map((value) => (
            <Badge key={value} variant="secondary" className="whitespace-nowrap">
              {value}
            </Badge>
          ))}
          {cell.values.length > 3 ? (
            <Badge variant="outline">+{cell.values.length - 3}</Badge>
          ) : null}
        </span>
      );
    case 'date':
      return (
        <span className="whitespace-nowrap text-muted-foreground">
          {formatDate(cell.value, locale, { dateStyle: 'medium' })}
        </span>
      );
  }
}

type EntityDialogProps = {
  data: ResourcePageData;
  row: DataRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

function fieldStringValue(field: ResourceField, row: DataRow | null): string {
  const current = row?.values[field.name];

  if (typeof current === 'string' || typeof current === 'number') {
    return String(current);
  }

  if (typeof field.defaultValue === 'string' || typeof field.defaultValue === 'number') {
    return String(field.defaultValue);
  }

  return '';
}

function fieldChecked(field: ResourceField, row: DataRow | null): boolean {
  const current = row?.values[field.name];

  if (typeof current === 'boolean') {
    return current;
  }

  return field.defaultValue === true;
}

function listFieldValues(field: ResourceField, row: DataRow | null): string[] {
  const current = row?.values[field.name];

  if (Array.isArray(current)) {
    return current.map((entry) => String(entry));
  }

  if (Array.isArray(field.defaultValue)) {
    return field.defaultValue.map((entry) => String(entry));
  }

  return [];
}

function EntityDialog({ data, row, open, onOpenChange }: EntityDialogProps) {
  const t = useTranslations('Data');
  const common = useTranslations('Common');
  const locale = useLocale();
  const router = useRouter();
  const [state, formAction, pending] = useActionState<EntityFormState, FormData>(
    saveEntityAction,
    initialEntityFormState,
  );
  const handled = useRef(false);

  useEffect(() => {
    if (state.status === 'success' && !handled.current) {
      handled.current = true;
      onOpenChange(false);
      toast.success(row ? t('status.updated') : t('status.created'));
      router.refresh();
    }
  }, [state.status, onOpenChange, row, router, t]);

  const errorMessage = state.status === 'error' ? state.code : undefined;

  const toggleKinds = new Set(['checkbox', 'days', 'multiselect']);
  const fieldGroups = [
    {
      key: 'basics',
      label: t('formSections.basics'),
      fields: data.fields.filter((field) => !toggleKinds.has(field.kind)),
    },
    {
      key: 'options',
      label: t('formSections.options'),
      fields: data.fields.filter((field) => toggleKinds.has(field.kind)),
    },
  ].filter((group) => group.fields.length > 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {row
              ? t('forms.editTitle', { singular: data.singular })
              : t('forms.createTitle', { singular: data.singular })}
          </DialogTitle>
          <DialogDescription>
            {row ? t('forms.editDescription') : t('forms.createDescription')}
          </DialogDescription>
        </DialogHeader>

        <form action={formAction} className="space-y-4">
          <input type="hidden" name="entity" value={data.entity} />
          <input type="hidden" name="locale" value={locale} />
          {row ? <input type="hidden" name="id" value={row.id} /> : null}

          {errorMessage ? <ActionError code={errorMessage} /> : null}

          {fieldGroups.map((group) => (
            <section key={group.key} className="space-y-3" aria-label={group.label}>
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <span aria-hidden="true" className="h-4 w-1 rounded-full bg-gold-500" />
                {group.label}
              </h3>
              <div className="grid gap-4 sm:grid-cols-2">
                {group.fields.map((field) => {
              const fieldError = state.fieldErrors?.[field.name];
              const id = `field-${field.name}`;

              if (field.kind === 'checkbox') {
                return (
                  <div
                    key={field.name}
                    className={cn(
                      'flex items-start gap-2.5 rounded-lg border p-3',
                      field.colSpan === 2 && 'sm:col-span-2',
                    )}
                  >
                    <Checkbox
                      id={id}
                      name={field.name}
                      defaultChecked={fieldChecked(field, row)}
                    />
                    <div className="space-y-0.5">
                      <Label htmlFor={id}>{field.label}</Label>
                      {field.help ? (
                        <p className="text-xs text-muted-foreground">{field.help}</p>
                      ) : null}
                      <FieldError message={fieldError} />
                    </div>
                  </div>
                );
              }

              if (field.kind === 'days') {
                const selected = listFieldValues(field, row);
                return (
                  <div
                    key={field.name}
                    className={cn('space-y-2', field.colSpan === 2 && 'sm:col-span-2')}
                  >
                    <Label>{field.label}</Label>
                    <div className="flex flex-wrap gap-2">
                      {[0, 1, 2, 3, 4, 5, 6].map((day) => (
                        <label
                          key={day}
                          className="flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-sm"
                        >
                          <Checkbox
                            name={field.name}
                            value={String(day)}
                            defaultChecked={selected.includes(String(day))}
                          />
                          {t(`options.weekday.${day}`)}
                        </label>
                      ))}
                    </div>
                    {field.help ? (
                      <p className="text-xs text-muted-foreground">{field.help}</p>
                    ) : null}
                    <FieldError message={fieldError} />
                  </div>
                );
              }

              if (field.kind === 'multiselect') {
                const selected = listFieldValues(field, row);
                return (
                  <div
                    key={field.name}
                    className={cn('space-y-2', field.colSpan === 2 && 'sm:col-span-2')}
                  >
                    <Label>
                      {field.label}
                      {field.required ? (
                        <span className="text-destructive"> *</span>
                      ) : null}
                    </Label>
                    <div className="max-h-44 space-y-1 overflow-y-auto rounded-lg border p-2">
                      {field.options.length === 0 ? (
                        <p className="px-2 py-1 text-sm text-muted-foreground">
                          {t('values.none')}
                        </p>
                      ) : (
                        field.options.map((option) => (
                          <label
                            key={option.value}
                            className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted"
                          >
                            <Checkbox
                              name={field.name}
                              value={option.value}
                              defaultChecked={selected.includes(option.value)}
                            />
                            <span className="truncate">{option.label}</span>
                          </label>
                        ))
                      )}
                    </div>
                    <FieldError message={fieldError} />
                  </div>
                );
              }

              return (
                <div
                  key={field.name}
                  className={cn('space-y-1.5', field.colSpan === 2 && 'sm:col-span-2')}
                >
                  <Label htmlFor={id}>
                    {field.label}
                    {field.required ? <span className="text-destructive"> *</span> : null}
                  </Label>

                  {field.kind === 'select' ? (
                    <select
                      id={id}
                      name={field.name}
                      required={field.required}
                      defaultValue={fieldStringValue(field, row)}
                      className={selectClass}
                    >
                      {!field.required ? (
                        <option value="">{field.placeholder ?? ''}</option>
                      ) : null}
                      {field.options.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  ) : field.kind === 'textarea' ? (
                    <Textarea
                      id={id}
                      name={field.name}
                      required={field.required}
                      defaultValue={fieldStringValue(field, row)}
                      rows={3}
                      dir={field.dir}
                    />
                  ) : (
                    <Input
                      id={id}
                      name={field.name}
                      type={field.kind}
                      required={field.required}
                      defaultValue={fieldStringValue(field, row)}
                      placeholder={field.placeholder}
                      min={field.min}
                      max={field.max}
                      step={field.step}
                      dir={field.dir}
                    />
                  )}

                  {field.help ? (
                    <p className="text-xs text-muted-foreground">{field.help}</p>
                  ) : null}
                  <FieldError message={fieldError} />
                </div>
                );
                })}
              </div>
            </section>
          ))}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              {common('cancel')}
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? t('actions.saving') : row ? t('actions.save') : t('actions.create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ResourceView({ data }: { data: ResourcePageData }) {
  const t = useTranslations('Data');
  const common = useTranslations('Common');
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const errorMessage = useErrorMessage();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogSession, setDialogSession] = useState(0);
  const [editingRow, setEditingRow] = useState<DataRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DataRow | null>(null);
  const [deleting, startDelete] = useTransition();
  const [hiddenColumns, setHiddenColumns] = useState<string[]>([]);
  const [density, setDensity] = useState<'comfortable' | 'compact'>('comfortable');

  const prefsKey = `data-prefs-${data.entity}`;

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(prefsKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        hiddenColumns?: unknown;
        density?: unknown;
      };
      if (Array.isArray(parsed.hiddenColumns)) {
        setHiddenColumns(
          parsed.hiddenColumns.filter(
            (value): value is string =>
              typeof value === 'string' && data.columns.some((column) => column.key === value),
          ),
        );
      }
      if (parsed.density === 'compact' || parsed.density === 'comfortable') {
        setDensity(parsed.density);
      }
    } catch {
      // Preferences are optional; malformed storage falls back to defaults.
    }
    // Load once per entity view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.entity]);

  useEffect(() => {
    try {
      window.localStorage.setItem(prefsKey, JSON.stringify({ hiddenColumns, density }));
    } catch {
      // Ignore unavailable storage.
    }
  }, [prefsKey, hiddenColumns, density]);

  const visibleColumns = data.columns.filter((column) => !hiddenColumns.includes(column.key));
  const compact = density === 'compact';

  function toggleColumn(columnKey: string, visible: boolean) {
    setHiddenColumns((previous) => {
      const next = visible
        ? previous.filter((key) => key !== columnKey)
        : [...previous, columnKey];
      // Always keep at least one data column visible.
      if (next.length >= data.columns.length) {
        return previous;
      }
      return next;
    });
  }

  function navigate(params: Record<string, string>) {
    const search = new URLSearchParams();

    for (const filter of data.filters) {
      if (filter.value) search.set(filter.key, filter.value);
    }
    if (data.searchQuery) search.set('q', data.searchQuery);
    search.set('page', String(data.page));

    for (const [key, value] of Object.entries(params)) {
      if (value) {
        search.set(key, value);
      } else {
        search.delete(key);
      }
    }

    const query = search.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  }

  function handleSearch(formData: FormData) {
    const q = String(formData.get('q') ?? '').trim();
    navigate({ q, page: '1' });
  }

  function handleDelete() {
    if (!deleteTarget) {
      return;
    }

    startDelete(async () => {
      const result = await deleteEntityAction({
        entity: data.entity,
        id: deleteTarget.id,
      });

      if (result.ok) {
        toast.success(t('status.deleted'));
        setDeleteTarget(null);
        router.refresh();
      } else {
        toast.error(errorMessage(result.code));
      }
    });
  }

  const filtered = data.searchQuery || data.filters.some((f) => f.value);
  const hasRows = data.rows.length > 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{data.title}</h1>
          <p className="text-sm text-muted-foreground">{data.description}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" asChild>
            <Link href="/data/import">{t('actions.importData')}</Link>
          </Button>
          {data.canEdit ? (
            <Button
              onClick={() => {
                setEditingRow(null);
                setDialogSession((v) => v + 1);
                setDialogOpen(true);
              }}
            >
              <Plus className="size-4" />
              {data.addLabel}
            </Button>
          ) : null}
        </div>
      </div>

      {!data.canEdit ? (
        <Alert>
          <AlertDescription>{t('readOnly')}</AlertDescription>
        </Alert>
      ) : null}

      <div className="surface space-y-3 p-3">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
          {data.searchable ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                handleSearch(new FormData(event.currentTarget));
              }}
              className="flex flex-1 gap-2"
            >
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  name="q"
                  type="search"
                  defaultValue={data.searchQuery}
                  placeholder={data.searchPlaceholder}
                  className="rounded-xl ps-9 pe-9 shadow-none"
                  aria-label={t('actions.search')}
                />
                {data.searchQuery ? (
                  <button
                    type="button"
                    aria-label={t('toolbar.clearSearch')}
                    title={t('toolbar.clearSearch')}
                    onClick={() => navigate({ q: '', page: '1' })}
                    className="absolute end-2 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="size-3.5" />
                  </button>
                ) : null}
              </div>
              <Button type="submit" variant="secondary">
                {t('actions.search')}
              </Button>
            </form>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            {data.filters.map((filter) => (
              <select
                key={filter.key}
                aria-label={filter.label}
                className={cn(selectClass, 'w-auto min-w-36 rounded-xl')}
                value={filter.value}
                onChange={(event) =>
                  navigate({ [filter.key]: event.target.value, page: '1' })
                }
              >
                <option value="">{filter.allLabel}</option>
                {filter.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            ))}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="outline" size="sm" className="gap-1.5">
                  <SlidersHorizontal className="size-4" />
                  {t('toolbar.columns')}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>{t('toolbar.columns')}</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {data.columns.map((column) => {
                  const visible = !hiddenColumns.includes(column.key);
                  return (
                    <DropdownMenuItem
                      key={column.key}
                      disabled={visible && visibleColumns.length <= 1}
                      onSelect={(event) => {
                        event.preventDefault();
                        toggleColumn(column.key, visible);
                      }}
                      className="gap-2.5"
                    >
                      <Checkbox
                        checked={visible}
                        tabIndex={-1}
                        aria-hidden="true"
                        className="pointer-events-none"
                      />
                      <span className="min-w-0 flex-1 truncate">{column.label}</span>
                      {visible ? <Check className="size-3.5 text-gold-600 dark:text-gold-400" /> : null}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>

            <div
              role="group"
              aria-label={t('toolbar.density')}
              className="flex items-center rounded-xl bg-teal-50 p-1 dark:bg-teal-900/40"
            >
              {(['comfortable', 'compact'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={density === value}
                  onClick={() => setDensity(value)}
                  className={cn(
                    'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    density === value
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {t(`toolbar.${value}`)}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filtered ? (
          <div className="flex flex-wrap items-center gap-1.5" aria-label={t('actions.filters')}>
            {data.searchQuery ? (
              <Badge variant="gold" className="gap-1.5 py-1">
                <span>
                  {t('actions.search')}: <span dir="auto">{data.searchQuery}</span>
                </span>
                <button
                  type="button"
                  aria-label={t('toolbar.clearSearch')}
                  onClick={() => navigate({ q: '', page: '1' })}
                  className="rounded-full transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="size-3" />
                </button>
              </Badge>
            ) : null}
            {data.filters
              .filter((filter) => filter.value)
              .map((filter) => {
                const selected = filter.options.find((option) => option.value === filter.value);
                return (
                  <Badge key={filter.key} variant="gold" className="gap-1.5 py-1">
                    <span>
                      {filter.label}: {selected?.label ?? filter.value}
                    </span>
                    <button
                      type="button"
                      aria-label={`${t('actions.clearFilters')}: ${filter.label}`}
                      onClick={() => navigate({ [filter.key]: '', page: '1' })}
                      className="rounded-full transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <X className="size-3" />
                    </button>
                  </Badge>
                );
              })}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => router.push(pathname)}
            >
              <X className="size-4" />
              {t('actions.clearFilters')}
            </Button>
          </div>
        ) : null}
      </div>

      {!hasRows ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed px-6 py-12 text-center">
          <EmptyIllustration variant={filtered ? 'graph' : 'calendar'} className="mb-1" />
          <p className="font-semibold">
            {filtered ? t('noResultsTitle') : data.emptyTitle}
          </p>
          <p className="max-w-md text-sm text-muted-foreground">
            {filtered ? t('noResultsDescription') : data.emptyDescription}
          </p>
          {filtered ? (
            <Button
              type="button"
              variant="outline"
              className="mt-2"
              onClick={() => router.push(pathname)}
            >
              {t('actions.clearFilters')}
            </Button>
          ) : data.canEdit ? (
            <Button
              className="mt-2"
              onClick={() => {
                setEditingRow(null);
                setDialogSession((v) => v + 1);
                setDialogOpen(true);
              }}
            >
              <Plus className="size-4" />
              {data.addLabel}
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="max-h-[calc(100dvh-16rem)] overflow-auto rounded-2xl border bg-background shadow-soft">
          <table className="w-full caption-bottom border-collapse text-sm tabular-nums">
            <thead className="sticky top-0 z-10 bg-teal-50 shadow-[0_1px_0_hsl(var(--border))] dark:bg-teal-950">
              <tr>
                {visibleColumns.map((column) => (
                  <th
                    key={column.key}
                    scope="col"
                    className={cn(
                      'h-11 px-3 text-start align-middle text-xs font-semibold uppercase tracking-wide text-muted-foreground',
                      column.className,
                    )}
                  >
                    {column.label}
                  </th>
                ))}
                {data.canEdit ? (
                  <th
                    scope="col"
                    className="h-11 w-16 px-3 text-end align-middle text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                  >
                    <span className="sr-only">{common('actions')}</span>
                    <span aria-hidden="true">···</span>
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row) => (
                <tr
                  key={row.id}
                  className="border-b border-border/60 transition-colors last:border-0 hover:bg-teal-50/60 dark:hover:bg-teal-900/25"
                >
                  {visibleColumns.map((column) => (
                    <td
                      key={column.key}
                      className={cn(
                        'align-middle',
                        compact ? 'px-3 py-1.5 text-[13px]' : 'px-3 py-3',
                        column.className,
                      )}
                    >
                      <CellValue cell={row.cells[column.key]} locale={locale} />
                    </td>
                  ))}
                  {data.canEdit ? (
                    <td className={cn('align-middle', compact ? 'px-2 py-1.5' : 'px-2 py-3')}>
                      <div className="flex justify-end">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={`${t('toolbar.rowActions')}: ${cellDisplayName(row)}`}
                              className="size-8"
                            >
                              <MoreHorizontal className="size-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-48">
                            <DropdownMenuLabel className="truncate">
                              {cellDisplayName(row)}
                            </DropdownMenuLabel>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onSelect={() => {
                                setEditingRow(row);
                                setDialogSession((v) => v + 1);
                                setDialogOpen(true);
                              }}
                            >
                              <Pencil className="size-4" />
                              {t('actions.edit')}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              className="text-destructive focus:bg-destructive/10 focus:text-destructive"
                              onSelect={() => setDeleteTarget(row)}
                            >
                              <Trash2 className="size-4" />
                              {t('actions.delete')}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data.total > 0 ? (
        <div className="flex flex-col items-center justify-between gap-2 sm:flex-row">
          <p className="text-xs text-muted-foreground">
            {t('status.showing', { count: data.total })} ·{' '}
            {t('status.pageOf', { page: data.page, total: data.totalPages })}
          </p>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={data.page <= 1}
              onClick={() => navigate({ page: String(data.page - 1) })}
            >
              <ChevronLeft className="size-4 rtl:rotate-180" />
              {t('actions.previous')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={data.page >= data.totalPages}
              onClick={() => navigate({ page: String(data.page + 1) })}
            >
              {t('actions.next')}
              <ChevronRight className="size-4 rtl:rotate-180" />
            </Button>
          </div>
        </div>
      ) : null}

      <EntityDialog
        key={`${data.entity}-${dialogSession}`}
        data={data}
        row={editingRow}
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) setEditingRow(null);
        }}
      />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleteTarget
                ? t('delete.title', { name: cellDisplayName(deleteTarget) })
                : ''}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {data.deleteDescription}
              {data.deleteWarning ? (
                <span className="mt-2 block font-medium text-destructive">
                  {data.deleteWarning}
                </span>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>{common('cancel')}</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              disabled={deleting}
              onClick={handleDelete}
            >
              {deleting ? t('delete.deleting') : t('delete.confirm')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
