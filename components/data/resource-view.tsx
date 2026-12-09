'use client';

import { useActionState, useEffect, useRef, useState, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  Search,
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { ActionError } from '@/components/action-error';
import { FieldError } from '@/components/field-error';

const selectClass =
  'flex h-10 w-full items-center rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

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

          <div className="grid gap-4 sm:grid-cols-2">
            {data.fields.map((field) => {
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
                className="ps-9"
                aria-label={t('actions.search')}
              />
            </div>
            <Button type="submit" variant="secondary">
              {t('actions.search')}
            </Button>
          </form>
        ) : null}

        {data.filters.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            {data.filters.map((filter) => (
              <select
                key={filter.key}
                aria-label={filter.label}
                className={cn(selectClass, 'w-auto min-w-36')}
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
            {filtered ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  router.push(`${pathname}${data.searchable ? '' : ''}`)
                }
              >
                <X className="size-4" />
                {t('actions.clearFilters')}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {!hasRows ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-12 text-center">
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
        <div className="overflow-hidden rounded-xl border bg-background">
          <Table>
            <TableHeader>
              <TableRow>
                {data.columns.map((column) => (
                  <TableHead key={column.key} className={column.className}>
                    {column.label}
                  </TableHead>
                ))}
                {data.canEdit ? (
                  <TableHead className="w-24 text-end">{common('actions')}</TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.rows.map((row) => (
                <TableRow key={row.id}>
                  {data.columns.map((column) => (
                    <TableCell key={column.key} className={column.className}>
                      <CellValue cell={row.cells[column.key]} locale={locale} />
                    </TableCell>
                  ))}
                  {data.canEdit ? (
                    <TableCell>
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={t('actions.edit')}
                          onClick={() => {
                            setEditingRow(row);
                            setDialogSession((v) => v + 1);
                            setDialogOpen(true);
                          }}
                        >
                          <Pencil className="size-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={t('actions.delete')}
                          className="text-destructive hover:text-destructive"
                          onClick={() => setDeleteTarget(row)}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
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
