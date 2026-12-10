/**
 * Shared AI-layer contracts (pure: no server-only or SDK imports, so unit
 * tests can mock the AI client at this interface).
 *
 * The deterministic scheduling engine is always the source of truth.
 * AI only parses language, narrates engine output, ranks engine-
 * validated fixes, answers questions over read-only tools, and suggests
 * import cleanups. Nothing the AI returns is persisted or applied
 * without zod validation (and, for placements, `validateSchedule`).
 */

export type AiFeature =
  'nl_constraint' | 'explain_narrative' | 'conflict_advisor' | 'chat' | 'import_cleanup';

/** Stable error codes returned by AI actions; the UI translates them. */
export type AiErrorCode =
  'aiNotConfigured' | 'aiRateLimited' | 'aiUnavailable' | 'aiInvalidResponse' | 'aiTimeout';

export class AiError extends Error {
  readonly code: AiErrorCode;
  readonly retryable: boolean;
  /** HTTP-ish status from the provider, when known (used for retry decisions). */
  readonly status?: number;

  constructor(
    code: AiErrorCode,
    options: { retryable?: boolean; status?: number; message?: string } = {},
  ) {
    super(options.message ?? code);
    this.name = 'AiError';
    this.code = code;
    this.retryable = options.retryable ?? false;
    if (options.status !== undefined) this.status = options.status;
  }
}

export interface AiGenerateRequest {
  model: string;
  prompt: string;
  systemInstruction?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface AiGenerateResult {
  text: string;
}

export interface AiToolDeclaration {
  name: string;
  description: string;
  /** JSON Schema for the tool arguments. */
  parameters: Record<string, unknown>;
}

export interface AiToolCall {
  id?: string;
  name: string;
  args: Record<string, unknown>;
}

export interface AiToolResultEntry {
  id?: string;
  name: string;
  result: Record<string, unknown>;
}

/** One conversation turn fed back to the model (text, tool calls, or tool results). */
export interface AiChatTurn {
  role: 'user' | 'model' | 'tool';
  text?: string;
  toolCalls?: AiToolCall[];
  toolResults?: AiToolResultEntry[];
  /**
   * Provider-owned model content returned with tool calls. Some models
   * require opaque provider-specific fields in this content to be
   * echoed back verbatim; other providers reconstruct from `toolCalls`.
   */
  rawContent?: unknown;
}

export interface AiChatRequest {
  model: string;
  systemInstruction: string;
  turns: AiChatTurn[];
  tools: AiToolDeclaration[];
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface AiChatResult {
  /** Null when the model asked for tool calls instead of answering. */
  text: string | null;
  toolCalls: AiToolCall[];
  /** Original provider model content; must be preserved for tool round trips. */
  rawContent?: unknown;
}

/**
 * The narrow AI surface the rest of `lib/ai` depends on. The real
 * adapter is `NvidiaNimClient` in `lib/ai/client-nvidia.ts`;
 * tests substitute a mock implementing this interface.
 */
export interface AiClient {
  generateText(request: AiGenerateRequest): Promise<AiGenerateResult>;
  generateChat(request: AiChatRequest): Promise<AiChatResult>;
}

export interface AiRateLimitDecision {
  allowed: boolean;
  /** Milliseconds until the caller may retry (0 when allowed). */
  retryAfterMs: number;
  remaining: number;
}

export type AiAuditStatus =
  'success' | 'error' | 'rate_limited' | 'invalid_response' | 'not_configured';

export interface AiAuditEntry {
  organizationId: string;
  userId: string;
  feature: AiFeature;
  status: AiAuditStatus;
  model: string | null;
  latencyMs: number;
  /** Counts/enum codes only — never prompt text, keys, or personal data. */
  metadata: Record<string, string | number | boolean | null>;
}

export type AiAuditFn = (entry: AiAuditEntry) => Promise<void> | void;
