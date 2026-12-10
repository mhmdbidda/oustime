'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { getSessionContext } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { canEditData } from '@/lib/permissions';
import { fieldErrorsFromZod, mapDatabaseError } from '@/lib/actions/shared';
import {
  constraintFormSchema,
  constraintRowValues,
  constraintTargetTable,
  type ConstraintFormInput,
} from '@/lib/constraints/schemas';

export type ConstraintMutationResult =
  | { ok: true }
  | { ok: false; code: string; fieldErrors?: Record<string, string> };

const deleteConstraintSchema = z.object({
  id: z.string().uuid('generic'),
  locale: z.string().optional(),
});

const toggleConstraintSchema = z.object({
  id: z.string().uuid('generic'),
  active: z.boolean(),
  locale: z.string().optional(),
});

function revalidateConstraints(locale: string): void {
  for (const current of new Set([locale, 'en', 'ar'])) {
    revalidatePath(`/${current}/constraints`);
    revalidatePath(`/${current}/generate`);
    revalidatePath(`/${current}/dashboard`);
  }
}

async function requireEditor(): Promise<
  { ok: true; organizationId: string; userId: string } | { ok: false; code: string }
> {
  if (!env.isSupabaseConfigured) return { ok: false, code: 'notConfigured' };
  const context = await getSessionContext();
  if (!context?.active) return { ok: false, code: 'notAuthenticated' };
  if (!canEditData(context.role)) return { ok: false, code: 'unauthorized' };
  return { ok: true, organizationId: context.active.organization.id, userId: context.user.id };
}

async function targetExists(
  organizationId: string,
  input: ConstraintFormInput,
): Promise<boolean> {
  const table = constraintTargetTable(input);
  if (!table || !input.targetId) return table === null;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from(table)
    .select('id')
    .eq('organization_id', organizationId)
    .eq('id', input.targetId)
    .maybeSingle();
  return !error && Boolean(data);
}

export async function saveConstraintAction(
  payload: unknown,
  locale = 'en',
): Promise<ConstraintMutationResult> {
  const parsed = constraintFormSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, code: 'invalidInput', fieldErrors: fieldErrorsFromZod(parsed.error) };
  }

  const gate = await requireEditor();
  if (!gate.ok) return { ok: false, code: gate.code };

  if (!(await targetExists(gate.organizationId, parsed.data))) {
    return {
      ok: false,
      code: 'invalidInput',
      fieldErrors: { targetId: 'invalidValue' },
    };
  }

  const values = constraintRowValues(parsed.data);
  const supabase = await createClient();

  if (parsed.data.id) {
    const { data: existing, error: existingError } = await supabase
      .from('constraints')
      .select('id')
      .eq('organization_id', gate.organizationId)
      .eq('id', parsed.data.id)
      .maybeSingle();
    if (existingError) return { ok: false, code: 'generic' };
    if (!existing) return { ok: false, code: 'notFound' };

    const { error } = await supabase
      .from('constraints')
      .update(values)
      .eq('organization_id', gate.organizationId)
      .eq('id', parsed.data.id);
    if (error) return { ok: false, code: mapDatabaseError(error.message, error.code) };
  } else {
    const { error } = await supabase.from('constraints').insert({
      ...values,
      organization_id: gate.organizationId,
    });
    if (error) return { ok: false, code: mapDatabaseError(error.message, error.code) };
  }

  revalidateConstraints(locale);
  return { ok: true };
}

export async function deleteConstraintAction(input: {
  id: string;
  locale?: string;
}): Promise<ConstraintMutationResult> {
  const parsed = deleteConstraintSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalidInput' };

  const gate = await requireEditor();
  if (!gate.ok) return { ok: false, code: gate.code };

  const supabase = await createClient();
  const { error, count } = await supabase
    .from('constraints')
    .delete({ count: 'exact' })
    .eq('organization_id', gate.organizationId)
    .eq('id', parsed.data.id);
  if (error) return { ok: false, code: mapDatabaseError(error.message, error.code) };
  if (!count) return { ok: false, code: 'notFound' };

  revalidateConstraints(parsed.data.locale ?? 'en');
  return { ok: true };
}

export async function toggleConstraintAction(input: {
  id: string;
  active: boolean;
  locale?: string;
}): Promise<ConstraintMutationResult> {
  const parsed = toggleConstraintSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalidInput' };

  const gate = await requireEditor();
  if (!gate.ok) return { ok: false, code: gate.code };

  const supabase = await createClient();
  const { error, count } = await supabase
    .from('constraints')
    .update({ active: parsed.data.active }, { count: 'exact' })
    .eq('organization_id', gate.organizationId)
    .eq('id', parsed.data.id);
  if (error) return { ok: false, code: mapDatabaseError(error.message, error.code) };
  if (!count) return { ok: false, code: 'notFound' };

  revalidateConstraints(parsed.data.locale ?? 'en');
  return { ok: true };
}
