'use server';

import { revalidatePath } from 'next/cache';
import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { getSessionContext } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { canEditData, type Role } from '@/lib/permissions';
import { mapDatabaseError } from '@/lib/actions/shared';
import {
  advisorRateLimiter,
  applyRateLimiter,
  retryAfterSeconds as rateLimitRetryAfterSeconds,
} from '@/lib/security/rate-limit';
import { resolveLocale } from '@/lib/locale';
import { buildChatToolData, type ChatToolLabels } from '@/lib/ai/chat-tools';
import {
  applyPlacementChanges,
  generateAdvisorCandidates,
  type AdvisorCandidate,
  type AdvisorPlacementChange,
} from '@/lib/ai/advisor';
import { buildCompactExplanation, type ResolvedConstraintPreview } from '@/lib/ai/parsers';
import { sanitizeImportRowsForAi } from '@/lib/ai/privacy';
import {
  cleanupImportData,
  explainWithAi,
  parseNaturalLanguageConstraint,
  rankAdvisorCandidates,
  runAssistant,
  type AdvisorAiStatus,
} from '@/lib/ai/services';
import type { ExplainNarrative, ImportCleanupSuggestion } from '@/lib/ai/schemas';
import { buildMappedRows } from '@/lib/data/import-normalize';
import { importDefinitions } from '@/lib/data/import-fields';
import {
  IMPORT_ROW_LIMIT,
  isDataEntity,
  type DataEntity,
  type ImportSourceRow,
} from '@/lib/data/types';
import { buildExplainPanelData, slotLabelFrom } from '@/lib/schedule/explain';
import {
  summarizeValidation,
  type EditorValidationSummary,
  type ScheduleEditorEntry,
} from '@/lib/schedule/editor';
import { getAiTargetCatalog } from '@/lib/supabase/queries/ai';
import {
  getScheduleExplainContext,
  type ScheduleExplainContext,
} from '@/lib/supabase/queries/explain';
import { getScheduleEntries } from '@/lib/supabase/queries/schedule-editor';
import type { Json } from '@/types/database';
import type { Locale } from '@/i18n/routing';

const localeSchema = z.enum(['en', 'ar']).optional();

interface AiActionFailure {
  ok: false;
  code: string;
  retryAfterSeconds?: number;
  issues?: Array<{ code: string; sessionIds: string[] }>;
}

function fail(
  code: string,
  extra: { retryAfterSeconds?: number; issues?: AiActionFailure['issues'] } = {},
): AiActionFailure {
  return { ok: false, code, ...extra };
}

interface MemberGate {
  ok: true;
  organizationId: string;
  userId: string;
  role: Role;
}

async function requireMember(): Promise<MemberGate | { ok: false; code: string }> {
  if (!env.isSupabaseConfigured) return { ok: false, code: 'notConfigured' };
  const context = await getSessionContext();
  if (!context?.active || !context.role) return { ok: false, code: 'notAuthenticated' };
  return {
    ok: true,
    organizationId: context.active.organization.id,
    userId: context.user.id,
    role: context.role,
  };
}

async function requireEditor(): Promise<MemberGate | { ok: false; code: string }> {
  const gate = await requireMember();
  if (!gate.ok) return gate;
  if (!canEditData(gate.role)) return { ok: false, code: 'unauthorized' };
  return gate;
}

async function loadScheduleContext(
  organizationId: string,
  scheduleId: string,
  locale: Locale,
): Promise<{ context: ScheduleExplainContext; entries: ScheduleEditorEntry[] } | null> {
  const tSchedules = await getTranslations({ locale, namespace: 'Schedules' });
  const tDays = await getTranslations({ locale, namespace: 'Days' });
  const weekdayKeys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
  const result = await getScheduleExplainContext(organizationId, scheduleId, locale, {
    weekdayName: (day) => tDays(weekdayKeys[day] ?? 'sun'),
    periodLabel: (period) => tSchedules('periodLabel', { period: period + 1 }),
  });
  if (result.status !== 'ok') return null;
  const entryResult = await getScheduleEntries(organizationId, scheduleId);
  if (entryResult.status === 'error') return null;
  return { context: result.context, entries: entryResult.entries };
}

function slotText(
  context: ScheduleExplainContext,
  change: { day: number; period: number },
): string {
  return slotLabelFrom(context.dayLabels, context.periodLabels, {
    slotIndex: 0,
    day: change.day,
    period: change.period,
  });
}

function revalidateSchedule(locale: string, scheduleId: string): void {
  for (const current of new Set([locale, 'en', 'ar'])) {
    revalidatePath(`/${current}/schedules`);
    revalidatePath(`/${current}/schedules/${scheduleId}`);
    revalidatePath(`/${current}/schedules/${scheduleId}/edit`);
    revalidatePath(`/${current}/schedules/${scheduleId}/graph`);
  }
}

// ---------------------------------------------------------------------------
// Natural-language constraints (preview only; saving uses the existing
// constraints editor action after the user confirms)
// ---------------------------------------------------------------------------

export type ParseConstraintResult =
  | { ok: true; summary: string; proposals: ResolvedConstraintPreview[] }
  | { ok: false; code: string; retryAfterSeconds?: number };

const parseConstraintInputSchema = z.object({
  text: z.string().trim().min(3, 'generic').max(2000, 'generic'),
  locale: localeSchema,
});

export async function parseConstraintTextAction(input: unknown): Promise<ParseConstraintResult> {
  const parsed = parseConstraintInputSchema.safeParse(input);
  if (!parsed.success) return fail('invalidInput');
  const gate = await requireMember();
  if (!gate.ok) return fail(gate.code);

  const locale = resolveLocale(parsed.data.locale ?? null);
  const catalog = await getAiTargetCatalog(gate.organizationId, locale);
  const result = await parseNaturalLanguageConstraint({
    organizationId: gate.organizationId,
    userId: gate.userId,
    locale,
    text: parsed.data.text,
    catalog,
  });
  if (!result.ok) {
    return fail(
      result.code,
      result.retryAfterSeconds !== undefined ? { retryAfterSeconds: result.retryAfterSeconds } : {},
    );
  }
  return { ok: true, summary: result.data.summary, proposals: result.data.proposals };
}

// ---------------------------------------------------------------------------
// Explain Why narrative
// ---------------------------------------------------------------------------

export type ExplainNarrativeResult =
  { ok: true; data: ExplainNarrative } | { ok: false; code: string; retryAfterSeconds?: number };

const explainNarrativeInputSchema = z.object({
  scheduleId: z.string().uuid('generic'),
  sessionId: z.string().uuid('generic'),
  locale: localeSchema,
});

export async function explainNarrativeAction(input: unknown): Promise<ExplainNarrativeResult> {
  const parsed = explainNarrativeInputSchema.safeParse(input);
  if (!parsed.success) return fail('invalidInput');
  const gate = await requireMember();
  if (!gate.ok) return fail(gate.code);

  const locale = resolveLocale(parsed.data.locale ?? null);
  const loaded = await loadScheduleContext(gate.organizationId, parsed.data.scheduleId, locale);
  if (!loaded) return fail('notFound');
  const { context } = loaded;

  const panel = buildExplainPanelData(context.input, context.placements, parsed.data.sessionId, {
    sessionLabel: context.sessionLabels[parsed.data.sessionId] ?? parsed.data.sessionId,
    dayLabels: context.dayLabels,
    periodLabels: context.periodLabels,
    labels: {
      sessions: context.sessionLabels,
      rooms: context.roomLabels,
      doctors: context.doctorLabels,
      groups: context.groupLabels,
    },
    unscheduledReasons: context.unscheduledReasonsBySession[parsed.data.sessionId] ?? [],
  });
  if (!panel) return fail('notFound');

  const result = await explainWithAi({
    organizationId: gate.organizationId,
    userId: gate.userId,
    locale,
    compact: buildCompactExplanation(panel),
  });
  if (!result.ok) {
    return fail(
      result.code,
      result.retryAfterSeconds !== undefined ? { retryAfterSeconds: result.retryAfterSeconds } : {},
    );
  }
  return { ok: true, data: result.data };
}

// ---------------------------------------------------------------------------
// Conflict-resolution advisor
// ---------------------------------------------------------------------------

export interface AdvisorSuggestionView {
  id: string;
  kind: AdvisorCandidate['kind'];
  reason: string | null;
  impact: 'high' | 'medium' | 'low' | null;
  scoreDelta: number;
  hardDelta: number;
  sessionLabel: string;
  otherSessionLabel: string | null;
  slotLabel: string;
  roomLabel: string | null;
  changes: AdvisorPlacementChange[];
}

export type AdvisorSuggestionsResult =
  | { ok: true; aiStatus: AdvisorAiStatus; suggestions: AdvisorSuggestionView[] }
  | { ok: false; code: string; retryAfterSeconds?: number };

const advisorInputSchema = z.object({
  scheduleId: z.string().uuid('generic'),
  sessionId: z.string().uuid('generic'),
  locale: localeSchema,
});

export async function advisorSuggestionsAction(input: unknown): Promise<AdvisorSuggestionsResult> {
  const parsed = advisorInputSchema.safeParse(input);
  if (!parsed.success) return fail('invalidInput');
  const gate = await requireMember();
  if (!gate.ok) return fail(gate.code);

  const rateLimit = advisorRateLimiter.consume(gate.userId, 'advisor');
  if (!rateLimit.allowed) {
    return fail('aiRateLimited', { retryAfterSeconds: rateLimitRetryAfterSeconds(rateLimit) });
  }

  const locale = resolveLocale(parsed.data.locale ?? null);
  const loaded = await loadScheduleContext(gate.organizationId, parsed.data.scheduleId, locale);
  if (!loaded) return fail('notFound');
  const { context, entries } = loaded;

  const sessionLabel = context.sessionLabels[parsed.data.sessionId] ?? parsed.data.sessionId;
  const candidates = generateAdvisorCandidates(context.input, entries, parsed.data.sessionId);

  const ranked = await rankAdvisorCandidates({
    organizationId: gate.organizationId,
    userId: gate.userId,
    locale,
    sessionLabel,
    candidates: candidates.map((candidate) => ({
      id: candidate.id,
      kind: candidate.kind,
      description: `${candidate.kind} at ${slotText(context, candidate)}${candidate.roomId ? ` in ${context.roomLabels[candidate.roomId] ?? candidate.roomId}` : ''}${candidate.otherSessionId ? ` (swap with ${context.sessionLabels[candidate.otherSessionId] ?? candidate.otherSessionId})` : ''}`,
      scoreDelta: candidate.scoreDelta,
      hardDelta: candidate.hardDelta,
    })),
  });
  if (!ranked.ok) return fail(ranked.code);
  const candidateById = new Map(candidates.map((candidate) => [candidate.id, candidate]));

  const suggestions: AdvisorSuggestionView[] = ranked.data.ranked.flatMap((entry) => {
    const candidate = candidateById.get(entry.candidateId);
    if (!candidate) return [];
    return [
      {
        id: candidate.id,
        kind: candidate.kind,
        reason: entry.reason,
        impact: entry.impact,
        scoreDelta: candidate.scoreDelta,
        hardDelta: candidate.hardDelta,
        sessionLabel,
        otherSessionLabel: candidate.otherSessionId
          ? (context.sessionLabels[candidate.otherSessionId] ?? candidate.otherSessionId)
          : null,
        slotLabel: slotText(context, candidate),
        roomLabel: candidate.roomId ? (context.roomLabels[candidate.roomId] ?? null) : null,
        changes: candidate.changes,
      },
    ];
  });

  return { ok: true, aiStatus: ranked.data.aiStatus, suggestions };
}

// ---------------------------------------------------------------------------
// Apply an AI suggestion (advisor or chat proposal) through the validator
// ---------------------------------------------------------------------------

export type ApplySuggestionResult =
  | {
      ok: true;
      entries: ScheduleEditorEntry[];
      validation: EditorValidationSummary;
      score: number;
    }
  | {
      ok: false;
      code: string;
      retryAfterSeconds?: number;
      issues?: Array<{ code: string; sessionIds: string[] }>;
    };

const changeSchema = z.object({
  sessionId: z.string().uuid('generic'),
  day: z.number().int('integer').min(0, 'numberRange').max(366, 'numberRange'),
  period: z.number().int('integer').min(0, 'numberRange').max(50, 'numberRange'),
  roomId: z.string().uuid('generic').nullable(),
});

const applySuggestionInputSchema = z.object({
  scheduleId: z.string().uuid('generic'),
  locale: localeSchema,
  changes: z.array(changeSchema).min(1, 'generic').max(4, 'generic'),
});

export async function applyAiSuggestionAction(input: unknown): Promise<ApplySuggestionResult> {
  const parsed = applySuggestionInputSchema.safeParse(input);
  if (!parsed.success) return fail('invalidInput');
  const gate = await requireEditor();
  if (!gate.ok) return fail(gate.code);

  const rateLimit = applyRateLimiter.consume(gate.userId, 'apply');
  if (!rateLimit.allowed) {
    return fail('aiRateLimited', { retryAfterSeconds: rateLimitRetryAfterSeconds(rateLimit) });
  }

  const locale = resolveLocale(parsed.data.locale ?? null);
  const loaded = await loadScheduleContext(gate.organizationId, parsed.data.scheduleId, locale);
  if (!loaded) return fail('notFound');
  const { context, entries } = loaded;

  const checked = applyPlacementChanges(context.input, entries, parsed.data.changes);
  if (!checked.valid) {
    return { ok: false, code: 'conflict', issues: checked.issues };
  }

  const supabase = await createClient();
  const payload = checked.nextEntries.map((entry) => ({
    sessionId: entry.sessionId,
    day: entry.day,
    period: entry.period,
    roomId: entry.roomId,
    locked: entry.locked,
  }));
  const { error } = await supabase.rpc('replace_schedule_entries', {
    p_schedule_id: parsed.data.scheduleId,
    p_entries: payload as unknown as Json,
  });
  if (error) return fail(mapDatabaseError(error.message, error.code));

  revalidateSchedule(locale, parsed.data.scheduleId);
  const validation = summarizeValidation(checked.validation);
  return { ok: true, entries: checked.nextEntries, validation, score: validation.score };
}

// ---------------------------------------------------------------------------
// Scheduling assistant chat (read-only tools; proposals need approval)
// ---------------------------------------------------------------------------

export interface ChatProposalView {
  sessionId: string;
  sessionLabel: string;
  day: number;
  period: number;
  roomId: string | null;
  roomLabel: string | null;
  slotLabel: string;
  reason: string;
  valid: boolean;
  issues: string[];
}

export type ChatActionResult =
  | { ok: true; message: string; proposals: ChatProposalView[]; toolCallsUsed: string[] }
  | { ok: false; code: string; retryAfterSeconds?: number };

const chatInputSchema = z.object({
  scheduleId: z.string().uuid('generic'),
  locale: localeSchema,
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().trim().min(1, 'generic').max(4000, 'generic'),
      }),
    )
    .min(1, 'generic')
    .max(20, 'generic')
    .refine(
      (messages) =>
        messages.reduce((total, message) => total + message.content.length, 0) <= 80_000,
      { message: 'generic' },
    ),
});

export async function chatAction(input: unknown): Promise<ChatActionResult> {
  const parsed = chatInputSchema.safeParse(input);
  if (!parsed.success) return fail('invalidInput');
  const gate = await requireMember();
  if (!gate.ok) return fail(gate.code);

  const locale = resolveLocale(parsed.data.locale ?? null);
  const loaded = await loadScheduleContext(gate.organizationId, parsed.data.scheduleId, locale);
  if (!loaded) return fail('notFound');
  const { context, entries } = loaded;

  const labels: ChatToolLabels = {
    sessions: context.sessionLabels,
    doctors: context.doctorLabels,
    rooms: context.roomLabels,
  };
  const toolData = buildChatToolData({
    input: context.input,
    entries,
    labels,
    unscheduledReasons: context.unscheduledReasonsBySession,
  });

  const result = await runAssistant({
    organizationId: gate.organizationId,
    userId: gate.userId,
    locale,
    messages: parsed.data.messages,
    toolData,
  });
  if (!result.ok) {
    return fail(
      result.code,
      result.retryAfterSeconds !== undefined ? { retryAfterSeconds: result.retryAfterSeconds } : {},
    );
  }

  const proposals: ChatProposalView[] = result.data.proposals.map((proposal) => {
    const checked = applyPlacementChanges(context.input, entries, [
      {
        sessionId: proposal.sessionId,
        day: proposal.day,
        period: proposal.period,
        roomId: proposal.roomId,
      },
    ]);
    return {
      sessionId: proposal.sessionId,
      sessionLabel: context.sessionLabels[proposal.sessionId] ?? proposal.sessionId,
      day: proposal.day,
      period: proposal.period,
      roomId: proposal.roomId,
      roomLabel: proposal.roomId ? (context.roomLabels[proposal.roomId] ?? null) : null,
      slotLabel: slotText(context, proposal),
      reason: proposal.reason,
      valid: checked.valid,
      issues: [...new Set(checked.issues.map((issue) => issue.code))],
    };
  });

  return {
    ok: true,
    message: result.data.message,
    proposals,
    toolCallsUsed: result.data.toolCallsUsed,
  };
}

// ---------------------------------------------------------------------------
// Import cleanup suggestions (never auto-applied)
// ---------------------------------------------------------------------------

export type ImportCleanupActionResult =
  | {
      ok: true;
      suggestions: ImportCleanupSuggestion[];
      sampledRowCount: number;
      totalRows: number;
    }
  | { ok: false; code: string; retryAfterSeconds?: number };

const IMPORT_CLEANUP_SAMPLE_LIMIT = 200;

const importCleanupInputSchema = z.object({
  entity: z.string().max(64),
  mapping: z
    .record(z.string().min(1).max(200), z.string().max(200))
    .refine((mapping) => Object.keys(mapping).length <= 256, { message: 'maxItems' }),
  rows: z
    .array(
      z
        .record(z.string().min(1).max(200), z.string().max(5000))
        .refine((row) => Object.keys(row).length <= 256, { message: 'maxItems' }),
    )
    .max(IMPORT_ROW_LIMIT),
  locale: localeSchema,
});

export async function importCleanupAction(input: unknown): Promise<ImportCleanupActionResult> {
  const parsed = importCleanupInputSchema.safeParse(input);
  if (!parsed.success || !isDataEntity(parsed.data.entity)) return fail('invalidInput');
  const gate = await requireEditor();
  if (!gate.ok) return fail(gate.code);

  const locale = resolveLocale(parsed.data.locale ?? null);
  const entity = parsed.data.entity as DataEntity;
  const mapped = buildMappedRows(
    parsed.data.rows as ImportSourceRow[],
    parsed.data.mapping,
    entity,
  );
  const sampled = mapped.slice(0, IMPORT_CLEANUP_SAMPLE_LIMIT);
  const fields = importDefinitions[entity].map((field) => field.key);

  const result = await cleanupImportData({
    organizationId: gate.organizationId,
    userId: gate.userId,
    locale,
    entity,
    fields,
    rows: sanitizeImportRowsForAi(entity, sampled),
  });
  if (!result.ok) {
    return fail(
      result.code,
      result.retryAfterSeconds !== undefined ? { retryAfterSeconds: result.retryAfterSeconds } : {},
    );
  }
  return {
    ok: true,
    suggestions: result.data.suggestions,
    sampledRowCount: sampled.length,
    totalRows: mapped.length,
  };
}
