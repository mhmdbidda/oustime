import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { runAssistantChat } from '@/lib/ai/chat';
import type { ChatToolData } from '@/lib/ai/chat-tools';
import { NvidiaNimClient } from '@/lib/ai/client-nvidia';
import {
  DEFAULT_NVIDIA_MODEL,
  getAiConfig,
  getNvidiaConfig,
  isAiConfigured,
} from '@/lib/ai/config';

function jsonResponse(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as Response;
}

function completion(message: Record<string, unknown>): Record<string, unknown> {
  return { choices: [{ message: { role: 'assistant', content: null, ...message } }] };
}

function requestBody(
  fetchMock: ReturnType<typeof vi.fn>,
  callIndex: number,
): Record<string, unknown> {
  const call = fetchMock.mock.calls[callIndex];
  if (!call) throw new Error(`missing fetch call ${callIndex}`);
  const init = call[1] as { body?: string } | undefined;
  return JSON.parse(init?.body ?? '{}') as Record<string, unknown>;
}

function messagesFrom(
  fetchMock: ReturnType<typeof vi.fn>,
  callIndex: number,
): Array<Record<string, unknown>> {
  const messages = requestBody(fetchMock, callIndex)['messages'];
  if (!Array.isArray(messages)) return [];
  return messages.filter(
    (message): message is Record<string, unknown> =>
      Boolean(message) && typeof message === 'object',
  );
}

function emptyChatToolData(): ChatToolData {
  return {
    doctorLoad: [],
    roomUsage: [],
    conflicts: { hardCount: 0, softCount: 0, violations: [] },
    unscheduled: [],
  };
}

describe('NVIDIA-only provider configuration', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.stubEnv('NVIDIA_API_KEY', '');
    vi.stubEnv('NVIDIA_MODEL', '');
    vi.stubEnv('NVIDIA_BASE_URL', '');
  });

  afterEach(() => vi.unstubAllEnvs());

  it('uses NVIDIA Nemotron 3 Ultra as the only model default', () => {
    expect(DEFAULT_NVIDIA_MODEL).toBe('nvidia/nemotron-3-ultra-550b-a55b');
    expect(getNvidiaConfig().model).toBe(DEFAULT_NVIDIA_MODEL);
    expect(getAiConfig()).toMatchObject({ model: DEFAULT_NVIDIA_MODEL });
    expect(getNvidiaConfig().baseUrl).toBe('https://integrate.api.nvidia.com/v1');
  });

  it('reports configured only with NVIDIA_API_KEY', () => {
    expect(isAiConfigured()).toBe(false);
    vi.stubEnv('NVIDIA_API_KEY', 'nvapi-test-key');
    expect(isAiConfigured()).toBe(true);
    expect(getAiConfig().apiKey).toBe('nvapi-test-key');
  });

  it('supports model/base overrides and trims trailing slashes', () => {
    vi.stubEnv('NVIDIA_API_KEY', 'nvapi-test-key');
    vi.stubEnv('NVIDIA_MODEL', DEFAULT_NVIDIA_MODEL);
    vi.stubEnv('NVIDIA_BASE_URL', 'http://localhost:8000/v1/');
    expect(getNvidiaConfig()).toMatchObject({
      model: DEFAULT_NVIDIA_MODEL,
      baseUrl: 'http://localhost:8000/v1',
    });
  });
});

describe('NVIDIA NIM client', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends app-validated JSON instructions to NVIDIA with NVIDIA auth', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse(completion({ content: '{"ok":true}' })),
    );
    vi.stubGlobal('fetch', fetchMock);
    const client = new NvidiaNimClient('nvapi-test-key', 'https://integrate.api.nvidia.com/v1');

    const result = await client.generateText({
      model: DEFAULT_NVIDIA_MODEL,
      prompt: 'Return JSON',
      systemInstruction: 'Reply only with JSON.',
    });

    expect(result.text).toBe('{"ok":true}');
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe('https://integrate.api.nvidia.com/v1/chat/completions');
    const headers = ((init as RequestInit | undefined)?.headers ?? {}) as Record<string, string>;
    expect(headers['Authorization']).toBe('Bearer nvapi-test-key');
    expect(headers['Authorization']).not.toContain('OPENAI');

    const body = requestBody(fetchMock, 0);
    expect(body['model']).toBe(DEFAULT_NVIDIA_MODEL);
    expect(body).not.toHaveProperty('response_format');
    expect(body['messages']).toMatchObject([
      { role: 'system', content: 'Reply only with JSON.' },
      { role: 'user' },
    ]);
    const userMessage = (body['messages'] as Array<{ content?: string }>)[1];
    expect(userMessage?.content).toContain('Return JSON');
    expect(userMessage?.content).toContain('Return only one valid JSON object');
  });

  it('appends /v1/chat/completions for base URLs ending at the host', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse(completion({ content: '{"ok":true}' })),
    );
    vi.stubGlobal('fetch', fetchMock);
    const client = new NvidiaNimClient('key', 'https://integrate.api.nvidia.com');
    await client.generateText({ model: DEFAULT_NVIDIA_MODEL, prompt: 'x' });
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      'https://integrate.api.nvidia.com/v1/chat/completions',
    );
  });

  it('rejects invalid JSON transport as retryable invalid response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          ({
            ok: true,
            status: 200,
            json: async () => {
              throw new SyntaxError('bad');
            },
          }) as unknown as Response,
      ),
    );
    const client = new NvidiaNimClient('key', 'https://integrate.api.nvidia.com/v1');
    await expect(client.generateText({ model: 'm', prompt: 'x' })).rejects.toMatchObject({
      code: 'aiInvalidResponse',
      retryable: true,
    });
  });

  it('maps rate-limit, timeout-path, unavailable and non-retryable HTTP errors', async () => {
    const client = new NvidiaNimClient('key', 'https://integrate.api.nvidia.com/v1');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({}, 429)),
    );
    await expect(client.generateText({ model: 'm', prompt: 'x' })).rejects.toMatchObject({
      code: 'aiRateLimited',
      retryable: true,
      status: 429,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({}, 503)),
    );
    await expect(client.generateText({ model: 'm', prompt: 'x' })).rejects.toMatchObject({
      code: 'aiUnavailable',
      retryable: true,
      status: 503,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({}, 400)),
    );
    await expect(client.generateText({ model: 'm', prompt: 'x' })).rejects.toMatchObject({
      code: 'aiUnavailable',
      retryable: false,
      status: 400,
    });
  });

  it('converts returned tool calls, JSON arguments, and NVIDIA Ultra chat kwargs', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        completion({
          tool_calls: [
            {
              id: 'call_conflicts',
              type: 'function',
              function: { name: 'get_conflicts', arguments: '{}' },
            },
            {
              id: 'call_doctor',
              type: 'function',
              function: { name: 'get_doctor_load', arguments: '{"doctorId":null}' },
            },
          ],
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const client = new NvidiaNimClient('key', 'https://integrate.api.nvidia.com/v1');

    const result = await client.generateChat({
      model: DEFAULT_NVIDIA_MODEL,
      systemInstruction: 'Use tools.',
      turns: [{ role: 'user', text: 'What conflicts?' }],
      tools: [{ name: 'get_conflicts', description: 'Conflicts', parameters: { type: 'object' } }],
    });

    expect(result.text).toBeNull();
    expect(result.toolCalls).toEqual([
      { id: 'call_conflicts', name: 'get_conflicts', args: {} },
      { id: 'call_doctor', name: 'get_doctor_load', args: { doctorId: null } },
    ]);
    expect(requestBody(fetchMock, 0)).toMatchObject({
      tool_choice: 'auto',
      chat_template_kwargs: { enable_thinking: true, force_nonempty_content: true },
      tools: [
        { type: 'function', function: { name: 'get_conflicts', parameters: { type: 'object' } } },
      ],
    });
  });

  it('converts shared model/tool turns to NVIDIA messages', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(completion({ content: 'No conflicts.' })));
    vi.stubGlobal('fetch', fetchMock);
    const client = new NvidiaNimClient('key', 'https://integrate.api.nvidia.com/v1');

    const result = await client.generateChat({
      model: 'm',
      systemInstruction: 'system',
      turns: [
        { role: 'user', text: 'Check' },
        { role: 'model', toolCalls: [{ id: 'call_conflicts', name: 'get_conflicts', args: {} }] },
        {
          role: 'tool',
          toolResults: [{ id: 'call_conflicts', name: 'get_conflicts', result: { hardCount: 0 } }],
        },
      ],
      tools: [],
    });

    expect(result.text).toBe('No conflicts.');
    const messages = messagesFrom(fetchMock, 0);
    expect(messages[0]).toEqual({ role: 'system', content: 'system' });
    expect(messages[1]).toEqual({ role: 'user', content: 'Check' });
    expect(messages[2]).toMatchObject({
      role: 'assistant',
      tool_calls: [
        {
          id: 'call_conflicts',
          type: 'function',
          function: { name: 'get_conflicts', arguments: '{}' },
        },
      ],
    });
    expect(messages[3]).toMatchObject({
      role: 'tool',
      tool_call_id: 'call_conflicts',
      content: '{"hardCount":0}',
    });
  });

  it('echoes provider-returned assistant content verbatim, including reasoning fields', async () => {
    const rawContent = {
      role: 'assistant',
      content: '',
      reasoning_content: 'provider reasoning',
      tool_calls: [
        { id: 'call_x', type: 'function', function: { name: 'get_conflicts', arguments: '{}' } },
      ],
    };
    let calls = 0;
    const fetchMock = vi.fn<typeof fetch>(async () => {
      calls += 1;
      return calls === 1
        ? jsonResponse({ choices: [{ message: rawContent }] })
        : jsonResponse(completion({ content: 'ok' }));
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = new NvidiaNimClient('key', 'https://integrate.api.nvidia.com/v1');

    const first = await client.generateChat({
      model: 'm',
      systemInstruction: '',
      turns: [],
      tools: [],
    });
    expect(first.rawContent).toEqual(rawContent);
    await client.generateChat({
      model: 'm',
      systemInstruction: '',
      turns: [
        { role: 'model', rawContent: first.rawContent, toolCalls: first.toolCalls },
        { role: 'tool', toolResults: [{ id: 'call_x', name: 'get_conflicts', result: {} }] },
      ],
      tools: [],
    });
    // Inspect second call made by this test, independently of calls above.
    const secondRoundCall = fetchMock.mock.calls[1];
    const body = JSON.parse(
      String((secondRoundCall?.[1] as { body?: string } | undefined)?.body ?? '{}'),
    ) as {
      messages?: Array<Record<string, unknown>>;
    };
    expect(body.messages?.[1]).toEqual(rawContent);
  });

  it('malformed tool arguments degrade to an empty object', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        completion({
          tool_calls: [
            { id: 'x', type: 'function', function: { name: 'get_conflicts', arguments: '{bad' } },
          ],
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const client = new NvidiaNimClient('key', 'https://integrate.api.nvidia.com/v1');
    const result = await client.generateChat({
      model: 'm',
      systemInstruction: '',
      turns: [],
      tools: [],
    });
    expect(result.toolCalls[0]?.args).toEqual({});
  });
});

describe('NVIDIA client inside the assistant tool loop', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('completes tool round trip and final structured extraction', async () => {
    const fetchMock = vi
      .fn(async () => jsonResponse(completion({ content: '{}' })))
      .mockResolvedValueOnce(
        jsonResponse(
          completion({
            tool_calls: [
              {
                id: 'call_conflicts',
                type: 'function',
                function: { name: 'get_conflicts', arguments: '{}' },
              },
            ],
          }),
        ),
      )
      .mockResolvedValueOnce(jsonResponse(completion({ content: 'You have no conflicts.' })))
      .mockResolvedValueOnce(
        jsonResponse(
          completion({ content: '{"message":"You have no conflicts.","proposals":[]}' }),
        ),
      );
    vi.stubGlobal('fetch', fetchMock);
    const client = new NvidiaNimClient('key', 'https://integrate.api.nvidia.com/v1');

    const result = await runAssistantChat({
      client,
      model: DEFAULT_NVIDIA_MODEL,
      locale: 'en',
      messages: [{ role: 'user', content: 'What conflicts does this schedule have?' }],
      toolData: emptyChatToolData(),
      sleep: async () => undefined,
    });

    expect(result.message).toBe('You have no conflicts.');
    expect(result.proposals).toEqual([]);
    expect(result.toolCallsUsed).toEqual(['get_conflicts']);

    const secondRoundMessages = messagesFrom(fetchMock, 1);
    expect(secondRoundMessages.some((message) => message['role'] === 'tool')).toBe(true);
    expect(secondRoundMessages.find((message) => message['role'] === 'tool')).toMatchObject({
      tool_call_id: 'call_conflicts',
      content: JSON.stringify({ conflicts: emptyChatToolData().conflicts }),
    });
  });
});
