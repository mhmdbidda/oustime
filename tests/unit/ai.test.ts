import { describe, expect, it, vi } from 'vitest';
import { generateJsonWithRetry, extractJsonObject } from '@/lib/ai/generate-json';
import {
  buildCompactExplanation,
  resolveConstraintProposal,
  type AiTargetCatalog,
} from '@/lib/ai/parsers';
import {
  findSensitiveViolations,
  isSafeForAi,
  isSensitiveImportField,
  sanitizeForAi,
  sanitizeImportRowsForAi,
} from '@/lib/ai/privacy';
import { createAiRateLimiter } from '@/lib/ai/rate-limit';
import { explainNarrativeSchema, nlConstraintResponseSchema } from '@/lib/ai/schemas';
import { AiError, type AiClient } from '@/lib/ai/types';
import { buildExplainPanelData } from '@/lib/schedule/explain';
import { generateSyntheticInput, solveSchedule } from '@/lib/scheduler';

const noSleep = async () => undefined;

function textClient(handler: (call: number, prompt: string) => string): AiClient {
  let calls = 0;
  return {
    generateText: async (request) => {
      calls += 1;
      return { text: handler(calls, request.prompt) };
    },
    generateChat: async () => ({ text: null, toolCalls: [] }),
  };
}

describe('AI rate limiter', () => {
  it('allows up to the limit, then reports retry time, and resets after the window', () => {
    let now = 0;
    const limiter = createAiRateLimiter({ limit: 2, windowMs: 1000, now: () => now });

    expect(limiter.consume('user-1', 'chat').allowed).toBe(true);
    expect(limiter.consume('user-1', 'chat').allowed).toBe(true);
    const blocked = limiter.consume('user-1', 'chat');
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
    expect(blocked.retryAfterMs).toBeLessThanOrEqual(1000);

    now = 1001;
    expect(limiter.consume('user-1', 'chat').allowed).toBe(true);
  });

  it('isolates buckets per user and per feature', () => {
    const limiter = createAiRateLimiter({ limit: 1, windowMs: 60_000, now: () => 0 });
    expect(limiter.consume('user-1', 'chat').allowed).toBe(true);
    expect(limiter.consume('user-1', 'chat').allowed).toBe(false);
    expect(limiter.consume('user-2', 'chat').allowed).toBe(true);
    expect(limiter.consume('user-1', 'explain_narrative').allowed).toBe(true);
    limiter.reset('user-1', 'chat');
    expect(limiter.consume('user-1', 'chat').allowed).toBe(true);
  });
});

describe('AI privacy filter', () => {
  const payload = {
    students: [
      {
        id: 'student-uuid-1',
        full_name: 'Mona Hassan',
        full_name_ar: 'منى حسن',
        email: 'mona@example.edu',
        student_number: '20200101',
        group_id: 'group-1',
      },
    ],
    doctor: { full_name: 'Dr. Ahmed Ali', email: 'ahmed@example.edu', phone: '0501234567' },
    sessions: [{ id: 'session-1', studentIds: ['student-uuid-1', 'student-uuid-2'] }],
  };

  it('strips student names, numbers, and emails but keeps anonymized ids', () => {
    const sanitized = sanitizeForAi(payload);
    const serialized = JSON.stringify(sanitized);

    expect(serialized).not.toContain('Mona Hassan');
    expect(serialized).not.toContain('منى حسن');
    expect(serialized).not.toContain('mona@example.edu');
    expect(serialized).not.toContain('20200101');
    expect(serialized).not.toContain('ahmed@example.edu');
    expect(serialized).not.toContain('0501234567');

    expect(sanitized.students[0]?.id).toBe('student-uuid-1');
    expect(sanitized.students[0]?.group_id).toBe('group-1');
    // Staff names are kept (needed to resolve who a rule refers to).
    expect(sanitized.doctor.full_name).toBe('Dr. Ahmed Ali');
  });

  it('detects sensitive values in the original and passes the sanitized payload', () => {
    expect(findSensitiveViolations(payload).length).toBeGreaterThan(0);
    const sanitized = sanitizeForAi(payload);
    expect(findSensitiveViolations(sanitized)).toEqual([]);
    expect(isSafeForAi(sanitized)).toBe(true);
  });

  it('masks sensitive import fields and flags them as non-suggestible', () => {
    const rows = sanitizeImportRowsForAi('students', [
      {
        full_name: 'Mona Hassan',
        email: 'm@example.edu',
        student_number: '42',
        group_code: 'L1-A',
      },
    ]);
    expect(rows[0]?.['full_name']).toBe('[redacted]');
    expect(rows[0]?.['email']).toBe('[redacted]');
    expect(rows[0]?.['student_number']).toBe('[redacted]');
    expect(rows[0]?.['group_code']).toBe('L1-A');
    expect(isSensitiveImportField('full_name')).toBe(true);
    expect(isSensitiveImportField('doctor_email')).toBe(true);
    expect(isSensitiveImportField('name_ar')).toBe(false);
  });
});

describe('AI structured-output schemas', () => {
  it('accepts a well-formed natural-language constraint response', () => {
    const parsed = nlConstraintResponseSchema.safeParse({
      summary: 'Dr. Ahmed is unavailable on Sunday and Monday mornings.',
      proposals: [
        {
          name: 'No Sunday teaching',
          type: 'doctor_unavailable',
          nature: 'hard',
          weight: 1,
          scope: 'doctor',
          targetId: null,
          targetHint: 'Dr. Ahmed',
          day: 0,
          periodStart: null,
          periodEnd: null,
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it('rejects unknown constraint types and over-long narratives', () => {
    expect(
      nlConstraintResponseSchema.safeParse({
        summary: 'x',
        proposals: [{ name: 'x', type: 'teleport', nature: 'hard', scope: 'doctor' }],
      }).success,
    ).toBe(false);
    expect(
      explainNarrativeSchema.safeParse({
        title: 't',
        summary: 's',
        bullets: ['1', '2', '3', '4', '5', '6', '7'],
      }).success,
    ).toBe(false);
  });
});

describe('generateJsonWithRetry', () => {
  it('retries transient provider failures with backoff, then succeeds', async () => {
    let calls = 0;
    const sleep = vi.fn(async () => undefined);
    const client: AiClient = {
      generateText: async () => {
        calls += 1;
        if (calls < 3) throw new AiError('aiUnavailable', { retryable: true, status: 503 });
        return { text: '{"title":"t","summary":"s","bullets":[]}' };
      },
      generateChat: async () => ({ text: null, toolCalls: [] }),
    };

    const result = await generateJsonWithRetry({
      client,
      model: 'test-model',
      prompt: 'explain',
      schema: explainNarrativeSchema,
      sleep,
      baseDelayMs: 100,
    });

    expect(result.data.title).toBe('t');
    expect(result.attempts).toBe(3);
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenNthCalledWith(1, 100);
    expect(sleep).toHaveBeenNthCalledWith(2, 200);
  });

  it('retries invalid JSON and schema violations', async () => {
    const client = textClient((call) =>
      call === 1 ? 'not json at all' : '{"title":"t","summary":"s","bullets":[],"extra":1}',
    );
    const result = await generateJsonWithRetry({
      client,
      model: 'test-model',
      prompt: 'explain',
      schema: explainNarrativeSchema,
      sleep: noSleep,
    });
    expect(result.attempts).toBe(2);
    expect(result.data.summary).toBe('s');
  });

  it('fails fast on non-retryable errors and reports invalid responses after retries', async () => {
    const notConfigured: AiClient = {
      generateText: async () => {
        throw new AiError('aiNotConfigured', { retryable: false });
      },
      generateChat: async () => ({ text: null, toolCalls: [] }),
    };
    await expect(
      generateJsonWithRetry({
        client: notConfigured,
        model: 'test-model',
        prompt: 'x',
        schema: explainNarrativeSchema,
        sleep: noSleep,
      }),
    ).rejects.toMatchObject({ code: 'aiNotConfigured' });

    const alwaysInvalid = textClient(() => '{"nope":true}');
    await expect(
      generateJsonWithRetry({
        client: alwaysInvalid,
        model: 'test-model',
        prompt: 'x',
        schema: explainNarrativeSchema,
        sleep: noSleep,
        maxAttempts: 2,
      }),
    ).rejects.toMatchObject({ code: 'aiInvalidResponse' });
  });

  it('extracts JSON from fenced model output', () => {
    expect(extractJsonObject('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJsonObject('Here you go: {"a":2} done')).toEqual({ a: 2 });
  });
});

describe('natural-language constraint resolution', () => {
  const DOCTOR_AHMED = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const catalog: AiTargetCatalog = {
    periodsPerDay: 6,
    doctors: [
      { id: DOCTOR_AHMED, label: 'Dr. Ahmed Ali', searchTerms: ['Dr. Ahmed Ali', 'أحمد علي'] },
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        label: 'Dr. Sara Nabil',
        searchTerms: ['Dr. Sara Nabil'],
      },
    ],
    groups: [
      {
        id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        label: 'L2-A · Level 2 A',
        searchTerms: ['L2-A', 'Level 2 A'],
      },
    ],
    courses: [],
    rooms: [],
    students: [{ id: 'student-1', groupId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' }],
    sessions: [],
  };

  it('resolves a doctor hint and validates against the editor schema', () => {
    const preview = resolveConstraintProposal(
      {
        name: 'No Sunday teaching',
        type: 'doctor_unavailable',
        nature: 'hard',
        scope: 'doctor',
        targetId: null,
        targetHint: 'Dr. Ahmed',
        day: 0,
        periodStart: null,
        periodEnd: null,
      },
      catalog,
    );
    expect(preview.valid).toBe(true);
    expect(preview.targetId).toBe('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    expect(preview.form?.day).toBe(0);
    expect(preview.form?.targetId).toBe('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  });

  it('resolves Monday mornings to a morning period window', () => {
    const preview = resolveConstraintProposal(
      {
        name: 'No Monday mornings',
        type: 'doctor_unavailable',
        nature: 'hard',
        scope: 'doctor',
        targetHint: 'أحمد علي',
        day: 1,
        periodStart: 0,
        periodEnd: 2,
      },
      catalog,
    );
    expect(preview.valid).toBe(true);
    expect(preview.targetId).toBe('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  });

  it('flags unresolved targets and invalid params instead of guessing', () => {
    const unresolved = resolveConstraintProposal(
      {
        name: 'Unknown doctor',
        type: 'doctor_unavailable',
        nature: 'hard',
        scope: 'doctor',
        targetHint: 'Dr. Nobody',
        day: 2,
        periodStart: null,
        periodEnd: null,
      },
      catalog,
    );
    expect(unresolved.valid).toBe(false);
    expect(unresolved.fieldErrors['targetId']).toBe('unresolvedTarget');

    const invalid = resolveConstraintProposal(
      {
        name: 'Bad preferred days',
        type: 'preferred_days',
        nature: 'soft',
        weight: 2,
        scope: 'doctor',
        targetHint: 'Dr. Sara Nabil',
        days: [],
      },
      catalog,
    );
    expect(invalid.valid).toBe(false);
    expect(invalid.fieldErrors['days']).toBeDefined();
  });
});

describe('compact explanation for AI narration', () => {
  it('contains labels and counts but no raw student ids', () => {
    const input = generateSyntheticInput(14, { seed: 7 });
    const result = solveSchedule(input, { algorithm: 'greedy', seed: 7 });
    const placements = result.placements.map((placement) => ({
      sessionId: placement.sessionId,
      day: placement.slot.day,
      period: placement.slot.period,
      roomId: placement.roomId,
    }));
    const target = result.placements[0];
    expect(target).toBeDefined();
    if (!target) return;

    const dayLabels: Record<number, string> = {};
    for (const day of input.days) dayLabels[day] = `Day ${day}`;
    const panel = buildExplainPanelData(input, placements, target.sessionId, {
      sessionLabel: 'CS101 · Intro',
      dayLabels,
      periodLabels: Array.from({ length: input.periodsPerDay }, (_, p) => `P${p + 1}`),
      labels: {
        sessions: Object.fromEntries(input.sessions.map((s) => [s.id, 'CS101 · Intro'])),
        rooms: Object.fromEntries((input.rooms ?? []).map((r) => [r.id, r.id])),
        doctors: {},
        groups: {},
      },
    });
    expect(panel).not.toBeNull();
    if (!panel) return;

    const compact = buildCompactExplanation(panel);
    expect(isSafeForAi(compact)).toBe(true);
    expect(JSON.stringify(compact)).not.toContain('studentIds');
    expect(compact['scheduled']).toBe(true);
  });
});
