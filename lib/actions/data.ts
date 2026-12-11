'use server';

import { z } from 'zod';
import { revalidateData } from '@/lib/data/revalidate';
import { createClient } from '@/lib/supabase/server';
import { getSessionContext } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { canEditData } from '@/lib/permissions';
import {
  fieldErrorsFromZod,
  mapDatabaseError,
  readLocale,
  readText,
} from '@/lib/actions/shared';
import type { EntityFormState } from '@/lib/data/schemas';
import { parseEntityData } from '@/lib/data/schemas';
import { readEntityForm } from '@/lib/data/mappers';
import { persistEntity, toSnakeValues } from '@/lib/data/persist';
import { invalidateMappedInputCache } from '@/lib/generation/mapped-input-cache';
import { isDataEntity, type DataEntity } from '@/lib/data/types';
import type { Json } from '@/types/database';
import dataset from '@/supabase/seed/demo-dataset.json';

export type SeedActionState = {
  status: 'idle' | 'error' | 'success';
  code?: string;
  count?: number;
};

function snakeField(key: string): string {
  if (key === 'groupIds') return 'group_ids';
  if (key === 'nameAr') return 'name_ar';
  if (key === 'fullName') return 'full_name';
  if (key === 'fullNameAr') return 'full_name_ar';
  return key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
}

function formError(
  code: string,
  fieldErrors?: Record<string, string>,
  entity?: DataEntity,
): EntityFormState {
  return { status: 'error', code, fieldErrors, entity };
}

export async function saveEntityAction(
  _previous: EntityFormState,
  formData: FormData,
): Promise<EntityFormState> {
  const locale = readLocale(formData);
  const entityValue = readText(formData, 'entity');

  if (!isDataEntity(entityValue)) {
    return formError('invalidInput');
  }

  const entity = entityValue;
  const idRaw = readText(formData, 'id');
  const id = idRaw ? idRaw : null;

  if (id !== null && !z.string().uuid().safeParse(id).success) {
    return formError('invalidInput', undefined, entity);
  }

  if (!env.isSupabaseConfigured) {
    return formError('notConfigured', undefined, entity);
  }

  const context = await getSessionContext();

  if (!context?.active) {
    return formError('notAuthenticated', undefined, entity);
  }

  if (!canEditData(context.role)) {
    return formError('unauthorized', undefined, entity);
  }

  const parsed = parseEntityData(entity, readEntityForm(entity, formData));

  if (!parsed.success) {
    const rawErrors = fieldErrorsFromZod(parsed.error);
    const fieldErrors: Record<string, string> = {};

    for (const [field, message] of Object.entries(rawErrors)) {
      fieldErrors[snakeField(field)] = message;
    }

    return formError('invalidInput', fieldErrors, entity);
  }

  const data = parsed.data as Record<string, unknown>;

  if (entity === 'sessions' && Array.isArray(data['groupIds'])) {
    data['groupIds'] = [...new Set(data['groupIds'] as string[])];
  }
  if (entity === 'doctors' && Array.isArray(data['preferredDays'])) {
    data['preferredDays'] = [...new Set(data['preferredDays'] as number[])];
  }

  const supabase = await createClient();
  const result = await persistEntity(
    supabase,
    context.active.organization.id,
    entity,
    toSnakeValues(data),
    id,
  );

  if (!result.ok) {
    if (result.code === 'invalidReference') {
      const fieldErrors: Record<string, string> = {};
      if (result.field) {
        fieldErrors[result.field] = 'generic';
      }
      return formError('invalidReference', fieldErrors, entity);
    }

    if (result.code === 'notFound') {
      return formError('notFound', undefined, entity);
    }

    if (result.dbCode === '23505') {
      return formError('duplicate', undefined, entity);
    }

    return formError(mapDatabaseError(result.dbMessage, result.dbCode), undefined, entity);
  }

  revalidateData(locale, entity);

  return { status: 'success', entity };
}

const deleteInputSchema = z.object({
  entity: z.string(),
  id: z.string().uuid('generic'),
});

export async function deleteEntityAction(input: {
  entity: string;
  id: string;
}): Promise<{ ok: true } | { ok: false; code: string }> {
  const parsed = deleteInputSchema.safeParse(input);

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

  const entity = parsed.data.entity;
  const supabase = await createClient();
  const { error, count } = await supabase
    .from(entity)
    .delete({ count: 'exact' })
    .eq('id', parsed.data.id)
    .eq('organization_id', context.active.organization.id);

  if (error) {
    return { ok: false, code: mapDatabaseError(error.message, error.code) };
  }

  if ((count ?? 0) === 0) {
    return { ok: false, code: 'notFound' };
  }

  invalidateMappedInputCache(context.active.organization.id);
  revalidateData('en', entity);
  revalidateData('ar', entity);

  return { ok: true };
}

export type SeedExamActionState = SeedActionState;

function numericField(data: unknown, key: string): number {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return 0;
  }
  const value = (data as Record<string, unknown>)[key];
  return typeof value === 'number' ? value : 0;
}

/** Sum the RPC's per-entity counts, skipping keys that recount rows already
 * included in another key (exam sessions are part of the sessions total). */
function rpcRecordCount(data: unknown, excludedKeys: readonly string[]): number {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return 0;
  }
  const excluded = new Set(excludedKeys);
  return Object.entries(data as Record<string, unknown>).reduce<number>((sum, [key, value]) => {
    if (excluded.has(key)) {
      return sum;
    }
    return sum + (typeof value === 'number' ? value : 0);
  }, 0);
}

async function runSeedAction(formData: FormData, examOnly: boolean): Promise<SeedActionState> {
  const locale = readLocale(formData);

  if (!env.isSupabaseConfigured) {
    return { status: 'error', code: 'notConfigured' };
  }

  const context = await getSessionContext();

  if (!context?.active) {
    return { status: 'error', code: 'notAuthenticated' };
  }

  if (!canEditData(context.role)) {
    return { status: 'error', code: 'unauthorized' };
  }

  const supabase = await createClient();
  const { data, error } = examOnly
    ? await supabase.rpc('seed_demo_exam_data', {
        p_organization_id: context.active.organization.id,
      })
    : await supabase.rpc('seed_demo_data', {
        p_organization_id: context.active.organization.id,
        p_dataset: dataset as unknown as Json,
      });

  if (error) {
    const message = (error.message ?? '').toLowerCase();

    if (message.includes('demo_data_exists')) {
      return { status: 'error', code: 'demoDataExists' };
    }
    if (message.includes('demo_exam_no_courses')) {
      return { status: 'error', code: 'demoExamNoCourses' };
    }
    if (message.includes('unauthorized')) {
      return { status: 'error', code: 'unauthorized' };
    }

    return { status: 'error', code: mapDatabaseError(error.message, error.code) };
  }

  // The exam backfill reports how many exam sessions it created; the full
  // seed reports per-entity totals (exam_sessions is a subset of sessions).
  const count = examOnly
    ? numericField(data, 'exam_sessions_created')
    : rpcRecordCount(data, ['exam_sessions']);

  invalidateMappedInputCache(context.active.organization.id);
  revalidateData(locale);
  revalidateData('en');
  revalidateData('ar');

  return { status: 'success', count };
}

export async function seedDemoAction(
  _previous: SeedActionState,
  formData: FormData,
): Promise<SeedActionState> {
  return runSeedAction(formData, false);
}

/**
 * Backfills demo exam sessions (one per course) and the demo exam_config
 * into a workspace that already has academic data. The RPC is idempotent:
 * courses that already have an exam session are skipped, so running it
 * again adds nothing.
 */
export async function seedDemoExamAction(
  _previous: SeedActionState,
  formData: FormData,
): Promise<SeedActionState> {
  return runSeedAction(formData, true);
}
