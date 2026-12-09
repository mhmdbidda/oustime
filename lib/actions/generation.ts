'use server';

import { getTranslations } from 'next-intl/server';
import { validateSchedule } from '@/lib/scheduler';
import type { PlacementInput, SchedulerInput } from '@/lib/scheduler/types';
import { createClient } from '@/lib/supabase/server';
import { getSessionContext } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { canEditData } from '@/lib/permissions';
import { mapDatabaseError } from '@/lib/actions/shared';
import {
  mapSourceToSchedulerInput,
  type MapperWarning,
  type SessionLabel,
} from '@/lib/generation/mapper';
import { persistGenerationResult } from '@/lib/generation/persist';
import { revalidateGeneration } from '@/lib/generation/revalidate';
import {
  generationPreviewInputSchema,
  saveGenerationResultSchema,
  toPersistableFromValidated,
} from '@/lib/generation/schemas';
import { getGenerationSource } from '@/lib/supabase/queries/generation';
import type { SchedulerMode } from '@/lib/scheduler/types';

export type GenerationPreviewResult =
  | {
      ok: true;
      mode: SchedulerMode;
      sessionCount: number;
      warnings: MapperWarning[];
      sessionLabels: SessionLabel[];
      days: number[];
      periodsPerDay: number;
    }
  | { ok: false; code: string };

export type GenerationInputResult =
  | {
      ok: true;
      mode: SchedulerMode;
      input: SchedulerInput;
      warnings: MapperWarning[];
      sessionLabels: SessionLabel[];
      sessionCount: number;
    }
  | { ok: false; code: string };

export type SaveGenerationResult =
  | { ok: true; scheduleId: string; runId: string; version: number }
  | { ok: false; code: string };

async function requireEditor(): Promise<
  | { ok: true; organizationId: string; userId: string }
  | { ok: false; code: string }
> {
  if (!env.isSupabaseConfigured) return { ok: false, code: 'notConfigured' };
  const context = await getSessionContext();
  if (!context?.active) return { ok: false, code: 'notAuthenticated' };
  if (!canEditData(context.role)) return { ok: false, code: 'unauthorized' };
  return { ok: true, organizationId: context.active.organization.id, userId: context.user.id };
}

export async function previewGenerationAction(input: {
  mode: string;
}): Promise<GenerationPreviewResult> {
  const parsed = generationPreviewInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalidInput' };
  const gate = await requireEditor();
  if (!gate.ok) return { ok: false, code: gate.code };

  const source = await getGenerationSource(gate.organizationId);
  if (source.status === 'error') return { ok: false, code: 'generic' };
  const mapped = mapSourceToSchedulerInput(source.source, { mode: parsed.data.mode });
  return {
    ok: true,
    mode: parsed.data.mode,
    sessionCount: mapped.input.sessions.length,
    warnings: mapped.warnings,
    sessionLabels: mapped.sessionLabels,
    days: mapped.days,
    periodsPerDay: mapped.periodsPerDay,
  };
}

export async function loadGenerationInputAction(input: {
  mode: string;
}): Promise<GenerationInputResult> {
  const parsed = generationPreviewInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalidInput' };
  const gate = await requireEditor();
  if (!gate.ok) return { ok: false, code: gate.code };

  const source = await getGenerationSource(gate.organizationId);
  if (source.status === 'error') return { ok: false, code: 'generic' };
  const mapped = mapSourceToSchedulerInput(source.source, { mode: parsed.data.mode });
  if (mapped.input.sessions.length === 0) return { ok: false, code: 'noSessions' };
  return {
    ok: true,
    mode: parsed.data.mode,
    input: mapped.input,
    warnings: mapped.warnings,
    sessionLabels: mapped.sessionLabels,
    sessionCount: mapped.input.sessions.length,
  };
}

export async function saveGenerationResultAction(
  input: unknown,
): Promise<SaveGenerationResult> {
  const parsed = saveGenerationResultSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalidInput' };
  const gate = await requireEditor();
  if (!gate.ok) return { ok: false, code: gate.code };

  const data = parsed.data;
  const source = await getGenerationSource(gate.organizationId);
  if (source.status === 'error') return { ok: false, code: 'generic' };
  const mapped = mapSourceToSchedulerInput(source.source, { mode: data.mode });
  const inputSessions = new Set(mapped.input.sessions.map((session) => session.id));
  const inputRooms = new Set((mapped.input.rooms ?? []).map((room) => room.id));

  const placementsValid =
    data.placements.every(
      (placement) =>
        inputSessions.has(placement.sessionId) &&
        (placement.roomId === null || inputRooms.has(placement.roomId)),
    ) &&
    data.unscheduled.every((entry) => inputSessions.has(entry.sessionId));
  if (!placementsValid) return { ok: false, code: 'invalidResult' };

  const placementInputs: PlacementInput[] = data.placements.map((placement) => ({
    sessionId: placement.sessionId,
    day: placement.day,
    period: placement.period,
    roomId: placement.roomId,
  }));
  const validation = validateSchedule(mapped.input, placementInputs);
  if (validation.hardViolations.length > 0) return { ok: false, code: 'invalidResult' };

  const locale = data.locale ?? 'en';
  let name = data.name;
  if (!name) {
    const t = await getTranslations({ locale, namespace: 'Generate' });
    name = data.mode === 'exam' ? t('defaultExamName') : t('defaultTimetableName');
  }

  const supabase = await createClient();
  const persisted = await persistGenerationResult(
    supabase,
    gate.organizationId,
    gate.userId,
    name,
    toPersistableFromValidated(data),
  );
  if (persisted.status === 'error') {
    return { ok: false, code: mapDatabaseError(persisted.code, undefined) };
  }

  revalidateGeneration(locale, persisted.scheduleId);
  return { ok: true, scheduleId: persisted.scheduleId, runId: persisted.runId, version: persisted.version };
}
