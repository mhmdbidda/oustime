import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  entryRowsFromResult,
  runStatsFromResult,
  type PersistableGenerationResult,
} from '@/lib/generation/mapper';
import type { Database, Json } from '@/types/database';

type DbClient = SupabaseClient<Database>;

export type PersistGenerationResult =
  | { status: 'ok'; scheduleId: string; runId: string; version: number }
  | { status: 'error'; code: string };

const ENTRY_CHUNK = 500;

/**
 * Persist a generation result atomically from the caller's point of view:
 * insert the schedule, chunk-insert its entries, then record the
 * scheduler run. On any failure the schedule row is deleted (entries and
 * runs cascade) so no half-written schedule remains.
 */
export async function persistGenerationResult(
  supabase: DbClient,
  organizationId: string,
  userId: string,
  name: string,
  result: PersistableGenerationResult,
): Promise<PersistGenerationResult> {
  const { data: latest, error: latestError } = await supabase
    .from('schedules')
    .select('id, version')
    .eq('organization_id', organizationId)
    .eq('name', name)
    .eq('mode', result.mode)
    .order('version', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (latestError) return { status: 'error', code: 'generic' };

  const version = latest ? latest.version + 1 : 1;
  const parentId = latest?.id ?? null;

  const { data: schedule, error: scheduleError } = await supabase
    .from('schedules')
    .insert({
      organization_id: organizationId,
      name,
      mode: result.mode,
      status: 'draft',
      version,
      parent_id: parentId,
      created_by: userId,
    })
    .select('id')
    .maybeSingle();
  if (scheduleError || !schedule) return { status: 'error', code: 'generic' };
  const scheduleId = schedule.id;

  const rollback = async (): Promise<void> => {
    await supabase
      .from('schedules')
      .delete()
      .eq('id', scheduleId)
      .eq('organization_id', organizationId);
  };

  const entryRows = entryRowsFromResult(result, organizationId, scheduleId);
  for (let index = 0; index < entryRows.length; index += ENTRY_CHUNK) {
    const chunk = entryRows.slice(index, index + ENTRY_CHUNK);
    const { error } = await supabase.from('schedule_entries').insert(chunk);
    if (error) {
      await rollback();
      return { status: 'error', code: 'generic' };
    }
  }

  const finishedAt = new Date();
  const startedAt = new Date(finishedAt.getTime() - Math.max(0, result.stats.runtimeMs));
  const { data: run, error: runError } = await supabase
    .from('scheduler_runs')
    .insert({
      organization_id: organizationId,
      schedule_id: scheduleId,
      algorithm: result.stats.requestedAlgorithm,
      seed: Math.trunc(result.seed),
      status: 'completed',
      stats: runStatsFromResult(result) as unknown as Json,
      score: result.score,
      started_at: startedAt.toISOString(),
      finished_at: finishedAt.toISOString(),
      created_by: userId,
    })
    .select('id')
    .maybeSingle();
  if (runError || !run) {
    await rollback();
    return { status: 'error', code: 'generic' };
  }

  return { status: 'ok', scheduleId, runId: run.id, version };
}
