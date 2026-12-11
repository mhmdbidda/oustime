'use client';

import { useState, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Pencil, Plus, Settings2, ShieldAlert, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useRouter } from '@/i18n/navigation';
import {
  deleteConstraintAction,
  saveConstraintAction,
  toggleConstraintAction,
} from '@/lib/actions/constraints';
import {
  CONSTRAINT_NATURES,
  CONSTRAINT_SCOPES,
  CONSTRAINT_TYPE_META,
  CONSTRAINT_TYPES,
  ROOM_TYPES,
  constraintFormSchema,
  defaultConstraintFormValues,
  type ConstraintFormValues,
  type ConstraintScope,
  type ConstraintType,
} from '@/lib/constraints/schemas';
import { localizedName, lookupOptionLabel, staticOptionLabel } from '@/lib/data/options';
import type { ConstraintEditorData, SessionOption } from '@/lib/supabase/queries/constraints';
import type { Database, Json } from '@/types/database';
import type { Locale } from '@/i18n/routing';
import { Badge } from '@/components/ui/badge';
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
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { FieldError } from '@/components/field-error';
import { NaturalLanguageConstraintPanel } from '@/components/ai/nl-constraint-panel';

const selectClass =
  'flex h-10 w-full items-center rounded-lg border border-input transition-colors hover:border-teal-300 dark:hover:border-teal-700 bg-background px-3 py-2 text-sm shadow-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

type ConstraintRow = Database['public']['Tables']['constraints']['Row'];

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;

function targetIdFromParams(params: Json): string | null {
  if (!params || typeof params !== 'object' || Array.isArray(params)) return null;
  for (const key of [
    'doctorId',
    'doctor_id',
    'groupId',
    'group_id',
    'studentId',
    'student_id',
    'courseId',
    'course_id',
    'sessionId',
    'session_id',
    'roomId',
    'room_id',
    'scopeId',
    'scope_id',
    'targetId',
  ]) {
    const value = (params as Record<string, Json | undefined>)[key];
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return null;
}

function targetOptions(
  scope: ConstraintScope,
  data: ConstraintEditorData,
  locale: Locale,
): Array<{ value: string; label: string }> {
  const lookup = (items: ConstraintEditorData['lookups']['doctors']) =>
    items.map((item) => ({ value: item.id, label: lookupOptionLabel(item, locale) }));

  switch (scope) {
    case 'doctor':
      return lookup(data.lookups.doctors);
    case 'group':
      return lookup(data.lookups.groups);
    case 'course':
      return lookup(data.lookups.courses);
    case 'room':
      return lookup(data.lookups.rooms);
    case 'student':
      return data.lookups.students.map((item) => {
        const name = localizedName(item, locale);
        return {
          value: item.id,
          label: item.studentNumber ? `${item.studentNumber} — ${name}` : name,
        };
      });
    case 'session':
      return data.sessions.map((session: SessionOption) => ({
        value: session.id,
        label: session.label,
      }));
    case 'organization':
      return [];
  }
}

function targetLabel(
  targetId: string | null,
  scope: ConstraintScope,
  data: ConstraintEditorData,
  locale: Locale,
): string {
  if (!targetId) return '—';
  const option = targetOptions(scope, data, locale).find((entry) => entry.value === targetId);
  return option?.label ?? targetId;
}

function paramsSummary(
  row: ConstraintRow,
  t: (key: string, values?: Record<string, string | number>) => string,
): string {
  const params = row.params;
  if (!params || typeof params !== 'object' || Array.isArray(params)) return '';
  const record = params as Record<string, Json | undefined>;
  const parts: string[] = [];
  const push = (key: string, label: string) => {
    const value = record[key];
    if (typeof value === 'number' || typeof value === 'string') {
      parts.push(`${label}: ${value}`);
    }
  };
  push('day', t('fields.day'));
  push('periodStart', t('fields.periodStart'));
  push('periodEnd', t('fields.periodEnd'));
  push('maxSessions', t('fields.maxSessions'));
  push('maxHours', t('fields.maxHours'));
  push('maxConsecutive', t('fields.maxConsecutive'));
  push('periodAfter', t('fields.periodAfter'));
  push('maxExams', t('fields.maxExams'));
  push('minGapSlots', t('fields.minGapSlots'));
  push('roomType', t('fields.roomType'));
  const days = record['days'];
  if (Array.isArray(days) && days.length > 0) {
    parts.push(`${t('fields.days')}: ${days.join(', ')}`);
  }
  return parts.join(' · ');
}

export function ConstraintsManager({
  data,
  canEdit,
  aiConfigured = false,
}: {
  data: ConstraintEditorData;
  canEdit: boolean;
  aiConfigured?: boolean;
}) {
  const t = useTranslations('Constraints');
  const common = useTranslations('Common');
  const dataT = useTranslations('Data');
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<ConstraintFormValues>(defaultConstraintFormValues());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, startSave] = useTransition();
  const [deleteTarget, setDeleteTarget] = useState<ConstraintRow | null>(null);
  const [deleting, startDelete] = useTransition();
  const [, startToggle] = useTransition();
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const meta = CONSTRAINT_TYPE_META[values.type];
  const options = targetOptions(values.scope, data, locale);
  const activeCount = data.constraints.filter((entry) => entry.row.active).length;

  function update<K extends keyof ConstraintFormValues>(
    key: K,
    value: ConstraintFormValues[K],
  ): void {
    setValues((current) => ({ ...current, [key]: value }));
  }

  function openCreate(): void {
    setValues(defaultConstraintFormValues());
    setErrors({});
    setOpen(true);
  }

  function openEdit(form: ConstraintFormValues): void {
    setValues({ ...form });
    setErrors({});
    setOpen(true);
  }

  function changeType(type: ConstraintType): void {
    const nextMeta = CONSTRAINT_TYPE_META[type];
    setValues((current) => ({
      ...current,
      type,
      nature: nextMeta.natures.includes(current.nature)
        ? current.nature
        : (nextMeta.natures[0] ?? 'hard'),
      scope: nextMeta.scopes.includes(current.scope) ? current.scope : nextMeta.defaultScope,
      targetId: null,
      weight: current.nature === 'hard' ? 1 : current.weight,
    }));
  }

  function changeScope(scope: ConstraintScope): void {
    setValues((current) => ({ ...current, scope, targetId: null }));
  }

  function submit(): void {
    const parsed = constraintFormSchema.safeParse(values);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (typeof key === 'string' && !fieldErrors[key]) fieldErrors[key] = issue.message;
      }
      setErrors(fieldErrors);
      return;
    }

    setErrors({});
    startSave(async () => {
      const result = await saveConstraintAction(parsed.data, locale);
      if (!result.ok) {
        if (result.fieldErrors) setErrors(result.fieldErrors);
        toast.error(t('saveFailed'));
        return;
      }
      toast.success(t('saved'));
      setOpen(false);
      router.refresh();
    });
  }

  function confirmDelete(): void {
    if (!deleteTarget) return;
    startDelete(async () => {
      const result = await deleteConstraintAction({ id: deleteTarget.id, locale });
      if (!result.ok) {
        toast.error(t('deleteFailed'));
        return;
      }
      toast.success(t('deleted'));
      setDeleteTarget(null);
      router.refresh();
    });
  }

  function toggle(row: ConstraintRow, active: boolean): void {
    setTogglingId(row.id);
    startToggle(async () => {
      const result = await toggleConstraintAction({ id: row.id, active, locale });
      setTogglingId(null);
      if (!result.ok) {
        toast.error(t('saveFailed'));
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('title')}</h1>
          <p className="max-w-3xl text-sm text-muted-foreground">{t('description')}</p>
        </div>
        {canEdit ? (
          <Button onClick={openCreate}>
            <Plus className="me-1.5 size-4" />
            {t('add')}
          </Button>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2">
        <Badge variant="outline">{t('summary.total', { count: data.constraints.length })}</Badge>
        <Badge variant="success">{t('summary.active', { count: activeCount })}</Badge>
        <Badge variant="secondary">
          {t('summary.hard', {
            count: data.constraints.filter((entry) => entry.row.nature === 'hard').length,
          })}
        </Badge>
        <Badge variant="outline">
          {t('summary.soft', {
            count: data.constraints.filter((entry) => entry.row.nature === 'soft').length,
          })}
        </Badge>
      </div>

      {canEdit ? (
        <NaturalLanguageConstraintPanel canEdit={canEdit} aiConfigured={aiConfigured} />
      ) : null}

      {data.unsupported.length > 0 ? (
        <div className="flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-amber-600" />
          <div className="space-y-1">
            <p className="font-medium">{t('unsupported.title')}</p>
            <p className="text-muted-foreground">{t('unsupported.description')}</p>
            <ul className="list-inside list-disc space-y-1 pt-1 text-xs text-muted-foreground">
              {data.unsupported.map((row) => (
                <li key={row.id} dir="auto">
                  {row.name} · {row.constraint_type} · {row.active ? t('active') : t('inactive')}
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      {data.constraints.length === 0 ? (
        <div className="surface flex flex-col items-center gap-4 px-6 py-12 text-center">
          <div className="flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Settings2 className="size-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-semibold">{t('emptyTitle')}</h2>
            <p className="text-sm text-muted-foreground">{t('emptyDescription')}</p>
          </div>
          {canEdit ? (
            <Button onClick={openCreate}>
              <Plus className="me-1.5 size-4" />
              {t('add')}
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="max-h-[calc(100dvh-16rem)] overflow-auto rounded-2xl border bg-background shadow-soft">
          <Table>
            <TableHeader className="sticky top-0 z-10">
              <TableRow>
                <TableHead>{t('columns.name')}</TableHead>
                <TableHead>{t('columns.type')}</TableHead>
                <TableHead>{t('columns.scope')}</TableHead>
                <TableHead>{t('columns.nature')}</TableHead>
                <TableHead>{t('columns.params')}</TableHead>
                <TableHead>{t('columns.active')}</TableHead>
                <TableHead className="text-end">{common('actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.constraints.map(({ row, form }) => {
                const target = targetIdFromParams(row.params);
                const disabled = togglingId === row.id;
                return (
                  <TableRow key={row.id}>
                    <TableCell className="max-w-56">
                      <span className="block truncate font-medium" dir="auto" title={row.name}>
                        {row.name}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{t(`types.${form.type}`)}</TableCell>
                    <TableCell className="max-w-56">
                      <span
                        className="block truncate"
                        title={targetLabel(target, form.scope, data, locale)}
                      >
                        {t(`scopes.${form.scope}`)}
                        {target ? (
                          <span className="block truncate text-xs text-muted-foreground">
                            {targetLabel(target, form.scope, data, locale)}
                          </span>
                        ) : null}
                      </span>
                    </TableCell>
                    <TableCell>
                      <Badge variant={row.nature === 'hard' ? 'default' : 'secondary'}>
                        {t(`natures.${row.nature}`)}
                      </Badge>
                      {row.nature === 'soft' ? (
                        <span className="ms-1 text-xs tabular-nums text-muted-foreground">
                          ×{Number(row.weight).toFixed(1)}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="max-w-64">
                      <span
                        className="block truncate text-xs text-muted-foreground"
                        title={paramsSummary(row, t)}
                      >
                        {paramsSummary(row, t) || '—'}
                      </span>
                    </TableCell>
                    <TableCell>
                      <Switch
                        checked={row.active}
                        disabled={!canEdit || disabled}
                        onCheckedChange={(checked) => toggle(row, checked)}
                        aria-label={t('columns.active')}
                      />
                    </TableCell>
                    <TableCell>
                      {canEdit ? (
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => openEdit(form)}
                            aria-label={t('edit')}
                          >
                            <Pencil className="size-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-destructive hover:text-destructive"
                            onClick={() => setDeleteTarget(row)}
                            aria-label={t('delete')}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{values.id ? t('form.editTitle') : t('form.createTitle')}</DialogTitle>
            <DialogDescription>{t('form.description')}</DialogDescription>
          </DialogHeader>

          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="constraint-name">{t('fields.name')}</Label>
                <Input
                  id="constraint-name"
                  value={values.name}
                  maxLength={160}
                  dir="auto"
                  onChange={(event) => update('name', event.target.value)}
                />
                <FieldError message={errors['name']} />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="constraint-type">{t('fields.type')}</Label>
                <select
                  id="constraint-type"
                  className={selectClass}
                  value={values.type}
                  onChange={(event) => changeType(event.target.value as ConstraintType)}
                >
                  {CONSTRAINT_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {t(`types.${type}`)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="constraint-nature">{t('fields.nature')}</Label>
                <select
                  id="constraint-nature"
                  className={selectClass}
                  value={values.nature}
                  onChange={(event) =>
                    setValues((current) => ({
                      ...current,
                      nature: event.target.value as ConstraintFormValues['nature'],
                      weight: event.target.value === 'hard' ? 1 : current.weight,
                    }))
                  }
                >
                  {CONSTRAINT_NATURES.filter((nature) => meta.natures.includes(nature)).map(
                    (nature) => (
                      <option key={nature} value={nature}>
                        {t(`natures.${nature}`)}
                      </option>
                    ),
                  )}
                </select>
              </div>

              {values.nature === 'soft' ? (
                <div className="space-y-1.5">
                  <Label htmlFor="constraint-weight">{t('fields.weight')}</Label>
                  <Input
                    id="constraint-weight"
                    type="number"
                    min={0}
                    max={100}
                    step={0.5}
                    value={values.weight}
                    onChange={(event) => update('weight', Number(event.target.value))}
                  />
                  <p className="text-xs text-muted-foreground">{t('form.weightHint')}</p>
                  <FieldError message={errors['weight']} />
                </div>
              ) : null}

              <div className="space-y-1.5">
                <Label htmlFor="constraint-scope">{t('fields.scope')}</Label>
                <select
                  id="constraint-scope"
                  className={selectClass}
                  value={values.scope}
                  onChange={(event) => changeScope(event.target.value as ConstraintScope)}
                >
                  {CONSTRAINT_SCOPES.filter((scope) => meta.scopes.includes(scope)).map((scope) => (
                    <option key={scope} value={scope}>
                      {t(`scopes.${scope}`)}
                    </option>
                  ))}
                </select>
              </div>

              {options.length > 0 ? (
                <div className="space-y-1.5">
                  <Label htmlFor="constraint-target">{t('fields.target')}</Label>
                  <select
                    id="constraint-target"
                    className={selectClass}
                    value={values.targetId ?? ''}
                    onChange={(event) => update('targetId', event.target.value || null)}
                  >
                    <option value="">{t('form.selectTarget')}</option>
                    {options.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <FieldError message={errors['targetId']} />
                </div>
              ) : null}

              {values.type === 'doctor_unavailable' || values.type === 'room_unavailable' ? (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="constraint-day">{t('fields.day')}</Label>
                    <select
                      id="constraint-day"
                      className={selectClass}
                      value={values.day ?? ''}
                      onChange={(event) =>
                        update('day', event.target.value === '' ? null : Number(event.target.value))
                      }
                    >
                      <option value="">{t('form.selectDay')}</option>
                      {WEEKDAYS.map((day) => (
                        <option key={day} value={day}>
                          {staticOptionLabel('weekday', String(day), dataT)}
                        </option>
                      ))}
                    </select>
                    <FieldError message={errors['day']} />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="constraint-period-start">{t('fields.periodStart')}</Label>
                      <Input
                        id="constraint-period-start"
                        type="number"
                        min={0}
                        max={20}
                        value={values.periodStart ?? ''}
                        onChange={(event) =>
                          update(
                            'periodStart',
                            event.target.value === '' ? null : Number(event.target.value),
                          )
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="constraint-period-end">{t('fields.periodEnd')}</Label>
                      <Input
                        id="constraint-period-end"
                        type="number"
                        min={0}
                        max={20}
                        value={values.periodEnd ?? ''}
                        onChange={(event) =>
                          update(
                            'periodEnd',
                            event.target.value === '' ? null : Number(event.target.value),
                          )
                        }
                      />
                    </div>
                  </div>
                  <div className="-mt-2 sm:col-span-2">
                    <FieldError message={errors['periodEnd']} />
                    <p className="text-xs text-muted-foreground">{t('form.periodHint')}</p>
                  </div>
                </>
              ) : null}

              {values.type === 'max_sessions_per_day' ? (
                <div className="space-y-1.5">
                  <Label htmlFor="constraint-max-sessions">{t('fields.maxSessions')}</Label>
                  <Input
                    id="constraint-max-sessions"
                    type="number"
                    min={1}
                    max={50}
                    value={values.maxSessions ?? ''}
                    onChange={(event) =>
                      update(
                        'maxSessions',
                        event.target.value === '' ? null : Number(event.target.value),
                      )
                    }
                  />
                  <FieldError message={errors['maxSessions']} />
                </div>
              ) : null}

              {values.type === 'max_hours_per_day' ? (
                <div className="space-y-1.5">
                  <Label htmlFor="constraint-max-hours">{t('fields.maxHours')}</Label>
                  <Input
                    id="constraint-max-hours"
                    type="number"
                    min={0.5}
                    max={24}
                    step={0.5}
                    value={values.maxHours ?? ''}
                    onChange={(event) =>
                      update(
                        'maxHours',
                        event.target.value === '' ? null : Number(event.target.value),
                      )
                    }
                  />
                  <FieldError message={errors['maxHours']} />
                </div>
              ) : null}

              {values.type === 'max_consecutive_periods' ? (
                <div className="space-y-1.5">
                  <Label htmlFor="constraint-max-consecutive">{t('fields.maxConsecutive')}</Label>
                  <Input
                    id="constraint-max-consecutive"
                    type="number"
                    min={1}
                    max={20}
                    value={values.maxConsecutive ?? ''}
                    onChange={(event) =>
                      update(
                        'maxConsecutive',
                        event.target.value === '' ? null : Number(event.target.value),
                      )
                    }
                  />
                  <FieldError message={errors['maxConsecutive']} />
                </div>
              ) : null}

              {values.type === 'avoid_late_slots' ? (
                <div className="space-y-1.5">
                  <Label htmlFor="constraint-period-after">{t('fields.periodAfter')}</Label>
                  <Input
                    id="constraint-period-after"
                    type="number"
                    min={0}
                    max={20}
                    value={values.periodAfter ?? ''}
                    onChange={(event) =>
                      update(
                        'periodAfter',
                        event.target.value === '' ? null : Number(event.target.value),
                      )
                    }
                  />
                  <FieldError message={errors['periodAfter']} />
                  <p className="text-xs text-muted-foreground">{t('form.periodAfterHint')}</p>
                </div>
              ) : null}

              {values.type === 'exam_max_per_day' ? (
                <div className="space-y-1.5">
                  <Label htmlFor="constraint-max-exams">{t('fields.maxExams')}</Label>
                  <Input
                    id="constraint-max-exams"
                    type="number"
                    min={1}
                    max={10}
                    value={values.maxExams ?? ''}
                    onChange={(event) =>
                      update(
                        'maxExams',
                        event.target.value === '' ? null : Number(event.target.value),
                      )
                    }
                  />
                  <FieldError message={errors['maxExams']} />
                </div>
              ) : null}

              {values.type === 'exam_min_gap_slots' ? (
                <div className="space-y-1.5">
                  <Label htmlFor="constraint-min-gap">{t('fields.minGapSlots')}</Label>
                  <Input
                    id="constraint-min-gap"
                    type="number"
                    min={0}
                    max={20}
                    value={values.minGapSlots ?? ''}
                    onChange={(event) =>
                      update(
                        'minGapSlots',
                        event.target.value === '' ? null : Number(event.target.value),
                      )
                    }
                  />
                  <FieldError message={errors['minGapSlots']} />
                </div>
              ) : null}

              {values.type === 'room_type_required' ? (
                <div className="space-y-1.5">
                  <Label htmlFor="constraint-room-type">{t('fields.roomType')}</Label>
                  <select
                    id="constraint-room-type"
                    className={selectClass}
                    value={values.roomType ?? ''}
                    onChange={(event) =>
                      update(
                        'roomType',
                        event.target.value === ''
                          ? null
                          : (event.target.value as ConstraintFormValues['roomType']),
                      )
                    }
                  >
                    <option value="">{t('form.selectRoomType')}</option>
                    {ROOM_TYPES.map((roomType) => (
                      <option key={roomType} value={roomType}>
                        {t(`roomTypes.${roomType}`)}
                      </option>
                    ))}
                  </select>
                  <FieldError message={errors['roomType']} />
                </div>
              ) : null}

              {values.type === 'preferred_days' ? (
                <div className="space-y-2 sm:col-span-2">
                  <Label>{t('fields.days')}</Label>
                  <div className="flex flex-wrap gap-2">
                    {WEEKDAYS.map((day) => (
                      <label
                        key={day}
                        className="flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-sm"
                      >
                        <Checkbox
                          checked={values.days.includes(day)}
                          onCheckedChange={(checked) =>
                            update(
                              'days',
                              checked
                                ? [...new Set([...values.days, day])].sort((a, b) => a - b)
                                : values.days.filter((entry) => entry !== day),
                            )
                          }
                        />
                        {staticOptionLabel('weekday', String(day), dataT)}
                      </label>
                    ))}
                  </div>
                  <FieldError message={errors['days']} />
                </div>
              ) : null}

              <div className="flex items-center justify-between gap-3 rounded-lg border p-3 sm:col-span-2">
                <div className="space-y-0.5">
                  <Label htmlFor="constraint-active">{t('fields.active')}</Label>
                  <p className="text-xs text-muted-foreground">{t('form.activeHint')}</p>
                </div>
                <Switch
                  id="constraint-active"
                  checked={values.active}
                  onCheckedChange={(checked) => update('active', checked)}
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpen(false)}
                disabled={pending}
              >
                {common('cancel')}
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? common('saving') : common('save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(next) => {
          if (!next) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('deleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('deleteDescription', { name: deleteTarget?.name ?? '' })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>{common('cancel')}</AlertDialogCancel>
            <Button variant="destructive" onClick={confirmDelete} disabled={deleting}>
              {deleting ? common('saving') : t('delete')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
