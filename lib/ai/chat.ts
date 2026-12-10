/**
 * Scheduling assistant chat loop (pure orchestration over `AiClient`).
 *
 * The model may call the read-only tools (doctor load, room usage,
 * conflicts, unscheduled sessions); tool results are executed locally
 * against the anonymized dataset and fed back, up to a bounded number
 * of rounds. The final answer is then extracted into the structured
 * chat schema (`message` + placement `proposals`) with the same
 * retrying JSON generator used by the other features. Proposals are
 * only *proposed* here — the action layer validates them with the
 * engine and the user must approve before anything is applied.
 */
import { CHAT_TOOL_DECLARATIONS, executeChatTool, type ChatToolData } from './chat-tools';
import { generateJsonWithRetry } from './generate-json';
import { chatResponseSchema, type ChatResponse } from './schemas';
import { AiError, type AiChatTurn, type AiClient } from './types';
import type { AiLocale } from './schemas';

export interface AssistantChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AssistantChatResult {
  message: string;
  proposals: ChatResponse['proposals'];
  toolCallsUsed: string[];
}

export interface RunAssistantChatOptions {
  client: AiClient;
  model: string;
  locale: AiLocale;
  messages: AssistantChatMessage[];
  toolData: ChatToolData;
  timeoutMs?: number;
  signal?: AbortSignal;
  maxRounds?: number;
  /** Injectable seams for tests. */
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

function systemInstruction(locale: AiLocale): string {
  const languageName = locale === 'ar' ? 'Arabic' : 'English';
  return [
    `You are the Smart Scheduler assistant. Answer questions about the selected schedule using the read-only tools; call a tool whenever you need facts (doctor loads, room usage, conflicts, unscheduled sessions) instead of guessing.`,
    `Reply in ${languageName}. Be concise and concrete (name ids, counts, slots).`,
    'You never place sessions yourself and never invent session or room ids: only reference ids returned by the tools. When the user asks for a change, describe the exact placement (session id, day, period, room id) you propose; it will be validated by the scheduling engine and applied only after the user approves.',
  ].join('\n');
}

export async function runAssistantChat(
  options: RunAssistantChatOptions,
): Promise<AssistantChatResult> {
  const maxRounds = Math.max(1, options.maxRounds ?? 4);
  const turns: AiChatTurn[] = options.messages.map((message) =>
    message.role === 'user'
      ? { role: 'user' as const, text: message.content }
      : { role: 'model' as const, text: message.content },
  );
  const toolCallsUsed: string[] = [];
  const toolTranscript: string[] = [];
  let finalText: string | null = null;

  for (let round = 0; round < maxRounds; round += 1) {
    const result = await options.client.generateChat({
      model: options.model,
      systemInstruction: systemInstruction(options.locale),
      turns,
      tools: CHAT_TOOL_DECLARATIONS,
      ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
    });

    if (result.toolCalls.length === 0) {
      finalText = result.text;
      break;
    }

    turns.push({
      role: 'model',
      toolCalls: result.toolCalls,
      ...(result.rawContent !== undefined ? { rawContent: result.rawContent } : {}),
    });
    const toolResults = result.toolCalls.map((call) => {
      toolCallsUsed.push(call.name);
      const output = executeChatTool(call.name, call.args, options.toolData);
      toolTranscript.push(`${call.name}(${JSON.stringify(call.args)}): ${JSON.stringify(output)}`);
      return {
        ...(call.id ? { id: call.id } : {}),
        name: call.name,
        result: output,
      };
    });
    turns.push({ role: 'tool', toolResults });
  }

  if (finalText === null) {
    // Rounds exhausted while the model still wanted tools: ask once more
    // for a text answer without tools.
    const result = await options.client.generateChat({
      model: options.model,
      systemInstruction: systemInstruction(options.locale),
      turns: [
        ...turns,
        {
          role: 'user',
          text: 'Answer now with the facts you already gathered. Do not call any more tools.',
        },
      ],
      tools: [],
      ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
    });
    finalText = result.text;
  }

  if (!finalText || finalText.trim().length === 0) {
    throw new AiError('aiInvalidResponse', { retryable: true });
  }

  // Extract the structured reply (message + proposals) from the answer.
  try {
    const extracted = await generateJsonWithRetry<ChatResponse>({
      client: options.client,
      model: options.model,
      schema: chatResponseSchema,
      systemInstruction:
        'You convert an assistant answer into JSON. Keep the message wording. Include a proposal only when the answer concretely proposes moving/placing a session to a specific day, period, and room id that appeared in the tool results. Reply with JSON only.',
      prompt: [
        `Assistant answer:\n${finalText}`,
        `Tool results used:\n${toolTranscript.slice(-6).join('\n') || '(none)'}`,
        'Reply with exactly: {"message": string, "proposals": [{"sessionId": string, "day": number, "period": number, "roomId": string|null, "reason": string}]}',
      ].join('\n\n'),
      ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
      ...(options.sleep ? { sleep: options.sleep } : {}),
      ...(options.now ? { now: options.now } : {}),
    });
    return {
      message: extracted.data.message,
      proposals: extracted.data.proposals,
      toolCallsUsed,
    };
  } catch {
    // The conversational answer is still useful without proposals.
    return { message: finalText, proposals: [], toolCallsUsed };
  }
}
