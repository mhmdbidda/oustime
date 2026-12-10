import { describe, expect, it } from 'vitest';
import { applyPlacementChanges, generateAdvisorCandidates } from '@/lib/ai/advisor';
import { runAssistantChat } from '@/lib/ai/chat';
import { buildChatToolData, executeChatTool } from '@/lib/ai/chat-tools';
import type { AiClient } from '@/lib/ai/types';
import type { ScheduleEditorEntry } from '@/lib/schedule/editor';
import type { SchedulerInput } from '@/lib/scheduler/types';

const SESSION_A = '11111111-1111-4111-8111-111111111111';
const SESSION_B = '22222222-2222-4222-8222-222222222222';
const SESSION_C = '33333333-3333-4333-8333-333333333333';
const DOCTOR_1 = '44444444-4444-4444-8444-444444444444';
const DOCTOR_2 = '55555555-5555-4555-8555-555555555555';
const ROOM_LAB = '66666666-6666-4666-8666-666666666666';
const ROOM_HALL = '77777777-7777-4777-8777-777777777777';

function entry(
  sessionId: string,
  day: number,
  period: number,
  roomId: string | null,
  locked = false,
): ScheduleEditorEntry {
  return { sessionId, day, period, roomId, locked };
}

const slotInput: SchedulerInput = {
  mode: 'timetable',
  days: [0, 1],
  periodsPerDay: 2,
  sessions: [
    { id: SESSION_A, doctorId: DOCTOR_1, groupIds: ['g1'], kind: 'lecture', durationPeriods: 1 },
    { id: SESSION_B, doctorId: DOCTOR_1, groupIds: ['g1'], kind: 'lecture', durationPeriods: 1 },
    { id: SESSION_C, doctorId: DOCTOR_2, groupIds: ['g2'], kind: 'lecture', durationPeriods: 1 },
  ],
  rooms: [
    { id: ROOM_HALL, capacity: 50, type: 'hall' },
    { id: ROOM_LAB, capacity: 50, type: 'lab' },
  ],
  doctors: [
    { id: DOCTOR_1, maxHoursPerDay: 4 },
    { id: DOCTOR_2, maxHoursPerDay: 4 },
  ],
};

describe('advisor candidates (slot change)', () => {
  it('proposes an engine-validated slot for an unscheduled session', () => {
    const entries = [entry(SESSION_A, 0, 0, ROOM_HALL)];
    const candidates = generateAdvisorCandidates(slotInput, entries, SESSION_B);

    expect(candidates.length).toBeGreaterThan(0);
    const first = candidates[0];
    expect(first?.kind).toBeDefined();
    if (!first) return;

    const applied = applyPlacementChanges(slotInput, entries, first.changes);
    expect(applied.valid).toBe(true);
    expect(applied.nextEntries.some((e) => e.sessionId === SESSION_B)).toBe(true);
  });

  it('rejects a placement that creates a hard conflict', () => {
    const entries = [entry(SESSION_A, 0, 0, ROOM_HALL)];
    const checked = applyPlacementChanges(slotInput, entries, [
      { sessionId: SESSION_B, day: 0, period: 0, roomId: ROOM_HALL },
    ]);
    expect(checked.valid).toBe(false);
    expect(checked.issues.length).toBeGreaterThan(0);
  });

  it('returns no candidates for an already-placed session', () => {
    const entries = [entry(SESSION_A, 0, 0, ROOM_HALL)];
    expect(generateAdvisorCandidates(slotInput, entries, SESSION_A)).toEqual([]);
  });
});

describe('advisor candidates (swap)', () => {
  const swapInput: SchedulerInput = {
    mode: 'timetable',
    days: [0],
    periodsPerDay: 2,
    sessions: [
      {
        id: SESSION_A,
        doctorId: DOCTOR_1,
        groupIds: ['g1'],
        kind: 'lecture',
        durationPeriods: 1,
        requiredRoomType: 'hall',
      },
      {
        id: SESSION_B,
        doctorId: DOCTOR_1,
        groupIds: ['g1'],
        kind: 'lab',
        durationPeriods: 1,
        requiredRoomType: 'lab',
      },
      {
        id: SESSION_C,
        doctorId: DOCTOR_2,
        groupIds: ['g2'],
        kind: 'lab',
        durationPeriods: 1,
        requiredRoomType: 'lab',
      },
    ],
    rooms: [
      { id: ROOM_HALL, capacity: 50, type: 'hall' },
      { id: ROOM_LAB, capacity: 50, type: 'lab' },
    ],
  };

  it('finds a swap when the only lab slots are occupied', () => {
    const entries = [entry(SESSION_A, 0, 0, ROOM_HALL), entry(SESSION_C, 0, 1, ROOM_LAB)];
    const candidates = generateAdvisorCandidates(swapInput, entries, SESSION_B);
    const swap = candidates.find(
      (candidate) => candidate.kind === 'swap' && candidate.otherSessionId === SESSION_A,
    );

    expect(swap).toBeDefined();
    if (!swap) return;
    expect(swap.changes).toHaveLength(2);
    const applied = applyPlacementChanges(swapInput, entries, swap.changes);
    expect(applied.valid).toBe(true);
    expect(applied.nextEntries).toHaveLength(3);
  });
});

describe('assistant chat tools', () => {
  const labels = {
    sessions: {
      [SESSION_A]: 'CS101 · Intro',
      [SESSION_B]: 'CS102 · Data',
      [SESSION_C]: 'MA101 · Calculus',
    },
    doctors: { [DOCTOR_1]: 'Dr. One', [DOCTOR_2]: 'Dr. Two' },
    rooms: { [ROOM_HALL]: 'H1 · Hall', [ROOM_LAB]: 'L1 · Lab' },
  };

  it('builds anonymized aggregates: doctor load, room usage, conflicts, unscheduled', () => {
    const entries = [entry(SESSION_A, 0, 0, ROOM_HALL), entry(SESSION_C, 0, 1, ROOM_LAB)];
    const data = buildChatToolData({ input: slotInput, entries, labels });

    const doctorOne = data.doctorLoad.find((d) => d.doctorId === DOCTOR_1);
    expect(doctorOne?.scheduledSessions).toBe(1);
    expect(doctorOne?.totalSessions).toBe(2);
    expect(doctorOne?.unscheduledSessions).toBe(1);

    expect(data.roomUsage.find((r) => r.roomId === ROOM_HALL)?.assignedSessions).toBe(1);
    expect(data.unscheduled.map((u) => u.sessionId)).toContain(SESSION_B);
    expect(JSON.stringify(data)).not.toContain('studentIds');

    const toolResult = executeChatTool('get_doctor_load', { doctorId: DOCTOR_1 }, data);
    expect(JSON.stringify(toolResult)).toContain('Dr. One');
    expect(executeChatTool('no_such_tool', {}, data)).toMatchObject({ error: 'unknown_tool' });
  });

  it('runs the tool loop with a mocked NVIDIA client and extracts proposals', async () => {
    const entries = [entry(SESSION_A, 0, 0, ROOM_HALL)];
    const toolData = buildChatToolData({ input: slotInput, entries, labels });
    let chatCalls = 0;
    const rawModelContent = {
      role: 'model',
      parts: [
        {
          functionCall: { id: 'call-1', name: 'get_unscheduled_sessions', args: {} },
          thoughtSignature: 'opaque-provider-signature',
        },
      ],
    };
    const client: AiClient = {
      generateText: async () => ({
        text: JSON.stringify({
          message: 'Session CS102 can move to Monday period 1.',
          proposals: [
            {
              sessionId: SESSION_B,
              day: 1,
              period: 0,
              roomId: ROOM_HALL,
              reason: 'No conflict at that slot.',
            },
          ],
        }),
      }),
      generateChat: async (request) => {
        chatCalls += 1;
        if (chatCalls === 1) {
          return {
            text: null,
            toolCalls: [{ id: 'call-1', name: 'get_unscheduled_sessions', args: {} }],
            rawContent: rawModelContent,
          };
        }
        expect(request.turns.some((turn) => turn.role === 'tool')).toBe(true);
        const modelTurn = request.turns.find(
          (turn) => turn.role === 'model' && turn.toolCalls !== undefined,
        );
        expect(modelTurn?.rawContent).toBe(rawModelContent);
        return { text: 'CS102 is unscheduled; Monday period 1 is free.', toolCalls: [] };
      },
    };

    const result = await runAssistantChat({
      client,
      model: 'mock-model',
      locale: 'en',
      messages: [{ role: 'user', content: 'Which sessions could not be placed?' }],
      toolData,
      sleep: async () => undefined,
    });

    expect(result.toolCallsUsed).toContain('get_unscheduled_sessions');
    expect(result.message).toContain('Monday');
    expect(result.proposals[0]?.sessionId).toBe(SESSION_B);

    // The extracted proposal must pass the engine validator.
    const checked = applyPlacementChanges(slotInput, entries, [
      {
        sessionId: result.proposals[0]?.sessionId ?? SESSION_B,
        day: result.proposals[0]?.day ?? 1,
        period: result.proposals[0]?.period ?? 0,
        roomId: result.proposals[0]?.roomId ?? null,
      },
    ]);
    expect(checked.valid).toBe(true);
  });
});
