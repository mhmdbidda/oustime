import 'server-only';
import { getNvidiaConfig } from './config';
import { AI_DEFAULT_TIMEOUT_MS } from './generate-json';
import {
  AiError,
  type AiChatTurn,
  type AiToolCall,
  type AiChatRequest,
  type AiChatResult,
  type AiClient,
  type AiGenerateRequest,
  type AiGenerateResult,
} from './types';

/**
 * NVIDIA NIM adapter (server-only).
 *
 * NVIDIA's hosted API is OpenAI-compatible at `/v1/chat/completions`;
 * `NVIDIA_API_KEY` authenticates NVIDIA. No OpenAI key/account is
 * involved. We use `fetch` to keep provider switching dependency-free.
 */

interface NvidiaToolCall {
  id?: string;
  type?: string;
  function?: {
    name?: string;
    arguments?: string | Record<string, unknown>;
  };
}

interface NvidiaMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: NvidiaToolCall[];
  tool_call_id?: string;
}

interface NvidiaChoice {
  message: NvidiaMessage;
  rawContent?: unknown;
}

interface NvidiaChatCompletionResponse {
  choices: NvidiaChoice[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function invalidResponse(message = 'nvidia_invalid_response'): AiError {
  return new AiError('aiInvalidResponse', { retryable: true, message });
}

function statusOf(error: unknown): number | undefined {
  if (isRecord(error) && typeof error['status'] === 'number') return error['status'];
  return undefined;
}

function toAiError(error: unknown): AiError {
  if (error instanceof AiError) return error;
  const status = statusOf(error);
  const name = error instanceof Error ? error.name : '';
  const messageText = error instanceof Error ? error.message : '';

  if (
    name === 'AbortError' ||
    name === 'TimeoutError' ||
    /timeout|timed out|abort/i.test(messageText)
  ) {
    return new AiError('aiTimeout', { retryable: true, status });
  }
  if (error instanceof SyntaxError || name === 'SyntaxError') {
    return invalidResponse();
  }
  if (status === 408) return new AiError('aiTimeout', { retryable: true, status });
  if (status === 429) return new AiError('aiRateLimited', { retryable: true, status });
  return new AiError('aiUnavailable', {
    retryable:
      status === undefined ||
      status === 429 ||
      status === 408 ||
      (status !== undefined && status >= 500),
    status,
  });
}

function withTimeout(
  timeoutMs: number | undefined,
  signal?: AbortSignal,
): { abortSignal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs ?? AI_DEFAULT_TIMEOUT_MS);
  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  return {
    abortSignal: controller.signal,
    cleanup: () => {
      clearTimeout(timeout);
      if (signal) signal.removeEventListener('abort', onExternalAbort);
    },
  };
}

function chatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, '');
  if (trimmed.endsWith('/v1')) return `${trimmed}/chat/completions`;
  if (trimmed.endsWith('/chat/completions')) return trimmed;
  return `${trimmed}/v1/chat/completions`;
}

function jsonObject(value: string | Record<string, unknown> | undefined): Record<string, unknown> {
  if (value === undefined) return {};
  if (isRecord(value)) return value;
  if (value.trim() === '') return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function generatedId(index: number): string {
  return `call_${index + 1}`;
}

function sharedToolCallToNvidia(call: AiToolCall, index: number): NvidiaToolCall {
  return {
    id: call.id ?? generatedId(index),
    type: 'function',
    function: {
      name: call.name,
      arguments: JSON.stringify(call.args),
    },
  };
}

function sharedTurnsToNvidia(turns: AiChatTurn[]): NvidiaMessage[] {
  const messages: NvidiaMessage[] = [];
  let generatedCallCount = 0;

  for (const turn of turns) {
    if (turn.role === 'model' && isRecord(turn.rawContent)) {
      messages.push(turn.rawContent as unknown as NvidiaMessage);
      continue;
    }
    if (turn.role === 'user') {
      messages.push({ role: 'user', content: turn.text ?? '' });
      continue;
    }
    if (turn.role === 'tool' && turn.toolResults) {
      for (const result of turn.toolResults) {
        messages.push({
          role: 'tool',
          tool_call_id: result.id ?? generatedId(generatedCallCount),
          content: JSON.stringify(result.result),
        });
        generatedCallCount += 1;
      }
      continue;
    }

    const toolCalls = (turn.toolCalls ?? []).map((call) => {
      const converted = sharedToolCallToNvidia(
        { ...call, id: call.id ?? generatedId(generatedCallCount) },
        generatedCallCount,
      );
      generatedCallCount += 1;
      return converted;
    });
    messages.push({
      role: 'assistant',
      content: turn.text ?? null,
      ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
    });
  }
  return messages;
}

function nvidiaToolCallsToShared(calls: NvidiaToolCall[]): AiToolCall[] {
  return calls.flatMap((call, index) => {
    const name = call.function?.name;
    if (!name) return [];
    const id = call.id ?? generatedId(index);
    return [
      {
        id,
        name,
        args: jsonObject(call.function?.arguments),
      },
    ];
  });
}

function readCompletion(payload: unknown): NvidiaChoice {
  if (!isRecord(payload) || !Array.isArray(payload['choices']) || payload['choices'].length === 0) {
    throw invalidResponse();
  }
  const first = payload['choices'][0];
  if (!isRecord(first) || !isRecord(first['message'])) throw invalidResponse();
  const message = first['message'];
  return {
    message: {
      role: 'assistant',
      content: typeof message['content'] === 'string' ? message['content'] : null,
      ...(Array.isArray(message['tool_calls'])
        ? { tool_calls: readToolCalls(message['tool_calls']) }
        : {}),
    },
    rawContent: message,
  };
}

function readToolCalls(value: unknown[]): NvidiaToolCall[] {
  return value.flatMap((entry): NvidiaToolCall[] => {
    if (!isRecord(entry)) return [];
    const fn = isRecord(entry['function']) ? entry['function'] : null;
    if (!fn) return [];
    const name = typeof fn['name'] === 'string' ? fn['name'] : undefined;
    const args =
      typeof fn['arguments'] === 'string'
        ? fn['arguments']
        : isRecord(fn['arguments'])
          ? fn['arguments']
          : undefined;
    const type = typeof entry['type'] === 'string' ? entry['type'] : undefined;
    const id = typeof entry['id'] === 'string' ? entry['id'] : undefined;
    return [
      {
        ...(id ? { id } : {}),
        ...(type ? { type } : {}),
        function: {
          ...(name ? { name } : {}),
          ...(args !== undefined ? { arguments: args } : {}),
        },
      },
    ];
  });
}

let cachedClient: NvidiaNimClient | null = null;

export class NvidiaNimClient implements AiClient {
  constructor(
    private readonly apiKey: string,
    private readonly baseUrl: string,
  ) {}

  private async post(
    body: Record<string, unknown>,
    timeoutMs: number | undefined,
    signal: AbortSignal | undefined,
  ): Promise<NvidiaChatCompletionResponse> {
    const { abortSignal, cleanup } = withTimeout(timeoutMs, signal);
    try {
      const response = await fetch(chatCompletionsUrl(this.baseUrl), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(body),
        signal: abortSignal,
      });
      if (!response.ok) {
        const error = new Error(`nvidia_http_${response.status}`) as Error & { status: number };
        error.status = response.status;
        throw error;
      }
      const payload: unknown = await response.json();
      return { choices: [readCompletion(payload)] };
    } catch (error) {
      throw toAiError(error);
    } finally {
      cleanup();
    }
  }

  async generateText(request: AiGenerateRequest): Promise<AiGenerateResult> {
    const messages: NvidiaMessage[] = [
      ...(request.systemInstruction
        ? [{ role: 'system' as const, content: request.systemInstruction }]
        : []),
      {
        role: 'user',
        content: `${request.prompt}\n\nReturn only one valid JSON object. Do not include markdown, prose, or code fences.`,
      },
    ];
    const completion = await this.post(
      {
        model: request.model,
        messages,
        temperature: 0.2,
        max_tokens: 4096,
      },
      request.timeoutMs,
      request.signal,
    );
    const text = completion.choices[0]?.message.content ?? '';
    if (!text) throw invalidResponse();
    return { text };
  }

  async generateChat(request: AiChatRequest): Promise<AiChatResult> {
    const messages: NvidiaMessage[] = [
      { role: 'system', content: request.systemInstruction },
      ...sharedTurnsToNvidia(request.turns),
    ];
    const completion = await this.post(
      {
        model: request.model,
        messages,
        temperature: 0.2,
        max_tokens: 4096,
        ...(request.tools.length > 0
          ? {
              tools: request.tools.map((tool) => ({
                type: 'function',
                function: {
                  name: tool.name,
                  description: tool.description,
                  parameters: tool.parameters,
                },
              })),
              tool_choice: 'auto',
              chat_template_kwargs: {
                enable_thinking: true,
                force_nonempty_content: true,
              },
            }
          : {}),
      },
      request.timeoutMs,
      request.signal,
    );

    const message = completion.choices[0]?.message;
    if (!message) throw invalidResponse();
    const toolCalls = nvidiaToolCallsToShared(message.tool_calls ?? []);
    return {
      text: toolCalls.length > 0 ? null : message.content,
      toolCalls,
      ...(completion.choices[0]?.rawContent !== undefined
        ? { rawContent: completion.choices[0].rawContent }
        : {}),
    };
  }
}

/**
 * Lazily construct the shared NVIDIA NIM client. Throws
 * `AiError('aiNotConfigured')` when `NVIDIA_API_KEY` is missing.
 */
export function getAiClient(): AiClient {
  const config = getNvidiaConfig();
  if (!config.apiKey) throw new AiError('aiNotConfigured', { retryable: false });
  cachedClient ??= new NvidiaNimClient(config.apiKey, config.baseUrl);
  return cachedClient;
}
