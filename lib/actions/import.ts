'use server';

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { getSessionContext } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { canEditData } from '@/lib/permissions';
import { mapDatabaseError } from '@/lib/actions/shared';
import { revalidateData } from '@/lib/data/revalidate';
import {
  importCommitRateLimiter,
  importRateLimiter,
  retryAfterSeconds as rateLimitRetryAfterSeconds,
} from '@/lib/security/rate-limit';
import {
  buildMappedRows,
  normalizeImportRow,
  type NormalizedImportRow,
} from '@/lib/data/import-normalize';
import { persistEntity } from '@/lib/data/persist';
import { getDataLookups, getImportLookups } from '@/lib/supabase/queries/data';
import {
  IMPORT_ROW_LIMIT,
  isDataEntity,
  type DataEntity,
  type ImportCommitResult,
  type ImportPreviewResult,
  type ImportRowError,
  type ImportSourceRow,
} from '@/lib/data/types';

const sourceRowSchema = z
  .record(z.string().min(1).max(200), z.string().max(5000))
  .refine((row) => Object.keys(row).length <= 256, { message: 'maxItems' })
  .refine(
    (row) =>
      Object.keys(row).every((key) => !['__proto__', 'constructor', 'prototype'].includes(key)),
    { message: 'invalidInput' },
  );

const importInputSchema = z.object({
  entity: z.string().max(64),
  mapping: z
    .record(z.string().min(1).max(200), z.string().max(200))
    .refine((mapping) => Object.keys(mapping).length <= 256, { message: 'maxItems' })
    .refine(
      (mapping) =>
        Object.keys(mapping).every(
          (key) => !['__proto__', 'constructor', 'prototype'].includes(key),
        ),
      { message: 'invalidInput' },
    ),
  rows: z.array(sourceRowSchema).max(IMPORT_ROW_LIMIT),
});

type ImportInput = z.infer<typeof importInputSchema>;

async function prepareImport(
  input: unknown,
  bucket: 'preview' | 'commit' = 'preview',
): Promise<
  | {
      ok: true;
      entity: DataEntity;
      normalized: NormalizedImportRow[];
      usedKeys: Set<string>;
    }
  | { ok: false; code: string; retryAfterSeconds?: number }
> {
  const parsed = importInputSchema.safeParse(input);

  if (!parsed.success || !isDataEntity(parsed.data.entity)) {
    return { ok: false, code: 'invalidInput' };
  }

  if (!env.isSupabaseConfigured) {
    return { ok: false, code: 'notConfigured' };
  }

  const context = await getSessionContext();

  if (!context?.active) {
    return { ok: false, code: 'notAuthenticated' };
  }

  if (!canEditData(context.role)) {
    return { ok: false, code: 'unauthorized' };
  }

  const limiter = bucket === 'commit' ? importCommitRateLimiter : importRateLimiter;
  const rateLimit = limiter.consume(context.user.id, bucket);
  if (!rateLimit.allowed) {
    return {
      ok: false,
      code: 'rateLimited',
      retryAfterSeconds: rateLimitRetryAfterSeconds(rateLimit),
    };
  }

  const entity = parsed.data.entity;
  const mapped = buildMappedRows(
    parsed.data.rows as ImportSourceRow[],
    parsed.data.mapping,
    entity,
  );

  const lookups = await getDataLookups(context.active.organization.id);
  const importLookups = await getImportLookups(context.active.organization.id, lookups);
  const usedKeys = new Set<string>();

  const normalized = mapped.map((row, index) =>
    normalizeImportRow(entity, index, row, importLookups, usedKeys),
  );

  return { ok: true, entity, normalized, usedKeys };
}

function flattenErrors(normalized: NormalizedImportRow[]): ImportRowError[] {
  const errors: ImportRowError[] = [];

  for (const row of normalized) {
    for (const error of row.errors) {
      errors.push(error);
    }
  }

  return errors;
}

export async function previewImportAction(input: ImportInput): Promise<ImportPreviewResult> {
  const prepared = await prepareImport(input, 'preview');

  if (!prepared.ok) {
    return {
      status: 'error',
      code: prepared.code,
      ...(prepared.retryAfterSeconds !== undefined
        ? { retryAfterSeconds: prepared.retryAfterSeconds }
        : {}),
    };
  }

  const rows = prepared.normalized.map((row) => ({
    index: row.index,
    summary: row.summary,
    errors: row.errors,
  }));
  const invalidCount = rows.filter((row) => row.errors.length > 0).length;

  return {
    status: 'ok',
    entity: prepared.entity,
    total: rows.length,
    validCount: rows.length - invalidCount,
    invalidCount,
    rows,
    errors: flattenErrors(prepared.normalized),
  };
}

export async function commitImportAction(input: ImportInput): Promise<ImportCommitResult> {
  const prepared = await prepareImport(input, 'commit');

  if (!prepared.ok) {
    return {
      status: 'error',
      code: prepared.code,
      ...(prepared.retryAfterSeconds !== undefined
        ? { retryAfterSeconds: prepared.retryAfterSeconds }
        : {}),
    };
  }

  const context = await getSessionContext();

  if (!context?.active) {
    return { status: 'error', code: 'notAuthenticated' };
  }

  const organizationId = context.active.organization.id;
  const supabase = await createClient();
  const errors: ImportRowError[] = [];
  let imported = 0;
  let skipped = 0;

  for (const row of prepared.normalized) {
    if (row.errors.length > 0) {
      skipped += 1;
      errors.push(...row.errors);
      continue;
    }

    const result = await persistEntity(supabase, organizationId, prepared.entity, row.values, null);

    if (result.ok) {
      imported += 1;
    } else {
      skipped += 1;
      if (result.dbCode === '23505') {
        errors.push({ code: 'alreadyExists' });
      } else if (result.code === 'invalidReference') {
        errors.push({ code: 'invalidReference', field: result.field });
      } else {
        errors.push({ code: mapDatabaseError(result.dbMessage, result.dbCode) });
      }
    }
  }

  const locale = context.profile?.locale === 'ar' ? 'ar' : 'en';
  revalidateData(locale, prepared.entity);
  revalidateData('en', prepared.entity);
  revalidateData('ar', prepared.entity);

  return {
    status: 'ok',
    entity: prepared.entity,
    total: prepared.normalized.length,
    imported,
    skipped,
    errors,
  };
}
