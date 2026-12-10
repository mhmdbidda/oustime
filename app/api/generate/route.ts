import { NextResponse } from 'next/server';
import { getTranslations } from 'next-intl/server';
import { solveSchedule } from '@/lib/scheduler';
import { getSessionContext } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { canEditData } from '@/lib/permissions';
import { createClient } from '@/lib/supabase/server';
import { mapSourceToSchedulerInput, toPersistableResult } from '@/lib/generation/mapper';
import { persistGenerationResult } from '@/lib/generation/persist';
import { generationRunOptionsSchema } from '@/lib/generation/schemas';
import { getGenerationSource } from '@/lib/supabase/queries/generation';
import { revalidateGeneration } from '@/lib/generation/revalidate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Server-side generation for very large inputs (the client routes here
 * above `SERVER_SOLVE_SESSION_THRESHOLD` sessions, or when Web Workers
 * are unavailable). The engine runs on the server, results are persisted
 * to schedules/schedule_entries/scheduler_runs, and a lean summary is
 * returned — placements are read back from the saved schedule.
 */
export async function POST(request: Request): Promise<NextResponse> {
  if (!env.isSupabaseConfigured) {
    return NextResponse.json({ ok: false, code: 'notConfigured' }, { status: 503 });
  }

  const raw = await request.text().catch(() => '');
  if (new TextEncoder().encode(raw).byteLength > 64 * 1024) {
    return NextResponse.json({ ok: false, code: 'invalidInput' }, { status: 413 });
  }
  let body: unknown = null;
  try {
    body = JSON.parse(raw) as unknown;
  } catch {
    body = null;
  }
  const parsed = generationRunOptionsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, code: 'invalidInput' }, { status: 400 });
  }
  const options = parsed.data;

  const context = await getSessionContext();
  if (!context?.active) {
    return NextResponse.json({ ok: false, code: 'notAuthenticated' }, { status: 401 });
  }
  if (!canEditData(context.role)) {
    return NextResponse.json({ ok: false, code: 'unauthorized' }, { status: 403 });
  }

  const source = await getGenerationSource(context.active.organization.id);
  if (source.status === 'error') {
    return NextResponse.json({ ok: false, code: 'generic' }, { status: 500 });
  }

  const mapped = mapSourceToSchedulerInput(source.source, { mode: options.mode });
  if (mapped.input.sessions.length === 0) {
    return NextResponse.json({ ok: false, code: 'noSessions' }, { status: 422 });
  }

  const result = solveSchedule(mapped.input, {
    algorithm: options.algorithm,
    seed: options.seed,
    timeoutMs: options.timeoutMs,
    optimize: options.optimize,
    signal: request.signal,
  });
  if (request.signal.aborted) {
    return NextResponse.json({ ok: false, code: 'cancelled' }, { status: 409 });
  }
  const persistable = toPersistableResult(result);

  const locale = options.locale ?? 'en';
  let name = options.name;
  if (!name) {
    const t = await getTranslations({ locale, namespace: 'Generate' });
    name = options.mode === 'exam' ? t('defaultExamName') : t('defaultTimetableName');
  }

  const supabase = await createClient();
  const persisted = await persistGenerationResult(
    supabase,
    context.active.organization.id,
    context.user.id,
    name,
    persistable,
  );
  if (persisted.status === 'error') {
    return NextResponse.json({ ok: false, code: 'generic' }, { status: 500 });
  }

  revalidateGeneration(locale, persisted.scheduleId);

  return NextResponse.json({
    ok: true,
    scheduleId: persisted.scheduleId,
    runId: persisted.runId,
    version: persisted.version,
    mode: persistable.mode,
    score: persistable.score,
    stats: persistable.stats,
    scheduledCount: persistable.placements.length,
    unscheduled: persistable.unscheduled,
    warnings: mapped.warnings,
    sessionLabels: mapped.sessionLabels,
    sessionCount: mapped.input.sessions.length,
  });
}
