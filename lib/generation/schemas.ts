/**
 * Zod schemas for generation server actions and the server solve route.
 * Every mutation validates its full payload on the server before touching
 * the database; the client copies are only for early feedback.
 */
import { z } from 'zod';
import type { PersistableGenerationResult } from '@/lib/generation/mapper';
import type { UnscheduledReasonCode } from '@/lib/scheduler/types';

export const generatorModeSchema = z.enum(['timetable', 'exam']);
export const generatorAlgorithmSchema = z.enum(['greedy', 'dsatur', 'backtracking', 'auto']);

export const generationRunOptionsSchema = z.object({
  mode: generatorModeSchema,
  algorithm: generatorAlgorithmSchema.default('auto'),
  seed: z.number().int().min(0).max(2_147_483_647).default(1),
  /** Solver budget in milliseconds (5s .. 5m). */
  timeoutMs: z.number().int().min(5_000).max(300_000).default(30_000),
  optimize: z.boolean().default(true),
  name: z.string().trim().min(1).max(160).optional(),
  locale: z.enum(['en', 'ar']).optional(),
});

export type GenerationRunOptionsInput = z.infer<typeof generationRunOptionsSchema>;

export const generationPreviewInputSchema = z.object({
  mode: generatorModeSchema,
});

const uuidSchema = z.string().uuid();

const UNSCHEDULED_REASONS = [
  'no_feasible_slot',
  'no_suitable_room',
  'locked_without_placement',
  'locked_conflict',
  'fixed_slot_invalid',
  'duration_exceeds_day',
  'timed_out',
  'node_limit',
  'aborted',
] as const satisfies readonly UnscheduledReasonCode[];

const unscheduledReasonSchema = z.enum(UNSCHEDULED_REASONS);

const optimizationStatsSchema = z
  .object({
    iterations: z.number().finite(),
    acceptedMoves: z.number().finite(),
    initialScore: z.number().finite(),
    finalScore: z.number().finite(),
  })
  .passthrough();

const incrementalStatsSchema = z
  .object({
    changedSessionIds: z.array(z.string()),
    reSolvedSessionIds: z.array(z.string()),
    reusedSessionIds: z.array(z.string()),
  })
  .passthrough();

export const schedulerStatsSchema = z
  .object({
    algorithm: z.enum(['greedy', 'dsatur', 'backtracking']),
    requestedAlgorithm: generatorAlgorithmSchema,
    seed: z.number().finite(),
    runtimeMs: z.number().finite().min(0),
    nodesExplored: z.number().finite().min(0),
    backtracks: z.number().finite().min(0),
    colorsUsed: z.number().finite().min(0),
    distinctStartSlots: z.number().finite().min(0),
    sessionsScheduled: z.number().finite().min(0),
    sessionsUnscheduled: z.number().finite().min(0),
    roomsAssigned: z.number().finite().min(0),
    timedOut: z.boolean(),
    hitNodeLimit: z.boolean(),
    aborted: z.boolean(),
    optimizations: optimizationStatsSchema.optional(),
    incremental: incrementalStatsSchema.optional(),
  })
  .passthrough();

export const saveGenerationResultSchema = z.object({
  mode: generatorModeSchema,
  name: z.string().trim().min(1).max(160).optional(),
  locale: z.enum(['en', 'ar']).optional(),
  seed: z.number().finite(),
  score: z.number().finite(),
  stats: schedulerStatsSchema,
  placements: z
    .array(
      z.object({
        sessionId: uuidSchema,
        day: z.number().int().min(0).max(366),
        period: z.number().int().min(0).max(20),
        roomId: uuidSchema.nullable(),
      }),
    )
    .max(20_000),
  unscheduled: z
    .array(
      z.object({
        sessionId: uuidSchema,
        reasons: z.array(unscheduledReasonSchema).min(1).max(8),
        attemptedSlot: z
          .object({
            day: z.number().int().min(0).max(366),
            period: z.number().int().min(0).max(20),
          })
          .nullable(),
      }),
    )
    .max(20_000),
  violations: z
    .array(
      z.object({
        id: z.string().max(200),
        constraintId: z.string().max(200).optional(),
        kind: z.string().min(1).max(64),
        nature: z.enum(['hard', 'soft']),
        weight: z.number().finite(),
        penalty: z.number().finite(),
        code: z.string().min(1).max(200),
        params: z.record(z.string(), z.union([z.string().max(500), z.number().finite()])),
        sessionIds: z.array(uuidSchema).max(20_000),
      }),
    )
    .max(20_000),
});

export type SaveGenerationResultInput = z.infer<typeof saveGenerationResultSchema>;

export function toPersistableFromValidated(
  input: SaveGenerationResultInput,
): PersistableGenerationResult {
  return {
    mode: input.mode,
    seed: input.seed,
    score: input.score,
    stats: input.stats,
    placements: input.placements,
    unscheduled: input.unscheduled.map((entry) => ({
      sessionId: entry.sessionId,
      reasons: [...entry.reasons] as UnscheduledReasonCode[],
      attemptedSlot: entry.attemptedSlot,
    })),
    violations: input.violations.map((violation) => ({
      id: violation.id,
      ...(violation.constraintId ? { constraintId: violation.constraintId } : {}),
      kind: violation.kind,
      nature: violation.nature,
      weight: violation.weight,
      penalty: violation.penalty,
      code: violation.code,
      params: { ...violation.params },
      sessionIds: [...violation.sessionIds],
    })),
  };
}
