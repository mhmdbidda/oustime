'use client';

import { useMemo, useState, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  RotateCcw,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Link, useRouter } from '@/i18n/navigation';
import { commitImportAction, previewImportAction } from '@/lib/actions/import';
import { importCleanupAction, type ImportCleanupActionResult } from '@/lib/actions/ai';
import type { ImportCleanupSuggestion } from '@/lib/ai/schemas';
import type { Locale } from '@/i18n/routing';
import { AiSetupNotice } from '@/components/ai/ai-setup-notice';
import { useAiErrorMessage } from '@/components/ai/use-ai-error-message';
import { autoMapHeaders } from '@/lib/data/import-normalize';
import { importTemplateHeaders, importTemplateRows } from '@/lib/data/import-fields';
import {
  IMPORT_FILE_SIZE_LIMIT,
  IMPORT_ROW_LIMIT,
  type DataEntity,
  type ImportCommitResult,
  type ImportPreviewResult,
  type ImportSourceRow,
} from '@/lib/data/types';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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

export type ImportWizardEntity = {
  value: DataEntity;
  label: string;
  description: string;
  fields: Array<{
    key: string;
    label: string;
    help?: string;
    required: boolean;
  }>;
};

const selectClass =
  'flex h-10 w-full items-center rounded-lg border border-input transition-colors hover:border-teal-300 dark:hover:border-teal-700 bg-background px-3 py-2 text-sm shadow-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function csvEscape(value: string): string {
  const output = /^\s*[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(output) ? `"${output.replace(/"/g, '""')}"` : output;
}

type CleanupSuggestionState = {
  suggestion: ImportCleanupSuggestion;
  status: 'pending' | 'accepted' | 'rejected';
};

export function ImportWizard({
  entities,
  aiConfigured = false,
}: {
  entities: ImportWizardEntity[];
  aiConfigured?: boolean;
}) {
  const t = useTranslations('Data');
  const importT = useTranslations('Data.import');
  const errorT = useTranslations('Data.import.errors');
  const fieldsT = useTranslations('Data.fields');
  const cleanupT = useTranslations('Ai.importCleanup');
  const aiError = useAiErrorMessage();
  const locale = useLocale() as Locale;
  const router = useRouter();

  const [entity, setEntity] = useState<DataEntity>(entities[0]?.value ?? 'buildings');
  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<ImportSourceRow[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<ImportPreviewResult | null>(null);
  const [commit, setCommit] = useState<ImportCommitResult | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, startBusy] = useTransition();
  const [cleanupSuggestions, setCleanupSuggestions] = useState<CleanupSuggestionState[]>([]);
  const [cleanupBusy, setCleanupBusy] = useState(false);
  const [cleanupErrorCode, setCleanupErrorCode] = useState<string | null>(null);
  const [cleanupRetryAfterSeconds, setCleanupRetryAfterSeconds] = useState<number | undefined>(
    undefined,
  );
  const [cleanupSampledCount, setCleanupSampledCount] = useState<number | null>(null);

  const current = useMemo(
    () => entities.find((item) => item.value === entity) ?? entities[0],
    [entities, entity],
  );

  function errorLabel(code: string): string {
    const key = code as Parameters<typeof errorT>[0];
    return errorT.has(key) ? errorT(key) : errorT('generic');
  }

  function fieldLabel(key?: string): string {
    if (!key) return '';
    const found = current?.fields.find((field) => field.key === key);
    if (found) return found.label;
    const camel = key.replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase());
    const fieldKey = `fields.${camel}` as Parameters<typeof fieldsT>[0];
    return fieldsT.has(fieldKey) ? fieldsT(fieldKey) : key;
  }

  function resetAll(nextEntity: DataEntity) {
    setEntity(nextEntity);
    setFileName('');
    setHeaders([]);
    setRows([]);
    setMapping({});
    setPreview(null);
    setCommit(null);
    setNotice(null);
    setCleanupSuggestions([]);
    setCleanupErrorCode(null);
    setCleanupSampledCount(null);
  }

  async function handleFile(file: File | undefined) {
    setNotice(null);
    setPreview(null);
    setCommit(null);
    setCleanupSuggestions([]);
    setCleanupErrorCode(null);
    setCleanupSampledCount(null);

    if (!file) {
      return;
    }

    if (file.size > IMPORT_FILE_SIZE_LIMIT) {
      setNotice(importT('fileTooLarge'));
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      const XLSX = await import('xlsx');
      const workbook = XLSX.read(buffer, { type: 'array' });
      const sheetName = workbook.SheetNames[0];

      if (!sheetName) {
        setNotice(importT('parseFailed'));
        return;
      }

      const sheet = workbook.Sheets[sheetName];

      if (!sheet) {
        setNotice(importT('parseFailed'));
        return;
      }
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: '',
        raw: false,
      });

      const headerRow = (matrix[0] ?? []).map((cell, index) => {
        const text = String(cell ?? '').trim();
        return text || `column_${index + 1}`;
      });
      const dataRows = matrix
        .slice(1)
        .filter((row) => row.some((cell) => String(cell ?? '').trim() !== ''));

      if (dataRows.length > IMPORT_ROW_LIMIT) {
        setNotice(importT('tooManyRows'));
        return;
      }

      if (dataRows.length === 0) {
        setNotice(importT('noRows'));
        return;
      }

      const records: ImportSourceRow[] = dataRows.map((row) => {
        const record: ImportSourceRow = {};
        headerRow.forEach((header, index) => {
          record[header] = String(row[index] ?? '').trim();
        });
        return record;
      });

      setFileName(file.name);
      setHeaders(headerRow);
      setRows(records);
      setMapping(autoMapHeaders(entity, headerRow));
    } catch {
      setNotice(importT('parseFailed'));
    }
  }

  async function downloadTemplate(format: 'csv' | 'xlsx') {
    const aoa = [importTemplateHeaders(entity), ...importTemplateRows(entity)];

    if (format === 'csv') {
      const csv = aoa.map((row) => row.map(csvEscape).join(',')).join('\n');
      downloadBlob(
        new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }),
        `${entity}-template.csv`,
      );
      return;
    }

    const XLSX = await import('xlsx');
    const sheet = XLSX.utils.aoa_to_sheet(aoa);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Template');
    XLSX.writeFile(workbook, `${entity}-template.xlsx`);
  }

  function runPreview() {
    setNotice(null);
    startBusy(async () => {
      const result = await previewImportAction({ entity, mapping, rows });
      setPreview(result);
      if (result.status === 'error') {
        toast.error(errorLabel(result.code));
      }
    });
  }

  function runCommit() {
    setNotice(null);
    startBusy(async () => {
      const result = await commitImportAction({ entity, mapping, rows });
      setCommit(result);
      if (result.status === 'ok') {
        toast.success(
          importT('commitSuccess', { imported: result.imported, skipped: result.skipped }),
        );
        router.refresh();
      } else {
        toast.error(errorLabel(result.code));
      }
    });
  }

  async function refreshPreviewWithRows(nextRows: ImportSourceRow[]) {
    const result = await previewImportAction({ entity, mapping, rows: nextRows });
    setPreview(result);
  }

  function applyCleanupSuggestions(accepted: ImportCleanupSuggestion[]) {
    const nextRows = rows.map((row) => ({ ...row }));
    for (const suggestion of accepted) {
      const header = mapping[suggestion.field];
      const row = nextRows[suggestion.rowIndex];
      if (header && row) {
        row[header] = suggestion.suggestedValue;
      }
    }
    setRows(nextRows);
    void refreshPreviewWithRows(nextRows);
  }

  function runCleanup() {
    setCleanupErrorCode(null);
    setCleanupRetryAfterSeconds(undefined);
    setCleanupBusy(true);
    void (async () => {
      const result: ImportCleanupActionResult = await importCleanupAction({
        entity,
        mapping,
        rows,
        locale,
      });
      setCleanupBusy(false);
      if (!result.ok) {
        setCleanupErrorCode(result.code);
        setCleanupRetryAfterSeconds(result.retryAfterSeconds);
        setCleanupSuggestions([]);
        return;
      }
      setCleanupSampledCount(result.sampledRowCount);
      setCleanupSuggestions(
        result.suggestions.map((suggestion) => ({ suggestion, status: 'pending' as const })),
      );
    })();
  }

  function acceptSuggestion(target: CleanupSuggestionState) {
    const { suggestion } = target;
    setCleanupSuggestions((current) =>
      current.map((entry) =>
        entry.suggestion === suggestion ? { ...entry, status: 'accepted' as const } : entry,
      ),
    );
    applyCleanupSuggestions([suggestion]);
  }

  function rejectSuggestion(target: CleanupSuggestionState) {
    setCleanupSuggestions((current) =>
      current.map((entry) =>
        entry.suggestion === target.suggestion ? { ...entry, status: 'rejected' as const } : entry,
      ),
    );
  }

  function acceptAllSuggestions() {
    const pending = cleanupSuggestions.filter((entry) => entry.status === 'pending');
    if (pending.length === 0) return;
    setCleanupSuggestions((current) =>
      current.map((entry) =>
        entry.status === 'pending' ? { ...entry, status: 'accepted' as const } : entry,
      ),
    );
    applyCleanupSuggestions(pending.map((entry) => entry.suggestion));
  }

  function rejectAllSuggestions() {
    setCleanupSuggestions((current) =>
      current.map((entry) =>
        entry.status === 'pending' ? { ...entry, status: 'rejected' as const } : entry,
      ),
    );
  }

  function downloadErrorReport() {
    if (!preview || preview.status !== 'ok') {
      return;
    }

    const lines = [['row', 'field', 'value', 'error'].map(csvEscape).join(',')];

    for (const row of preview.rows) {
      for (const error of row.errors) {
        lines.push(
          [
            String(row.index + 2),
            fieldLabel(error.field),
            error.value ?? '',
            errorLabel(error.code),
          ]
            .map(csvEscape)
            .join(','),
        );
      }
    }

    downloadBlob(
      new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' }),
      `${entity}-import-errors.csv`,
    );
  }

  const requiredUnmapped =
    current?.fields.filter((field) => field.required && !mapping[field.key]) ?? [];
  const canPreview =
    headers.length > 0 && rows.length > 0 && requiredUnmapped.length === 0 && !busy;
  const previewOk = preview?.status === 'ok' ? preview : null;
  const commitOk = commit?.status === 'ok' ? commit : null;

  const currentStep = commitOk
    ? 4
    : previewOk
      ? 3
      : headers.length > 0
        ? 2
        : fileName
          ? 1
          : 0;
  const wizardSteps = [
    { label: importT('stepEntity'), done: currentStep > 0 },
    { label: importT('stepFile'), done: currentStep > 1 },
    { label: importT('stepMap'), done: currentStep > 2 },
    { label: importT('stepPreview'), done: currentStep > 3 },
    { label: importT('stepDone'), done: false },
  ];

  return (
    <div className="space-y-6">
      <ol className="flex items-start gap-1 sm:gap-2" aria-label={importT('title')}>
        {wizardSteps.map((step, index) => {
          const isCurrent = index === currentStep;
          const isDone = step.done || index < currentStep;
          return (
            <li key={step.label} className="flex min-w-0 flex-1 items-start gap-2 last:flex-none">
              <span className="flex flex-col items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className={
                    isDone
                      ? 'flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-soft'
                      : isCurrent
                        ? 'flex size-8 shrink-0 items-center justify-center rounded-full bg-gold-500 text-xs font-bold tabular-nums text-teal-950 shadow-gold ring-2 ring-gold-300 dark:ring-gold-600'
                        : 'flex size-8 shrink-0 items-center justify-center rounded-full border bg-muted text-xs font-semibold tabular-nums text-muted-foreground'
                  }
                >
                  {isDone ? <Check className="size-4" /> : index + 1}
                </span>
                <span
                  className={
                    isCurrent
                      ? 'max-w-20 truncate text-center text-[11px] font-semibold text-foreground sm:max-w-none sm:text-xs'
                      : 'max-w-20 truncate text-center text-[11px] font-medium text-muted-foreground sm:max-w-none sm:text-xs'
                  }
                  aria-current={isCurrent ? 'step' : undefined}
                >
                  {step.label}
                </span>
              </span>
              {index < wizardSteps.length - 1 ? (
                <span
                  aria-hidden="true"
                  className={isDone ? 'mt-4 h-0.5 flex-1 rounded-full bg-gold-500/80' : 'mt-4 h-0.5 flex-1 rounded-full bg-border'}
                />
              ) : null}
            </li>
          );
        })}
      </ol>

      {notice ? (
        <Alert variant="destructive">
          <AlertTriangle className="size-4" />
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{importT('chooseEntity')}</CardTitle>
          <CardDescription>{importT('chooseEntityHint')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="import-entity">{importT('chooseEntity')}</Label>
            <select
              id="import-entity"
              className={selectClass}
              value={entity}
              disabled={busy}
              onChange={(event) => resetAll(event.target.value as DataEntity)}
            >
              {entities.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>
          {current ? <p className="text-sm text-muted-foreground">{current.description}</p> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileSpreadsheet className="size-5" />
            {importT('fileLabel')}
          </CardTitle>
          <CardDescription>{importT('fileHint')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Input
            type="file"
            accept=".csv,.xlsx,.xls"
            disabled={busy}
            onChange={(event) => void handleFile(event.target.files?.[0])}
            aria-label={importT('fileLabel')}
          />
          {fileName ? (
            <p className="text-sm">
              <span className="font-medium">{fileName}</span>
              <span className="text-muted-foreground">
                {' '}
                · {importT('rowsFound', { count: rows.length })} ·{' '}
                {importT('columnsFound', { count: headers.length })}
              </span>
            </p>
          ) : null}

          <div className="flex flex-col gap-2 rounded-lg border border-dashed p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium">{importT('templateTitle')}</p>
              <p className="text-xs text-muted-foreground">{importT('templateDescription')}</p>
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void downloadTemplate('csv')}
              >
                <Download className="size-4" />
                {importT('downloadCsv')}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void downloadTemplate('xlsx')}
              >
                <Download className="size-4" />
                {importT('downloadExcel')}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {headers.length > 0 && current ? (
        <Card>
          <CardHeader>
            <CardTitle>{importT('mappingTitle')}</CardTitle>
            <CardDescription>{importT('mappingDescription')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3">
              {current.fields.map((field) => (
                <div
                  key={field.key}
                  className="grid items-start gap-2 sm:grid-cols-[1fr_1fr] sm:items-center"
                >
                  <div>
                    <Label htmlFor={`map-${field.key}`}>
                      {field.label}
                      {field.required ? (
                        <Badge variant="destructive" className="ms-2">
                          {importT('requiredBadge')}
                        </Badge>
                      ) : null}
                    </Label>
                    {field.help ? (
                      <p className="text-xs text-muted-foreground">{field.help}</p>
                    ) : null}
                  </div>
                  <select
                    id={`map-${field.key}`}
                    className={selectClass}
                    value={mapping[field.key] ?? ''}
                    disabled={busy}
                    onChange={(event) => {
                      setMapping((prev) => ({ ...prev, [field.key]: event.target.value }));
                      setCleanupSuggestions([]);
                      setCleanupSampledCount(null);
                    }}
                  >
                    <option value="">{importT('notMapped')}</option>
                    {headers.map((header) => (
                      <option key={header} value={header}>
                        {header}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>

            {requiredUnmapped.length > 0 ? (
              <Alert variant="destructive">
                <AlertDescription>{importT('entityRequired')}</AlertDescription>
              </Alert>
            ) : null}

            <div className="flex flex-wrap gap-2 pt-2">
              <Button type="button" disabled={!canPreview} onClick={runPreview}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
                {busy ? importT('previewing') : importT('preview')}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => resetAll(entity)}
              >
                <RotateCcw className="size-4" />
                {importT('startOver')}
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {headers.length > 0 && current ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="size-5 text-primary" />
              {cleanupT('title')}
            </CardTitle>
            <CardDescription>{cleanupT('description')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!aiConfigured ? <AiSetupNotice /> : null}

            {cleanupErrorCode ? (
              <p className="flex items-center gap-2 text-sm text-destructive" role="alert">
                <AlertTriangle className="size-4 shrink-0" />
                {aiError(cleanupErrorCode, cleanupRetryAfterSeconds)}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={!aiConfigured || cleanupBusy || busy || rows.length === 0}
                onClick={runCleanup}
              >
                {cleanupBusy ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Sparkles className="size-4" />
                )}
                {cleanupBusy ? cleanupT('loading') : cleanupT('button')}
              </Button>
              {cleanupSampledCount !== null ? (
                <span className="text-xs text-muted-foreground">
                  {cleanupT('sampledNote', { count: cleanupSampledCount })}
                </span>
              ) : null}
            </div>

            {cleanupBusy ? (
              <div className="space-y-2" aria-busy="true">
                <div className="h-16 animate-pulse rounded-lg bg-muted" />
                <div className="h-16 animate-pulse rounded-lg bg-muted" />
              </div>
            ) : null}

            {cleanupSuggestions.length > 0 ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium">{cleanupT('suggestionsTitle')}</p>
                  <span className="ms-auto flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={
                        cleanupBusy || !cleanupSuggestions.some((e) => e.status === 'pending')
                      }
                      onClick={acceptAllSuggestions}
                    >
                      <Check className="size-3.5" />
                      {cleanupT('acceptAll')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={
                        cleanupBusy || !cleanupSuggestions.some((e) => e.status === 'pending')
                      }
                      onClick={rejectAllSuggestions}
                    >
                      <X className="size-3.5" />
                      {cleanupT('rejectAll')}
                    </Button>
                  </span>
                </div>
                {cleanupSuggestions.some((entry) => entry.status === 'accepted') ? (
                  <p className="text-xs text-muted-foreground">
                    {cleanupT('appliedNote', {
                      count: cleanupSuggestions.filter((entry) => entry.status === 'accepted')
                        .length,
                    })}
                  </p>
                ) : null}
                <ul className="space-y-2">
                  {cleanupSuggestions.map((entry) => {
                    const { suggestion, status } = entry;
                    const header = mapping[suggestion.field];
                    const currentValue = header ? (rows[suggestion.rowIndex]?.[header] ?? '') : '';
                    return (
                      <li
                        key={`${suggestion.rowIndex}-${suggestion.field}-${suggestion.suggestedValue}`}
                        className="rounded-lg border p-3 text-sm"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline">
                            {cleanupT(`kinds.${suggestion.kind}` as never)}
                          </Badge>
                          <Badge variant="secondary">
                            {importT('row')} {suggestion.rowIndex + 2} ·{' '}
                            {fieldLabel(suggestion.field)}
                          </Badge>
                          {status === 'accepted' ? (
                            <Badge variant="success">{cleanupT('accepted')}</Badge>
                          ) : status === 'rejected' ? (
                            <Badge variant="destructive">{cleanupT('rejected')}</Badge>
                          ) : null}
                        </div>
                        <p className="mt-1.5 text-xs text-muted-foreground">
                          {cleanupT('currentValue')}:{' '}
                          <span dir="auto" className="font-medium text-foreground line-through">
                            {currentValue || '—'}
                          </span>
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {cleanupT('suggestedValue')}:{' '}
                          <span dir="auto" className="font-medium text-foreground">
                            {suggestion.suggestedValue}
                          </span>
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground" dir="auto">
                          {suggestion.reason}
                        </p>
                        {status === 'pending' ? (
                          <div className="mt-2 flex gap-2">
                            <Button
                              type="button"
                              size="sm"
                              disabled={cleanupBusy}
                              onClick={() => acceptSuggestion(entry)}
                            >
                              <Check className="size-3.5" />
                              {cleanupT('accept')}
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={cleanupBusy}
                              onClick={() => rejectSuggestion(entry)}
                            >
                              <X className="size-3.5" />
                              {cleanupT('reject')}
                            </Button>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : !cleanupBusy && cleanupSampledCount !== null && !cleanupErrorCode ? (
              <div className="rounded-lg border border-dashed p-4 text-sm">
                <p className="font-medium">{cleanupT('emptyTitle')}</p>
                <p className="mt-1 text-muted-foreground">{cleanupT('emptyDescription')}</p>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {previewOk ? (
        <Card>
          <CardHeader>
            <CardTitle>{importT('previewTitle')}</CardTitle>
            <CardDescription>{importT('previewDescription')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Badge variant="success" className="gap-1">
                <CheckCircle2 className="size-3.5" />
                {importT('validRows', { count: previewOk.validCount })}
              </Badge>
              <Badge
                variant={previewOk.invalidCount > 0 ? 'destructive' : 'outline'}
                className="gap-1"
              >
                <AlertTriangle className="size-3.5" />
                {importT('invalidRows', { count: previewOk.invalidCount })}
              </Badge>
            </div>

            <div className="max-h-96 overflow-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{importT('row')}</TableHead>
                    <TableHead>{importT('summary')}</TableHead>
                    <TableHead>{importT('status')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {previewOk.rows.slice(0, 200).map((row) => (
                    <TableRow key={row.index}>
                      <TableCell>{row.index + 2}</TableCell>
                      <TableCell className="max-w-72 truncate" title={row.summary.join(' · ')}>
                        {row.summary.join(' · ') || '—'}
                      </TableCell>
                      <TableCell>
                        {row.errors.length === 0 ? (
                          <Badge variant="success">{importT('valid')}</Badge>
                        ) : (
                          <span className="flex flex-wrap gap-1">
                            {row.errors.map((error, idx) => (
                              <Badge key={`${error.code}-${idx}`} variant="destructive">
                                {fieldLabel(error.field) ? `${fieldLabel(error.field)}: ` : ''}
                                {errorLabel(error.code)}
                              </Badge>
                            ))}
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {previewOk.rows.length > 200 ? (
              <p className="text-xs text-muted-foreground">
                {importT('rowsFound', { count: previewOk.rows.length })}
              </p>
            ) : null}

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={busy || previewOk.validCount === 0}
                onClick={runCommit}
              >
                {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                {busy ? importT('committing') : importT('commit')}
              </Button>
              {previewOk.invalidCount > 0 ? (
                <Button type="button" variant="outline" onClick={downloadErrorReport}>
                  <Download className="size-4" />
                  {importT('downloadErrorReport')}
                </Button>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {commitOk ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CheckCircle2 className="size-5 text-success" />
              {importT('doneTitle')}
            </CardTitle>
            <CardDescription>{importT('doneDescription')}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm font-medium">
              {importT('commitSuccess', { imported: commitOk.imported, skipped: commitOk.skipped })}
            </p>
            <div className="flex gap-2">
              <Button asChild>
                <Link href={`/data/${entity}`}>{importT('viewSection')}</Link>
              </Button>
              <Button type="button" variant="outline" onClick={() => resetAll(entity)}>
                {importT('startOver')}
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {preview?.status === 'error' || commit?.status === 'error' ? (
        <Alert variant="destructive">
          <AlertTriangle className="size-4" />
          <AlertDescription>
            {errorLabel(
              (preview?.status === 'error'
                ? preview.code
                : commit?.status === 'error'
                  ? commit.code
                  : 'generic') ?? 'generic',
            )}
          </AlertDescription>
        </Alert>
      ) : null}

      <p className="text-xs text-muted-foreground">{t('title')}</p>
    </div>
  );
}
