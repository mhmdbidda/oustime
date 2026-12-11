'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { CalendarPlus, Download, FileSpreadsheet, FileText, Loader2, Printer } from 'lucide-react';
import { toast } from 'sonner';
import {
  buildCsv,
  buildICalendar,
  buildPdfTableModel,
  EXPORT_COLUMNS,
  type ExportContext,
  type ExportEntry,
  type PdfTableModel,
} from '@/lib/generation/exports';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export interface ExportToolbarUnscheduled {
  label: string;
  reasonCodes: string[];
}

interface ExportToolbarProps {
  entries: ExportEntry[];
  unscheduled: ExportToolbarUnscheduled[];
  context: ExportContext;
  fileBase: string;
}

type ExportFormat = 'pdf' | 'excel' | 'csv' | 'ical';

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

function isArabicText(value: string): boolean {
  return /[\u0600-\u06FF]/.test(value);
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = '…';
  let result = text;
  while (result.length > 0 && ctx.measureText(result + ellipsis).width > maxWidth) {
    result = result.slice(0, -1);
  }
  return result + ellipsis;
}

function loadLogoImage(url: string | null): Promise<HTMLImageElement | null> {
  if (!url) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 4000);
    image.onload = () => {
      window.clearTimeout(timer);
      resolve(image);
    };
    image.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    image.src = url;
  });
}

function drawBrandHeader(
  ctx: CanvasRenderingContext2D,
  brand: NonNullable<PdfTableModel['brand']>,
  logoImage: HTMLImageElement | null,
  rtl: boolean,
  margin: number,
  width: number,
  availableWidth: number,
  fontFamily: string,
): void {
  const tileSize = 92;
  const tileY = margin - 20;
  const tileX = rtl ? width - margin - tileSize : margin;
  const nameX = rtl ? tileX - 28 : tileX + tileSize + 28;

  if (logoImage) {
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#b3d9db';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(tileX, tileY, tileSize, tileSize, 20);
    ctx.fill();
    ctx.stroke();
    const scale = Math.min(tileSize / logoImage.width, tileSize / logoImage.height, 1);
    const drawnWidth = logoImage.width * scale;
    const drawnHeight = logoImage.height * scale;
    ctx.drawImage(
      logoImage,
      tileX + (tileSize - drawnWidth) / 2,
      tileY + (tileSize - drawnHeight) / 2,
      drawnWidth,
      drawnHeight,
    );
  } else {
    ctx.fillStyle = '#075056';
    ctx.beginPath();
    ctx.roundRect(tileX, tileY, tileSize, tileSize, 20);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 42px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(brand.initials, tileX + tileSize / 2, tileY + tileSize / 2 - 4);
    ctx.fillStyle = '#c0a017';
    ctx.beginPath();
    ctx.roundRect(tileX + 18, tileY + tileSize - 16, tileSize - 36, 6, 3);
    ctx.fill();
  }

  ctx.direction = rtl ? 'rtl' : 'ltr';
  ctx.textAlign = rtl ? 'right' : 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `700 40px ${fontFamily}`;
  ctx.fillStyle = '#06373d';
  ctx.fillText(
    fitText(ctx, brand.name, Math.max(120, availableWidth - tileSize - 160)),
    nameX,
    tileY + tileSize / 2,
  );
}

/**
 * Render the PDF table to canvas pages and embed them in a jsPDF file.
 * Canvas text uses the browser text engine (with the loaded Arabic font),
 * which shapes Arabic correctly — unlike jsPDF's built-in text output.
 * The organization brand (logo image, or initials tile) is drawn on the
 * canvas header of every page.
 */
async function buildPdfBlob(model: PdfTableModel, rtl: boolean): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const styles = getComputedStyle(document.documentElement);
  const arabicFamily = styles.getPropertyValue('--font-arabic').trim();
  const sansFamily = styles.getPropertyValue('--font-sans').trim();
  const fontFamily = [
    arabicFamily,
    sansFamily,
    'IBM Plex Sans Arabic',
    'Plus Jakarta Sans',
    'sans-serif',
  ]
    .filter(Boolean)
    .join(', ');
  const logoImage = model.brand ? await loadLogoImage(model.brand.logoUrl) : null;
  try {
    await document.fonts.load(`700 44px ${fontFamily}`);
    await document.fonts.load(`400 30px ${fontFamily}`);
  } catch {
    // Fall back to system fonts; shaping still applies.
  }

  const width = 1754;
  const height = 1240;
  const margin = 64;
  const brandOffset = model.brand ? 132 : 0;
  const titleHeight = 150 + brandOffset;
  const headerHeight = 62;
  const rowHeight = 54;
  const rowsPerPage = Math.max(
    1,
    Math.floor((height - titleHeight - headerHeight - 90) / rowHeight),
  );
  const columnCount = Math.max(1, model.columns.length);
  const availableWidth = width - margin * 2;
  const columnWidth = availableWidth / columnCount;

  const drawPage = (
    pageRows: string[][],
    pageIndex: number,
    pageCount: number,
  ): HTMLCanvasElement => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    if (model.brand) {
      drawBrandHeader(
        ctx,
        model.brand,
        logoImage,
        rtl,
        margin,
        width,
        availableWidth,
        fontFamily,
      );
    }

    ctx.fillStyle = '#111827';
    ctx.direction = rtl ? 'rtl' : 'ltr';
    ctx.textAlign = rtl ? 'right' : 'left';
    ctx.textBaseline = 'top';
    ctx.font = `700 44px ${fontFamily}`;
    ctx.fillText(
      fitText(ctx, model.title, availableWidth),
      rtl ? width - margin : margin,
      margin - 14 + brandOffset,
    );
    ctx.font = `400 28px ${fontFamily}`;
    ctx.fillStyle = '#4b5563';
    ctx.fillText(
      fitText(ctx, model.subtitle, availableWidth),
      rtl ? width - margin : margin,
      margin + 48 + brandOffset,
    );
    ctx.fillStyle = '#c0a017';
    ctx.fillRect(rtl ? width - margin - 180 : margin, margin + 96 + brandOffset, 180, 6);

    const headerY = titleHeight;
    ctx.fillStyle = '#075056';
    ctx.fillRect(margin, headerY, availableWidth, headerHeight);
    ctx.font = `700 27px ${fontFamily}`;
    ctx.fillStyle = '#ffffff';
    model.columns.forEach((header, columnIndex) => {
      const columnX = rtl
        ? width - margin - (columnIndex + 1) * columnWidth
        : margin + columnIndex * columnWidth;
      const arabic = isArabicText(header);
      ctx.direction = arabic ? 'rtl' : 'ltr';
      ctx.textAlign = arabic ? 'right' : 'left';
      ctx.fillText(
        fitText(ctx, header, columnWidth - 24),
        arabic ? columnX + columnWidth - 12 : columnX + 12,
        headerY + 16,
      );
    });

    ctx.font = `400 26px ${fontFamily}`;
    pageRows.forEach((row, rowIndex) => {
      const y = headerY + headerHeight + rowIndex * rowHeight;
      ctx.fillStyle = rowIndex % 2 === 0 ? '#ffffff' : '#eef5f5';
      ctx.fillRect(margin, y, availableWidth, rowHeight);
      row.forEach((cell, columnIndex) => {
        const columnX = rtl
          ? width - margin - (columnIndex + 1) * columnWidth
          : margin + columnIndex * columnWidth;
        const arabic = isArabicText(cell);
        ctx.direction = arabic ? 'rtl' : 'ltr';
        ctx.textAlign = arabic ? 'right' : 'left';
        ctx.fillStyle = '#111827';
        ctx.fillText(
          fitText(ctx, cell, columnWidth - 24),
          arabic ? columnX + columnWidth - 12 : columnX + 12,
          y + 13,
        );
      });
    });

    ctx.strokeStyle = '#b3d9db';
    ctx.lineWidth = 2;
    ctx.strokeRect(margin, headerY, availableWidth, headerHeight + pageRows.length * rowHeight);
    for (let columnIndex = 1; columnIndex < columnCount; columnIndex += 1) {
      const x = rtl
        ? width - margin - columnIndex * columnWidth
        : margin + columnIndex * columnWidth;
      ctx.beginPath();
      ctx.moveTo(x, headerY);
      ctx.lineTo(x, headerY + headerHeight + pageRows.length * rowHeight);
      ctx.stroke();
    }

    ctx.direction = 'ltr';
    ctx.textAlign = 'right';
    ctx.font = `400 24px ${fontFamily}`;
    ctx.fillStyle = '#6b7280';
    ctx.fillText(`${pageIndex + 1} / ${pageCount}`, width - margin, height - 52);
    return canvas;
  };

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pages: string[][][] = [];
  if (model.rows.length === 0) pages.push([]);
  for (let index = 0; index < model.rows.length; index += rowsPerPage) {
    pages.push(model.rows.slice(index, index + rowsPerPage));
  }
  pages.forEach((pageRows, pageIndex) => {
    if (pageIndex > 0) doc.addPage('a4', 'landscape');
    const canvas = drawPage(pageRows, pageIndex, pages.length);
    doc.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 297, 210);
  });
  return doc.output('blob');
}

export function ExportToolbar({ entries, unscheduled, context, fileBase }: ExportToolbarProps) {
  const t = useTranslations('Exports');
  const tSchedules = useTranslations('Schedules');
  const locale = useLocale();
  const [busy, setBusy] = useState<ExportFormat | null>(null);

  const headers = Object.fromEntries(
    EXPORT_COLUMNS.map((column) => [column, t(`columns.${column}`)]),
  ) as Record<(typeof EXPORT_COLUMNS)[number], string>;

  const unscheduledSection = {
    headers: { session: t('unscheduledSession'), reasons: t('unscheduledReasons') },
    rows: unscheduled.map((row) => ({
      sessionLabel: row.label,
      reasonsLabel: row.reasonCodes
        .map((code) => {
          const key = `reasons.${code}` as Parameters<typeof tSchedules>[0];
          return tSchedules.has(key) ? tSchedules(key) : code;
        })
        .join(' · '),
    })),
  };

  async function handleExport(format: ExportFormat): Promise<void> {
    if (busy) return;
    setBusy(format);
    try {
      if (format === 'csv') {
        downloadBlob(
          new Blob([buildCsv(headers, entries, unscheduledSection)], {
            type: 'text/csv;charset=utf-8',
          }),
          `${fileBase}.csv`,
        );
      } else if (format === 'excel') {
        const { buildExcelBuffer } = await import('@/lib/generation/exports');
        downloadBlob(
          new Blob(
            [
              await buildExcelBuffer(headers, entries, unscheduledSection, {
                organizationName: context.organization?.name,
                title: context.title,
                subtitle: context.subtitle,
              }),
            ],
            {
              type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            },
          ),
          `${fileBase}.xlsx`,
        );
      } else if (format === 'ical') {
        downloadBlob(
          new Blob([buildICalendar(entries, context)], { type: 'text/calendar;charset=utf-8' }),
          `${fileBase}.ics`,
        );
      } else {
        const model = buildPdfTableModel(headers, entries, context);
        const blob = await buildPdfBlob(model, locale === 'ar');
        downloadBlob(blob, `${fileBase}.pdf`);
      }
      toast.success(t('downloaded'));
    } catch {
      toast.error(t('failed'));
    } finally {
      setBusy(null);
    }
  }

  const disabled = entries.length === 0 || busy !== null;
  const button = (format: ExportFormat, label: string, Icon: typeof FileText) => (
    <Button
      key={format}
      type="button"
      variant="outline"
      size="sm"
      disabled={disabled}
      onClick={() => void handleExport(format)}
    >
      {busy === format ? <Loader2 className="size-4 animate-spin" /> : <Icon className="size-4" />}
      <span dir="ltr">{label}</span>
    </Button>
  );

  return (
    <Card className="print:hidden">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-2">
        {button('pdf', t('pdf'), FileText)}
        {button('excel', t('excel'), FileSpreadsheet)}
        {button('csv', t('csv'), Download)}
        {button('ical', t('ical'), CalendarPlus)}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={entries.length === 0}
          onClick={() => window.print()}
        >
          <Printer className="size-4" />
          {t('print')}
        </Button>
        {busy ? <span className="text-sm text-muted-foreground">{t('exporting')}</span> : null}
      </CardContent>
    </Card>
  );
}
