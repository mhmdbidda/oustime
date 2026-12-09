'use client';

import { useMemo, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { Link, useRouter } from '@/i18n/navigation';
import { commitImportAction, previewImportAction } from '@/lib/actions/import';
import {
  autoMapHeaders,
} from '@/lib/data/import-normalize';
import {
  importTemplateHeaders,
  importTemplateRows,
} from '@/lib/data/import-fields';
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
  'flex h-10 w-full items-center rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function csvEscape(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function ImportWizard({ entities }: { entities: ImportWizardEntity[] }) {
  const t = useTranslations('Data');
  const importT = useTranslations('Data.import');
  const errorT = useTranslations('Data.import.errors');
  const fieldsT = useTranslations('Data.fields');
  const common = useTranslations('Common');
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
  }

  async function handleFile(file: File | undefined) {
    setNotice(null);
    setPreview(null);
    setCommit(null);

    if (!file) {
      return;
    }

    if (file.size > IMPORT_FILE_SIZE_LIMIT) {
      setNotice(importT('fileTooLarge'));
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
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

  function downloadTemplate(format: 'csv' | 'xlsx') {
    const aoa = [importTemplateHeaders(entity), ...importTemplateRows(entity)];

    if (format === 'csv') {
      const csv = aoa.map((row) => row.map(csvEscape).join(',')).join('\n');
      downloadBlob(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }), `${entity}-template.csv`);
      return;
    }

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

  function downloadErrorReport() {
    if (!preview || preview.status !== 'ok') {
      return;
    }

    const lines = [
      ['row', 'field', 'value', 'error'].map(csvEscape).join(','),
    ];

    for (const row of preview.rows) {
      for (const error of row.errors) {
        lines.push(
          [String(row.index + 2), fieldLabel(error.field), error.value ?? '', errorLabel(error.code)]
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
  const canPreview = headers.length > 0 && rows.length > 0 && requiredUnmapped.length === 0 && !busy;
  const previewOk = preview?.status === 'ok' ? preview : null;
  const commitOk = commit?.status === 'ok' ? commit : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground">
        {[importT('stepEntity'), importT('stepFile'), importT('stepMap'), importT('stepPreview')].map(
          (label, index) => (
            <span key={label} className="flex items-center gap-2">
              <Badge variant={index === 0 ? 'default' : 'outline'}>{label}</Badge>
              {index < 3 ? <span aria-hidden>→</span> : null}
            </span>
          ),
        )}
      </div>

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
              <Button type="button" variant="outline" size="sm" onClick={() => downloadTemplate('csv')}>
                <Download className="size-4" />
                {importT('downloadCsv')}
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => downloadTemplate('xlsx')}>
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
                    onChange={(event) =>
                      setMapping((prev) => ({ ...prev, [field.key]: event.target.value }))
                    }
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
              <Button type="button" variant="outline" disabled={busy} onClick={() => resetAll(entity)}>
                <RotateCcw className="size-4" />
                {importT('startOver')}
              </Button>
            </div>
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
              <Badge variant={previewOk.invalidCount > 0 ? 'destructive' : 'outline'} className="gap-1">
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
              <Button type="button" disabled={busy || previewOk.validCount === 0} onClick={runCommit}>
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
            {errorLabel((preview?.status === 'error' ? preview.code : commit?.status === 'error' ? commit.code : 'generic') ?? 'generic')}
          </AlertDescription>
        </Alert>
      ) : null}

      <p className="text-xs text-muted-foreground">{common('appName')} · {t('title')}</p>
    </div>
  );
}
