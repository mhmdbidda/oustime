import 'server-only';
import { getAiClient } from './client-nvidia';
import { getAiConfig } from './config';
import { logAiCall } from './audit';
import { runAssistantChat, type AssistantChatMessage } from './chat';
import type { ChatToolData } from './chat-tools';
import { generateJsonWithRetry } from './generate-json';
import {
  buildAdvisorPrompt,
  buildExplainPrompt,
  buildImportCleanupPrompt,
  buildNlConstraintPrompt,
  resolveConstraintProposal,
  type AdvisorCandidateForAi,
  type AiTargetCatalog,
  type ResolvedConstraintPreview,
} from './parsers';
import { isSensitiveImportField, sanitizeForAi } from './privacy';
import { aiRateLimiter, type AiRateLimiter } from './rate-limit';
import {
  advisorRankingSchema,
  explainNarrativeSchema,
  importCleanupResponseSchema,
  nlConstraintResponseSchema,
  type AiLocale,
  type ExplainNarrative,
  type ImportCleanupSuggestion,
} from './schemas';
import {
  AiError,
  type AiAuditFn,
  type AiAuditStatus,
  type AiErrorCode,
  type AiFeature,
  type AiClient,
} from './types';

export interface AiServiceDeps {
  /** Explicit client (tests). When omitted, the real configured client is used. */
  client?: AiClient | null;
  rateLimiter?: AiRateLimiter;
  audit?: AiAuditFn;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  model?: string;
}

export interface AiServiceContext {
  organizationId: string;
  userId: string;
  locale: AiLocale;
}

export type AiServiceResult<T> =
  { ok: true; data: T } | { ok: false; code: AiErrorCode; retryAfterSeconds?: number };

interface GateOk {
  ok: true;
  client: AiClient;
  model: string;
}

type GateResult<T> = GateOk | Extract<AiServiceResult<T>, { ok: false }>;

function auditStatusFor(code: AiErrorCode): AiAuditStatus {
  switch (code) {
    case 'aiNotConfigured':
      return 'not_configured';
    case 'aiRateLimited':
      return 'rate_limited';
    case 'aiInvalidResponse':
      return 'invalid_response';
    default:
      return 'error';
  }
}

async function auditSafe(deps: AiServiceDeps, entry: Parameters<AiAuditFn>[0]): Promise<void> {
  try {
    await (deps.audit ?? logAiCall)(entry);
  } catch {
    // Auditing must never break the AI action.
  }
}

async function gate(
  deps: AiServiceDeps,
  ctx: AiServiceContext,
  feature: AiFeature,
  startedAt: number,
): Promise<GateResult<never>> {
  const rateLimiter = deps.rateLimiter ?? aiRateLimiter;
  const now = deps.now ?? (() => Date.now());
  const config = getAiConfig();
  const model = deps.model ?? config.model;

  let client: AiClient | null = deps.client ?? null;
  if (deps.client === undefined && config.isConfigured) {
    try {
      client = getAiClient();
    } catch {
      client = null;
    }
  }

  if (!client) {
    await auditSafe(deps, {
      organizationId: ctx.organizationId,
      userId: ctx.userId,
      feature,
      status: 'not_configured',
      model,
      latencyMs: Math.max(0, now() - startedAt),
      metadata: { locale: ctx.locale },
    });
    return { ok: false, code: 'aiNotConfigured' };
  }

  const decision = rateLimiter.consume(ctx.userId, feature);
  if (!decision.allowed) {
    await auditSafe(deps, {
      organizationId: ctx.organizationId,
      userId: ctx.userId,
      feature,
      status: 'rate_limited',
      model,
      latencyMs: Math.max(0, now() - startedAt),
      metadata: { locale: ctx.locale },
    });
    return {
      ok: false,
      code: 'aiRateLimited',
      retryAfterSeconds: Math.max(1, Math.ceil(decision.retryAfterMs / 1000)),
    };
  }

  return { ok: true, client, model };
}

function errorResult(error: unknown): { ok: false; code: AiErrorCode } {
  if (error instanceof AiError) return { ok: false, code: error.code };
  return { ok: false, code: 'aiUnavailable' };
}

export interface ParseConstraintData {
  summary: string;
  proposals: ResolvedConstraintPreview[];
}

export async function parseNaturalLanguageConstraint(
  ctx: AiServiceContext & { text: string; catalog: AiTargetCatalog },
  deps: AiServiceDeps = {},
): Promise<AiServiceResult<ParseConstraintData>> {
  const now = deps.now ?? (() => Date.now());
  const startedAt = now();
  const gateResult = await gate(deps, ctx, 'nl_constraint', startedAt);
  if (!gateResult.ok) return gateResult;

  try {
    const sanitizedCatalog = sanitizeForAi(ctx.catalog);
    const { systemInstruction, prompt } = buildNlConstraintPrompt({
      text: ctx.text,
      locale: ctx.locale,
      catalog: sanitizedCatalog,
    });
    const generated = await generateJsonWithRetry({
      client: gateResult.client,
      model: gateResult.model,
      prompt,
      systemInstruction,
      schema: nlConstraintResponseSchema,
      ...(deps.sleep ? { sleep: deps.sleep } : {}),
      now,
    });
    const proposals = generated.data.proposals.map((proposal) =>
      resolveConstraintProposal(proposal, sanitizedCatalog),
    );
    const resolvedCount = proposals.filter((proposal) => proposal.valid).length;
    await auditSafe(deps, {
      organizationId: ctx.organizationId,
      userId: ctx.userId,
      feature: 'nl_constraint',
      status: 'success',
      model: gateResult.model,
      latencyMs: Math.max(0, now() - startedAt),
      metadata: {
        locale: ctx.locale,
        proposalCount: proposals.length,
        resolvedCount,
        unresolvedCount: proposals.length - resolvedCount,
        attempts: generated.attempts,
      },
    });
    return {
      ok: true,
      data: { summary: generated.data.summary, proposals },
    };
  } catch (error) {
    const failure = errorResult(error);
    await auditSafe(deps, {
      organizationId: ctx.organizationId,
      userId: ctx.userId,
      feature: 'nl_constraint',
      status: auditStatusFor(failure.code),
      model: gateResult.model,
      latencyMs: Math.max(0, now() - startedAt),
      metadata: { locale: ctx.locale },
    });
    return failure;
  }
}

export async function explainWithAi(
  ctx: AiServiceContext & { compact: Record<string, unknown> },
  deps: AiServiceDeps = {},
): Promise<AiServiceResult<ExplainNarrative>> {
  const now = deps.now ?? (() => Date.now());
  const startedAt = now();
  const gateResult = await gate(deps, ctx, 'explain_narrative', startedAt);
  if (!gateResult.ok) return gateResult;

  try {
    const compact = sanitizeForAi(ctx.compact);
    const { systemInstruction, prompt } = buildExplainPrompt({
      compact,
      locale: ctx.locale,
    });
    const generated = await generateJsonWithRetry({
      client: gateResult.client,
      model: gateResult.model,
      prompt,
      systemInstruction,
      schema: explainNarrativeSchema,
      ...(deps.sleep ? { sleep: deps.sleep } : {}),
      now,
    });
    await auditSafe(deps, {
      organizationId: ctx.organizationId,
      userId: ctx.userId,
      feature: 'explain_narrative',
      status: 'success',
      model: gateResult.model,
      latencyMs: Math.max(0, now() - startedAt),
      metadata: { locale: ctx.locale, attempts: generated.attempts },
    });
    return { ok: true, data: generated.data };
  } catch (error) {
    const failure = errorResult(error);
    await auditSafe(deps, {
      organizationId: ctx.organizationId,
      userId: ctx.userId,
      feature: 'explain_narrative',
      status: auditStatusFor(failure.code),
      model: gateResult.model,
      latencyMs: Math.max(0, now() - startedAt),
      metadata: { locale: ctx.locale },
    });
    return failure;
  }
}

export type AdvisorAiStatus = 'ok' | 'notConfigured' | 'rateLimited' | 'failed';

export interface RankedAdvisorCandidate {
  candidateId: string;
  reason: string | null;
  impact: 'high' | 'medium' | 'low' | null;
}

export interface RankAdvisorData {
  aiStatus: AdvisorAiStatus;
  ranked: RankedAdvisorCandidate[];
}

/**
 * Rank engine-computed advisor candidates with AI. The deterministic
 * order is always the fallback: when AI is not configured, rate-limited,
 * or fails, candidates keep their engine ranking with no AI reasons.
 */
export async function rankAdvisorCandidates(
  ctx: AiServiceContext & { sessionLabel: string; candidates: AdvisorCandidateForAi[] },
  deps: AiServiceDeps = {},
): Promise<AiServiceResult<RankAdvisorData>> {
  const now = deps.now ?? (() => Date.now());
  const startedAt = now();
  const deterministic: RankedAdvisorCandidate[] = ctx.candidates.map((candidate) => ({
    candidateId: candidate.id,
    reason: null,
    impact: null,
  }));

  if (ctx.candidates.length === 0) {
    return { ok: true, data: { aiStatus: 'ok', ranked: [] } };
  }

  const gateResult = await gate(deps, ctx, 'conflict_advisor', startedAt);
  if (!gateResult.ok) {
    return {
      ok: true,
      data: {
        aiStatus: gateResult.code === 'aiRateLimited' ? 'rateLimited' : 'notConfigured',
        ranked: deterministic,
      },
    };
  }

  try {
    const { systemInstruction, prompt } = buildAdvisorPrompt({
      sessionLabel: ctx.sessionLabel,
      locale: ctx.locale,
      candidates: ctx.candidates,
    });
    const generated = await generateJsonWithRetry({
      client: gateResult.client,
      model: gateResult.model,
      prompt,
      systemInstruction,
      schema: advisorRankingSchema,
      ...(deps.sleep ? { sleep: deps.sleep } : {}),
      now,
    });
    const knownIds = new Set(ctx.candidates.map((candidate) => candidate.id));
    const seen = new Set<string>();
    const ranked: RankedAdvisorCandidate[] = [];
    for (const suggestion of generated.data.suggestions) {
      if (!knownIds.has(suggestion.candidateId) || seen.has(suggestion.candidateId)) continue;
      seen.add(suggestion.candidateId);
      ranked.push({
        candidateId: suggestion.candidateId,
        reason: suggestion.reason,
        impact: suggestion.impact,
      });
    }
    for (const candidate of ctx.candidates) {
      if (!seen.has(candidate.id)) {
        ranked.push({ candidateId: candidate.id, reason: null, impact: null });
      }
    }
    await auditSafe(deps, {
      organizationId: ctx.organizationId,
      userId: ctx.userId,
      feature: 'conflict_advisor',
      status: 'success',
      model: gateResult.model,
      latencyMs: Math.max(0, now() - startedAt),
      metadata: {
        locale: ctx.locale,
        candidateCount: ctx.candidates.length,
        suggestionCount: ranked.length,
        attempts: generated.attempts,
      },
    });
    return { ok: true, data: { aiStatus: 'ok', ranked } };
  } catch (error) {
    const failure = errorResult(error);
    await auditSafe(deps, {
      organizationId: ctx.organizationId,
      userId: ctx.userId,
      feature: 'conflict_advisor',
      status: auditStatusFor(failure.code),
      model: gateResult.model,
      latencyMs: Math.max(0, now() - startedAt),
      metadata: { locale: ctx.locale, candidateCount: ctx.candidates.length },
    });
    return { ok: true, data: { aiStatus: 'failed', ranked: deterministic } };
  }
}

export async function cleanupImportData(
  ctx: AiServiceContext & {
    entity: string;
    fields: string[];
    /** Already sanitized with `sanitizeImportRowsForAi`. */
    rows: Array<Record<string, string>>;
  },
  deps: AiServiceDeps = {},
): Promise<AiServiceResult<{ suggestions: ImportCleanupSuggestion[] }>> {
  const now = deps.now ?? (() => Date.now());
  const startedAt = now();
  const gateResult = await gate(deps, ctx, 'import_cleanup', startedAt);
  if (!gateResult.ok) return gateResult;

  try {
    const rows = sanitizeForAi(ctx.rows) as Array<Record<string, string>>;
    const { systemInstruction, prompt } = buildImportCleanupPrompt({
      entity: ctx.entity,
      fields: ctx.fields,
      rows,
      locale: ctx.locale,
    });
    const generated = await generateJsonWithRetry({
      client: gateResult.client,
      model: gateResult.model,
      prompt,
      systemInstruction,
      schema: importCleanupResponseSchema,
      ...(deps.sleep ? { sleep: deps.sleep } : {}),
      now,
    });
    const allowedFields = new Set(ctx.fields);
    const seen = new Set<string>();
    const suggestions: ImportCleanupSuggestion[] = [];
    for (const suggestion of generated.data.suggestions) {
      if (suggestion.rowIndex < 0 || suggestion.rowIndex >= rows.length) continue;
      if (!allowedFields.has(suggestion.field)) continue;
      if (isSensitiveImportField(suggestion.field)) continue;
      const current = rows[suggestion.rowIndex]?.[suggestion.field] ?? '';
      if (!suggestion.suggestedValue.trim() || suggestion.suggestedValue === current) continue;
      const key = `${suggestion.rowIndex}:${suggestion.field}`;
      if (seen.has(key)) continue;
      seen.add(key);
      suggestions.push(suggestion);
    }
    await auditSafe(deps, {
      organizationId: ctx.organizationId,
      userId: ctx.userId,
      feature: 'import_cleanup',
      status: 'success',
      model: gateResult.model,
      latencyMs: Math.max(0, now() - startedAt),
      metadata: {
        locale: ctx.locale,
        entity: ctx.entity,
        rowCount: rows.length,
        sampledRowCount: rows.length,
        suggestionCount: suggestions.length,
        attempts: generated.attempts,
      },
    });
    return { ok: true, data: { suggestions } };
  } catch (error) {
    const failure = errorResult(error);
    await auditSafe(deps, {
      organizationId: ctx.organizationId,
      userId: ctx.userId,
      feature: 'import_cleanup',
      status: auditStatusFor(failure.code),
      model: gateResult.model,
      latencyMs: Math.max(0, now() - startedAt),
      metadata: { locale: ctx.locale, entity: ctx.entity, rowCount: ctx.rows.length },
    });
    return failure;
  }
}

export interface AssistantData {
  message: string;
  proposals: Array<{
    sessionId: string;
    day: number;
    period: number;
    roomId: string | null;
    reason: string;
  }>;
  toolCallsUsed: string[];
}

export async function runAssistant(
  ctx: AiServiceContext & { messages: AssistantChatMessage[]; toolData: ChatToolData },
  deps: AiServiceDeps = {},
): Promise<AiServiceResult<AssistantData>> {
  const now = deps.now ?? (() => Date.now());
  const startedAt = now();
  const gateResult = await gate(deps, ctx, 'chat', startedAt);
  if (!gateResult.ok) return gateResult;

  try {
    const result = await runAssistantChat({
      client: gateResult.client,
      model: gateResult.model,
      locale: ctx.locale,
      messages: ctx.messages,
      toolData: sanitizeForAi(ctx.toolData),
      ...(deps.sleep ? { sleep: deps.sleep } : {}),
      now,
    });
    await auditSafe(deps, {
      organizationId: ctx.organizationId,
      userId: ctx.userId,
      feature: 'chat',
      status: 'success',
      model: gateResult.model,
      latencyMs: Math.max(0, now() - startedAt),
      metadata: {
        locale: ctx.locale,
        messageCount: ctx.messages.length,
        toolCallCount: result.toolCallsUsed.length,
        proposalCount: result.proposals.length,
      },
    });
    return {
      ok: true,
      data: {
        message: result.message,
        proposals: result.proposals,
        toolCallsUsed: result.toolCallsUsed,
      },
    };
  } catch (error) {
    const failure = errorResult(error);
    await auditSafe(deps, {
      organizationId: ctx.organizationId,
      userId: ctx.userId,
      feature: 'chat',
      status: auditStatusFor(failure.code),
      model: gateResult.model,
      latencyMs: Math.max(0, now() - startedAt),
      metadata: { locale: ctx.locale, messageCount: ctx.messages.length },
    });
    return failure;
  }
}
