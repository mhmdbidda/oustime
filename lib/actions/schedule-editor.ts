'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { getSessionContext } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { canEditData } from '@/lib/permissions';
import { mapDatabaseError } from '@/lib/actions/shared';
import {
  applyEntryLocks,
  buildPreviousResult,
  candidateEntries,
  placementsFromEntries,
  summarizeValidation,
  validateDrop,
  type DropIssue,
  type EditorValidationSummary,
  type ScheduleEditorEntry,
} from '@/lib/schedule/editor';
import { resolveAffected, validateSchedule } from '@/lib/scheduler';
import type { SchedulerInput } from '@/lib/scheduler';
import { runStatsFromResult, toPersistableResult } from '@/lib/generation/mapper';
import { getGenerationSource } from '@/lib/supabase/queries/generation';
import { getMappedInput, setMappedInput } from '@/lib/generation/mapped-input-cache';
import { getScheduleEntries } from '@/lib/supabase/queries/schedule-editor';
import { mapSourceToSchedulerInput } from '@/lib/generation/mapper';
import type { Json, Schedule } from '@/types/database';

const entrySchema = z.object({
  sessionId: z.string().uuid('generic'),
  day: z.number().int('integer').min(0, 'numberRange').max(366, 'numberRange'),
  period: z.number().int('integer').min(0, 'numberRange').max(50, 'numberRange'),
  roomId: z.string().uuid('generic').nullable(),
  locked: z.boolean(),
});

const entriesSchema = z.array(entrySchema).max(5000, 'maxItems');

const scheduleIdSchema = z.string().uuid('generic');

const moveSchema = z.object({
  scheduleId: scheduleIdSchema,
  locale: z.string().optional(),
  sessionId: z.string().uuid('generic'),
  day: z.number().int('integer').min(0, 'numberRange').max(366, 'numberRange'),
  period: z.number().int('integer').min(0, 'numberRange').max(50, 'numberRange'),
  roomId: z.string().uuid('generic').nullable(),
});

const replaceSchema = z.object({
  scheduleId: scheduleIdSchema,
  locale: z.string().optional(),
  entries: entriesSchema,
});

const lockSchema = z.object({
  scheduleId: scheduleIdSchema,
  locale: z.string().optional(),
  sessionId: z.string().uuid('generic'),
  locked: z.boolean(),
});

export type { EditorValidationSummary };

export type EditorMutationResult =
  | {
      ok: true;
      entries: ScheduleEditorEntry[];
      validation: EditorValidationSummary;
      score: number;
    }
  | { ok: false; code: string; issues?: DropIssue[] };

export type ReoptimizeResult =
  | {
      ok: true;
      entries: ScheduleEditorEntry[];
      validation: EditorValidationSummary;
      score: number;
      scheduled: number;
      unscheduled: number;
    }
  | { ok: false; code: string };

export type VersionActionResult =
  | { ok: true; scheduleId: string; version?: number }
  | { ok: false; code: string };

export type PublishResult =
  | { ok: true; shareToken: string | null; published: boolean }
  | { ok: false; code: string };

async function requireEditor(): Promise<
  { ok: true; organizationId: string; userId: string } | { ok: false; code: string }
> {
  if (!env.isSupabaseConfigured) return { ok: false, code: 'notConfigured' };
  const context = await getSessionContext();
  if (!context?.active) return { ok: false, code: 'notAuthenticated' };
  if (!canEditData(context.role)) return { ok: false, code: 'unauthorized' };
  return { ok: true, organizationId: context.active.organization.id, userId: context.user.id };
}

interface EditorContext {
  schedule: Schedule;
  input: SchedulerInput;
  entries: ScheduleEditorEntry[];
  unscheduled: Array<{ sessionId: string; reasons: string[] }>;
}

/**
 * The mapped engine input is built from ~15 source tables and is unchanged
 * by editor moves (only entry locks are applied on top, per request), so
 * it is served from the shared short-lived cache (primed by the editor
 * page load). Entries are always fetched fresh.
 */
async function loadMappedInput(
  organizationId: string,
  mode: Schedule['mode'],
): Promise<SchedulerInput | null> {
  const hit = getMappedInput(organizationId, mode);
  if (hit) return hit;
  const source = await getGenerationSource(organizationId);
  if (source.status === 'error') return null;
  const mapped = mapSourceToSchedulerInput(source.source, { mode });
  setMappedInput(organizationId, mode, mapped.input);
  return mapped.input;
}

async function loadContext(
  organizationId: string,
  scheduleId: string,
): Promise<EditorContext | null> {
  const supabase = await createClient();
  const { data: schedule, error } = await supabase
    .from('schedules')
    .select('*')
    .eq('organization_id', organizationId)
    .eq('id', scheduleId)
    .maybeSingle();
  if (error || !schedule) return null;

  const [mappedInput, entriesResult, runResult] = await Promise.all([
    loadMappedInput(organizationId, (schedule as Schedule).mode),
    getScheduleEntries(organizationId, scheduleId),
    supabase
      .from('scheduler_runs')
      .select('stats, algorithm, seed')
      .eq('organization_id', organizationId)
      .eq('schedule_id', scheduleId)
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (!mappedInput || entriesResult.status === 'error' || runResult.error) {
    return null;
  }
  const runStats = runResult.data?.stats as Json | null;
  const unscheduledRaw =
    runStats && typeof runStats === 'object' && !Array.isArray(runStats)
      ? (runStats as Record<string, Json | undefined>).unscheduled
      : undefined;
  const unscheduled: Array<{ sessionId: string; reasons: string[] }> = Array.isArray(unscheduledRaw)
    ? unscheduledRaw.flatMap((item) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
        const record = item as Record<string, Json | undefined>;
        const sessionId = record.sessionId;
        const reasons = Array.isArray(record.reasons)
          ? record.reasons.filter((reason): reason is string => typeof reason === 'string')
          : [];
        return typeof sessionId === 'string' ? [{ sessionId, reasons }] : [];
      })
    : [];

  const entries = entriesResult.entries;
  return {
    schedule: schedule as Schedule,
    input: applyEntryLocks(mappedInput, entries),
    entries,
    unscheduled,
  };
}

function structureError(
  input: SchedulerInput,
  entries: readonly ScheduleEditorEntry[],
): string | null {
  const sessionIds = new Set(input.sessions.map((session) => session.id));
  const roomIds = new Set((input.rooms ?? []).map((room) => room.id));
  const days = new Set(input.days);
  const seen = new Set<string>();
  for (const entry of entries) {
    if (!sessionIds.has(entry.sessionId)) return 'invalidSession';
    if (entry.roomId !== null && !roomIds.has(entry.roomId)) return 'invalidRoom';
    if (!days.has(entry.day)) return 'invalidSlot';
    if (entry.period < 0 || entry.period >= input.periodsPerDay) return 'invalidSlot';
    if (seen.has(entry.sessionId)) return 'duplicatePlacement';
    seen.add(entry.sessionId);
  }
  return null;
}

async function replaceEntries(
  scheduleId: string,
  entries: readonly ScheduleEditorEntry[],
): Promise<{ ok: true } | { ok: false; code: string }> {
  const supabase = await createClient();
  const payload = entries.map((entry) => ({
    sessionId: entry.sessionId,
    day: entry.day,
    period: entry.period,
    roomId: entry.roomId,
    locked: entry.locked,
  }));
  const { error } = await supabase.rpc('replace_schedule_entries', {
    p_schedule_id: scheduleId,
    p_entries: payload as unknown as Json,
  });
  if (error) return { ok: false, code: mapDatabaseError(error.message, error.code) };
  return { ok: true };
}

/**
 * Persist exactly one changed entry (a move or a room change) with a
 * targeted UPDATE/INSERT instead of rewriting every entry. This keeps
 * Realtime traffic — and the refetches it would otherwise trigger — to a
 * single row. Existing locks are preserved on updates.
 */
async function persistSingleEntry(
  organizationId: string,
  scheduleId: string,
  entry: ScheduleEditorEntry,
  exists: boolean,
): Promise<{ ok: true } | { ok: false; code: string }> {
  const supabase = await createClient();
  if (exists) {
    const { error } = await supabase
      .from('schedule_entries')
      .update({ day: entry.day, period: entry.period, room_id: entry.roomId })
      .eq('organization_id', organizationId)
      .eq('schedule_id', scheduleId)
      .eq('session_id', entry.sessionId);
    if (error) return { ok: false, code: mapDatabaseError(error.message, error.code) };
    return { ok: true };
  }
  const { error } = await supabase.from('schedule_entries').insert({
    organization_id: organizationId,
    schedule_id: scheduleId,
    session_id: entry.sessionId,
    day: entry.day,
    period: entry.period,
    room_id: entry.roomId,
    locked: entry.locked,
  });
  if (error) return { ok: false, code: mapDatabaseError(error.message, error.code) };
  return { ok: true };
}

function revalidateEditor(locale: string, scheduleId: string): void {
  // Only the acting locale's pages are revalidated on the hot path; the
  // other locale's schedule pages are dynamic and re-render on visit.
  const current = locale === 'ar' || locale === 'en' ? locale : 'en';
  revalidatePath(`/${current}/schedules`);
  revalidatePath(`/${current}/schedules/${scheduleId}`);
  revalidatePath(`/${current}/schedules/${scheduleId}/edit`);
  revalidatePath(`/${current}/schedules/${scheduleId}/versions`);
}

export async function loadEditorStateAction(input: {
  scheduleId: string;
}): Promise<EditorMutationResult> {
  const parsed = z.object({ scheduleId: scheduleIdSchema }).safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalidInput' };

  const gate = await requireEditor();
  if (!gate.ok) return { ok: false, code: gate.code };

  const context = await loadContext(gate.organizationId, parsed.data.scheduleId);
  if (!context) return { ok: false, code: 'notFound' };

  const validation = validateSchedule(context.input, placementsFromEntries(context.entries));
  return {
    ok: true,
    entries: context.entries,
    validation: summarizeValidation(validation),
    score: validation.score,
  };
}

export async function moveEntryAction(input: unknown): Promise<EditorMutationResult> {
  const parsed = moveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalidInput' };

  const gate = await requireEditor();
  if (!gate.ok) return { ok: false, code: gate.code };

  const context = await loadContext(gate.organizationId, parsed.data.scheduleId);
  if (!context) return { ok: false, code: 'notFound' };

  if (!context.input.sessions.some((session) => session.id === parsed.data.sessionId)) {
    return { ok: false, code: 'invalidSession' };
  }

  const target = {
    day: parsed.data.day,
    period: parsed.data.period,
    roomId: parsed.data.roomId,
  };
  const baseValidation = validateSchedule(
    context.input,
    placementsFromEntries(context.entries),
  );
  const check = validateDrop(context.input, context.entries, parsed.data.sessionId, target, {
    baseValidation,
  });
  if (!check.valid) {
    return { ok: false, code: 'conflict', issues: check.issues };
  }

  const nextEntries = candidateEntries(context.entries, parsed.data.sessionId, target);
  const structure = structureError(context.input, nextEntries);
  if (structure) return { ok: false, code: structure };

  // Only the moved entry is written; the candidate validation computed by
  // validateDrop above is reused for the response (no third full pass and
  // no reload of the whole editor state).
  const movedEntry = nextEntries.find((entry) => entry.sessionId === parsed.data.sessionId);
  if (!movedEntry) return { ok: false, code: 'invalidSession' };
  const existed = context.entries.some((entry) => entry.sessionId === parsed.data.sessionId);
  const persisted = await persistSingleEntry(
    gate.organizationId,
    parsed.data.scheduleId,
    movedEntry,
    existed,
  );
  if (!persisted.ok) return { ok: false, code: persisted.code };

  const validation = check.candidateValidation ?? baseValidation;
  revalidateEditor(parsed.data.locale ?? 'en', parsed.data.scheduleId);
  return {
    ok: true,
    entries: nextEntries,
    validation: summarizeValidation(validation),
    score: validation.score,
  };
}

export async function replaceEntriesAction(input: unknown): Promise<EditorMutationResult> {
  const parsed = replaceSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalidInput' };

  const gate = await requireEditor();
  if (!gate.ok) return { ok: false, code: gate.code };

  const context = await loadContext(gate.organizationId, parsed.data.scheduleId);
  if (!context) return { ok: false, code: 'notFound' };

  const structure = structureError(context.input, parsed.data.entries);
  if (structure) return { ok: false, code: structure };

  const persisted = await replaceEntries(parsed.data.scheduleId, parsed.data.entries);
  if (!persisted.ok) return { ok: false, code: persisted.code };

  const validation = validateSchedule(
    context.input,
    placementsFromEntries(parsed.data.entries),
  );
  revalidateEditor(parsed.data.locale ?? 'en', parsed.data.scheduleId);
  return {
    ok: true,
    entries: parsed.data.entries,
    validation: summarizeValidation(validation),
    score: validation.score,
  };
}

export async function toggleEntryLockAction(input: unknown): Promise<EditorMutationResult> {
  const parsed = lockSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalidInput' };

  const gate = await requireEditor();
  if (!gate.ok) return { ok: false, code: gate.code };

  const context = await loadContext(gate.organizationId, parsed.data.scheduleId);
  if (!context) return { ok: false, code: 'notFound' };

  if (!context.entries.some((entry) => entry.sessionId === parsed.data.sessionId)) {
    return { ok: false, code: 'notFound' };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from('schedule_entries')
    .update({ locked: parsed.data.locked })
    .eq('organization_id', gate.organizationId)
    .eq('schedule_id', parsed.data.scheduleId)
    .eq('session_id', parsed.data.sessionId);
  if (error) return { ok: false, code: mapDatabaseError(error.message, error.code) };

  const nextEntries = context.entries.map((entry) =>
    entry.sessionId === parsed.data.sessionId
      ? { ...entry, locked: parsed.data.locked }
      : entry,
  );
  const nextInput = applyEntryLocks(context.input, nextEntries);
  const validation = validateSchedule(nextInput, placementsFromEntries(nextEntries));
  revalidateEditor(parsed.data.locale ?? 'en', parsed.data.scheduleId);
  return {
    ok: true,
    entries: nextEntries,
    validation: summarizeValidation(validation),
    score: validation.score,
  };
}

export async function reoptimizeScheduleAction(input: unknown): Promise<ReoptimizeResult> {
  const parsed = z
    .object({ scheduleId: scheduleIdSchema, locale: z.string().optional() })
    .safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalidInput' };

  const gate = await requireEditor();
  if (!gate.ok) return { ok: false, code: gate.code };

  const context = await loadContext(gate.organizationId, parsed.data.scheduleId);
  if (!context) return { ok: false, code: 'notFound' };

  const lockedIds = new Set(
    context.entries.filter((entry) => entry.locked).map((entry) => entry.sessionId),
  );
  const changedSessionIds = context.input.sessions
    .filter((session) => !lockedIds.has(session.id))
    .map((session) => session.id);
  const previous = buildPreviousResult(context.input, context.entries, context.unscheduled);
  const result = resolveAffected(context.input, previous, changedSessionIds, {
    algorithm: 'auto',
    seed: previous.stats.seed,
  });

  const lockedBySession = new Map(
    context.entries.map((entry) => [entry.sessionId, entry.locked]),
  );
  const nextEntries: ScheduleEditorEntry[] = result.placements.map((placement) => ({
    sessionId: placement.sessionId,
    day: placement.slot.day,
    period: placement.slot.period,
    roomId: placement.roomId,
    locked: lockedBySession.get(placement.sessionId) ?? false,
  }));

  const persisted = await replaceEntries(parsed.data.scheduleId, nextEntries);
  if (!persisted.ok) return { ok: false, code: persisted.code };

  const supabase = await createClient();
  const finishedAt = new Date();
  const startedAt = new Date(finishedAt.getTime() - Math.max(0, result.stats.runtimeMs));
  const { error: runError } = await supabase.from('scheduler_runs').insert({
    organization_id: gate.organizationId,
    schedule_id: parsed.data.scheduleId,
    algorithm: result.stats.requestedAlgorithm,
    seed: Math.trunc(result.seed),
    status: 'completed',
    stats: runStatsFromResult(toPersistableResult(result)) as unknown as Json,
    score: result.score,
    started_at: startedAt.toISOString(),
    finished_at: finishedAt.toISOString(),
    created_by: gate.userId,
  });
  if (runError) {
    return { ok: false, code: mapDatabaseError(runError.message, runError.code) };
  }

  const validation = validateSchedule(context.input, placementsFromEntries(nextEntries));
  revalidateEditor(parsed.data.locale ?? 'en', parsed.data.scheduleId);
  return {
    ok: true,
    entries: nextEntries,
    validation: summarizeValidation(validation),
    score: result.score,
    scheduled: result.placements.length,
    unscheduled: result.unscheduled.length,
  };
}

export async function createScheduleVersionAction(input: unknown): Promise<VersionActionResult> {
  const parsed = z
    .object({
      scheduleId: scheduleIdSchema,
      locale: z.string().optional(),
      name: z.string().trim().min(1, 'required').max(160, 'tooLong').optional(),
    })
    .safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalidInput' };

  const gate = await requireEditor();
  if (!gate.ok) return { ok: false, code: gate.code };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_schedule_version', {
    p_schedule_id: parsed.data.scheduleId,
    p_name: parsed.data.name ?? null,
  });
  if (error || !data) return { ok: false, code: mapDatabaseError(error?.message, error?.code) };

  revalidateEditor(parsed.data.locale ?? 'en', parsed.data.scheduleId);
  revalidateEditor(parsed.data.locale ?? 'en', data);
  return { ok: true, scheduleId: data };
}

export async function publishScheduleAction(input: unknown): Promise<PublishResult> {
  const parsed = z
    .object({
      scheduleId: scheduleIdSchema,
      locale: z.string().optional(),
      publish: z.boolean(),
    })
    .safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalidInput' };

  const gate = await requireEditor();
  if (!gate.ok) return { ok: false, code: gate.code };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('publish_schedule', {
    p_schedule_id: parsed.data.scheduleId,
    p_publish: parsed.data.publish,
  });
  if (error) return { ok: false, code: mapDatabaseError(error.message, error.code) };

  revalidateEditor(parsed.data.locale ?? 'en', parsed.data.scheduleId);
  return { ok: true, shareToken: data ?? null, published: parsed.data.publish };
}
