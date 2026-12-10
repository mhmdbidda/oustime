/**
 * Zod schemas for every structured AI response (pure).
 *
 * Nothing the model returns reaches the UI or the database without
 * passing one of these schemas first, and placement proposals are
 * additionally re-checked with the engine's `validateSchedule` in the
 * action layer. Bounds are deliberately tight (array sizes, string
 * lengths) so a malformed response degrades to a retry / error state
 * instead of rendering unbounded content.
 */
import { z } from 'zod';
import {
  CONSTRAINT_NATURES,
  CONSTRAINT_SCOPES,
  CONSTRAINT_TYPES,
  ROOM_TYPES,
} from '@/lib/constraints/schemas';

export const aiLocaleSchema = z.enum(['en', 'ar']);
export type AiLocale = z.infer<typeof aiLocaleSchema>;

const nullableInt = (min: number, max: number) =>
  z.number().int().min(min).max(max).nullable().optional();

/** One constraint as proposed by the model from natural language. */
export const nlConstraintProposalSchema = z.object({
  name: z.string().trim().min(1).max(160),
  type: z.enum(CONSTRAINT_TYPES),
  nature: z.enum(CONSTRAINT_NATURES),
  weight: z.number().min(0).max(100).optional(),
  scope: z.enum(CONSTRAINT_SCOPES),
  /** Exact id from the catalog, when the model could match one. */
  targetId: z.string().trim().max(80).nullable().optional(),
  /** Name/code the user mentioned, used for server-side resolution. */
  targetHint: z.string().trim().max(200).nullable().optional(),
  day: nullableInt(0, 6),
  periodStart: nullableInt(0, 20),
  periodEnd: nullableInt(0, 20),
  days: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  maxSessions: z.number().min(1).max(50).nullable().optional(),
  maxHours: z.number().min(0.5).max(24).nullable().optional(),
  maxConsecutive: z.number().min(1).max(20).nullable().optional(),
  periodAfter: nullableInt(0, 20),
  maxExams: z.number().min(1).max(10).nullable().optional(),
  minGapSlots: z.number().min(0).max(20).nullable().optional(),
  roomType: z.enum(ROOM_TYPES).nullable().optional(),
});

export type NlConstraintProposal = z.infer<typeof nlConstraintProposalSchema>;

export const nlConstraintResponseSchema = z.object({
  /** Short summary written in the user's language. */
  summary: z.string().trim().max(500),
  proposals: z.array(nlConstraintProposalSchema).max(5),
});

export type NlConstraintResponse = z.infer<typeof nlConstraintResponseSchema>;

/** Short plain-language narration of one engine explanation. */
export const explainNarrativeSchema = z.object({
  title: z.string().trim().min(1).max(160),
  summary: z.string().trim().min(1).max(900),
  bullets: z.array(z.string().trim().min(1).max(320)).max(6),
});

export type ExplainNarrative = z.infer<typeof explainNarrativeSchema>;

/** The model ranking engine-computed advisor candidates. */
export const advisorRankingSchema = z.object({
  suggestions: z
    .array(
      z.object({
        candidateId: z.string().trim().min(1).max(200),
        reason: z.string().trim().min(1).max(420),
        impact: z.enum(['high', 'medium', 'low']),
      }),
    )
    .max(12),
});

export type AdvisorRanking = z.infer<typeof advisorRankingSchema>;

/** One proposed placement change from the assistant chat. */
export const chatProposalSchema = z.object({
  sessionId: z.string().uuid(),
  day: z.number().int().min(0).max(366),
  period: z.number().int().min(0).max(50),
  roomId: z.string().uuid().nullable(),
  reason: z.string().trim().min(1).max(420),
});

export type ChatProposal = z.infer<typeof chatProposalSchema>;

export const chatResponseSchema = z.object({
  message: z.string().trim().min(1).max(4000),
  proposals: z.array(chatProposalSchema).max(5),
});

export type ChatResponse = z.infer<typeof chatResponseSchema>;

/** One accepted/rejectable import-cleanup suggestion. */
export const importCleanupSuggestionSchema = z.object({
  rowIndex: z.number().int().min(0).max(100000),
  field: z.string().trim().min(1).max(64),
  suggestedValue: z.string().trim().min(1).max(500),
  reason: z.string().trim().min(1).max(320),
  kind: z.enum(['messy_name', 'duplicate', 'language_mismatch', 'other']),
});

export type ImportCleanupSuggestion = z.infer<typeof importCleanupSuggestionSchema>;

export const importCleanupResponseSchema = z.object({
  suggestions: z.array(importCleanupSuggestionSchema).max(50),
});

export type ImportCleanupResponse = z.infer<typeof importCleanupResponseSchema>;

/** Assistant chat tool argument schemas (read-only tools). */
export const doctorLoadArgsSchema = z.object({
  doctorId: z.string().uuid().nullable().optional(),
});

export const emptyToolArgsSchema = z.object({}).passthrough();

export type DoctorLoadArgs = z.infer<typeof doctorLoadArgsSchema>;
