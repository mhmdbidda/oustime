/**
 * Prompt builders and response resolvers for the AI features (pure).
 *
 * AI output is never trusted as-is: natural-language proposals are
 * resolved against the workspace catalog and re-validated with the
 * existing constraint editor schema (`constraintFormSchema`), so a
 * proposal can only be saved when it is a fully valid constraint form.
 * Engine explanations are compacted to labeled facts (student ids are
 * replaced by counts) before they are narrated.
 */
import {
  constraintFormSchema,
  defaultConstraintFormValues,
  type ConstraintFormValues,
} from '@/lib/constraints/schemas';
import {
  feasibleAlternatives,
  slotLabelFrom,
  summarizeBlockedSlots,
  type ExplainPanelData,
} from '@/lib/schedule/explain';
import type { NlConstraintProposal } from './schemas';
import type { AiLocale } from './schemas';

export interface AiCatalogEntry {
  id: string;
  /** Localized display label (built server-side for the user's locale). */
  label: string;
  /** Searchable names/codes for hint resolution. */
  searchTerms: string[];
}

export interface AiTargetCatalog {
  doctors: AiCatalogEntry[];
  groups: AiCatalogEntry[];
  courses: AiCatalogEntry[];
  rooms: AiCatalogEntry[];
  /** Students carry only an opaque id and group link — never names or numbers. */
  students: Array<{ id: string; groupId: string | null }>;
  sessions: AiCatalogEntry[];
  periodsPerDay: number;
}

export interface ResolvedConstraintPreview {
  proposal: NlConstraintProposal;
  /** Validated editor form, or null when the proposal cannot be saved yet. */
  form: ConstraintFormValues | null;
  valid: boolean;
  fieldErrors: Record<string, string>;
  targetId: string | null;
  targetLabel: string | null;
}

function normalizeHint(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^(dr|prof|doctor|دكتور|د\.|أ\.د)\.?\s+/i, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function catalogForScope(
  catalog: AiTargetCatalog,
  scope: NlConstraintProposal['scope'],
): AiCatalogEntry[] {
  switch (scope) {
    case 'doctor':
      return catalog.doctors;
    case 'group':
      return catalog.groups;
    case 'course':
      return catalog.courses;
    case 'room':
      return catalog.rooms;
    case 'session':
      return catalog.sessions;
    case 'student':
      return catalog.students.map((student) => ({
        id: student.id,
        label: student.id,
        searchTerms: [student.id],
      }));
    case 'organization':
      return [];
  }
}

/** Resolve a model target hint/id to a catalog entry id, or null. */
export function resolveTargetId(
  proposal: NlConstraintProposal,
  catalog: AiTargetCatalog,
): string | null {
  const entries = catalogForScope(catalog, proposal.scope);
  if (entries.length === 0) return null;

  const targetId = proposal.targetId?.trim();
  if (targetId && entries.some((entry) => entry.id === targetId)) return targetId;

  const hint = proposal.targetHint ? normalizeHint(proposal.targetHint) : '';
  if (!hint) return null;

  const exact = entries.find(
    (entry) =>
      normalizeHint(entry.id) === hint ||
      entry.searchTerms.some((term) => normalizeHint(term) === hint),
  );
  if (exact) return exact.id;

  const contains = entries.filter(
    (entry) =>
      hint.length >= 3 &&
      entry.searchTerms.some((term) => {
        const normalized = normalizeHint(term);
        return normalized.length >= 3 && (hint.includes(normalized) || normalized.includes(hint));
      }),
  );
  return contains.length === 1 ? (contains[0]?.id ?? null) : null;
}

export function targetLabelFor(
  scope: NlConstraintProposal['scope'],
  targetId: string | null,
  catalog: AiTargetCatalog,
): string | null {
  if (!targetId) return null;
  return catalogForScope(catalog, scope).find((entry) => entry.id === targetId)?.label ?? null;
}

/**
 * Resolve one model proposal into a validated constraint-editor form.
 * Unresolved targets and schema violations are reported per field; the
 * proposal is only `valid` when the existing editor schema accepts it.
 */
export function resolveConstraintProposal(
  proposal: NlConstraintProposal,
  catalog: AiTargetCatalog,
): ResolvedConstraintPreview {
  const targetId = resolveTargetId(proposal, catalog);
  const base = defaultConstraintFormValues();
  const form: ConstraintFormValues = {
    ...base,
    id: null,
    name: proposal.name,
    type: proposal.type,
    nature: proposal.nature,
    weight: proposal.weight ?? 1,
    scope: proposal.scope,
    targetId,
    active: true,
    day: proposal.day ?? null,
    periodStart: proposal.periodStart ?? null,
    periodEnd: proposal.periodEnd ?? null,
    days: proposal.days ?? [],
    maxSessions: proposal.maxSessions ?? null,
    maxHours: proposal.maxHours ?? null,
    maxConsecutive: proposal.maxConsecutive ?? null,
    periodAfter: proposal.periodAfter ?? null,
    maxExams: proposal.maxExams ?? null,
    minGapSlots: proposal.minGapSlots ?? null,
    roomType: proposal.roomType ?? null,
  };

  const fieldErrors: Record<string, string> = {};
  if (proposal.scope !== 'organization' && form.targetId === null) {
    // Mirrors the editor schema: room_type_required only needs a target
    // at course/session scope.
    const needsTarget =
      proposal.type !== 'room_type_required' ||
      proposal.scope === 'course' ||
      proposal.scope === 'session';
    if (needsTarget) fieldErrors['targetId'] = 'unresolvedTarget';
  }

  const parsed = constraintFormSchema.safeParse(form);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = issue.path[0];
      if (typeof field === 'string' && !fieldErrors[field]) {
        fieldErrors[field] = issue.message;
      }
    }
  }

  const valid = parsed.success && Object.keys(fieldErrors).length === 0;
  return {
    proposal,
    form: valid ? form : null,
    valid,
    fieldErrors,
    targetId,
    targetLabel: targetLabelFor(proposal.scope, targetId, catalog),
  };
}

export function buildNlConstraintPrompt(args: {
  text: string;
  locale: AiLocale;
  catalog: AiTargetCatalog;
}): { systemInstruction: string; prompt: string } {
  const languageName = args.locale === 'ar' ? 'Arabic' : 'English';
  const catalogSummary = {
    periodsPerDay: args.catalog.periodsPerDay,
    doctors: args.catalog.doctors.map((entry) => ({ id: entry.id, label: entry.label })),
    groups: args.catalog.groups.map((entry) => ({ id: entry.id, label: entry.label })),
    courses: args.catalog.courses.map((entry) => ({ id: entry.id, label: entry.label })),
    rooms: args.catalog.rooms.map((entry) => ({ id: entry.id, label: entry.label })),
    sessions: args.catalog.sessions
      .slice(0, 200)
      .map((entry) => ({ id: entry.id, label: entry.label })),
    studentCount: args.catalog.students.length,
  };
  return {
    systemInstruction:
      'You convert a scheduling rule written in Arabic or English into structured constraints for a university timetable engine. Reply with JSON only. Never invent ids: copy targetId only when it appears exactly in the catalog; otherwise set targetId to null and put the mentioned name or code in targetHint.',
    prompt: [
      `Convert this rule into constraints. Write "summary" and each proposal "name" in ${languageName}.`,
      'Weekdays are numbers: 0=Sunday, 1=Monday, 2=Tuesday, 3=Wednesday, 4=Thursday, 5=Friday, 6=Saturday. Periods are 0-based within the day.',
      `"Can't teach on Sunday" => type doctor_unavailable, nature hard, scope doctor, day 0, periodStart and periodEnd null. "Monday mornings" => doctor_unavailable with day 1, periodStart 0, periodEnd = ceil(periodsPerDay/2)-1 (the first half of the day).`,
      'Use null for every field that does not apply. Types: doctor_unavailable, room_unavailable, max_sessions_per_day, max_hours_per_day, max_consecutive_periods, preferred_days, avoid_late_slots, exam_max_per_day, exam_min_gap_slots, room_type_required. Scopes: organization, doctor, group, student, course, session, room.',
      'Reply with exactly this JSON shape: {"summary": string, "proposals": [{"name": string, "type": string, "nature": "hard"|"soft", "weight": number, "scope": string, "targetId": string|null, "targetHint": string|null, "day": number|null, "periodStart": number|null, "periodEnd": number|null, "days": number[], "maxSessions": number|null, "maxHours": number|null, "maxConsecutive": number|null, "periodAfter": number|null, "maxExams": number|null, "minGapSlots": number|null, "roomType": string|null}]}',
      `Catalog (ids and labels only): ${JSON.stringify(catalogSummary)}`,
      `User rule: ${args.text}`,
    ].join('\n'),
  };
}

/** Compact, privacy-safe facts from an engine explanation for narration. */
export function buildCompactExplanation(data: ExplainPanelData): Record<string, unknown> {
  const summary = summarizeBlockedSlots(data);
  const slotText = (slot: { day: number; period: number }): string =>
    slotLabelFrom(data.dayLabels, data.periodLabels, {
      slotIndex: 0,
      day: slot.day,
      period: slot.period,
    });

  const neighbors = data.conflictingNeighbors.slice(0, 10).map((neighbor) => ({
    label: data.labels.sessions[neighbor.sessionId] ?? neighbor.sessionId,
    slot: neighbor.neighborSlot ? slotText(neighbor.neighborSlot) : null,
    overlapsChosen: neighbor.overlapsChosen,
    reasons: neighbor.reasons.map((reason) => ({
      kind: reason.kind,
      ...(reason.doctorId
        ? { doctor: data.labels.doctors[reason.doctorId] ?? reason.doctorId }
        : {}),
      ...(reason.groupIds && reason.groupIds.length > 0
        ? { groups: reason.groupIds.map((id) => data.labels.groups[id] ?? id) }
        : {}),
      ...(reason.studentIds && reason.studentIds.length > 0
        ? { sharedStudentsCount: reason.studentIds.length }
        : {}),
    })),
  }));

  return {
    sessionLabel: data.sessionLabel,
    scheduled: data.scheduled,
    chosenSlot: data.chosenSlot ? slotText(data.chosenSlot) : null,
    unscheduledReasons: [...data.unscheduledReasons],
    summary: {
      blockedSlots: summary.totalBlocked,
      feasibleAlternatives: summary.feasibleCount,
      constraintHits: data.constraintHits.length,
      conflictingNeighbors: data.conflictingNeighbors.length,
    },
    blockedByCode: summary.byCode,
    neighbors,
    hits: data.constraintHits.slice(0, 8).map((hit) => ({
      code: hit.code,
      nature: hit.nature,
      penalty: Math.round(hit.penalty * 100) / 100,
    })),
    feasibleAlternatives: feasibleAlternatives(data)
      .slice(0, 5)
      .map((alternative) => ({
        slot: slotText(alternative.slot),
        estimatedCost: Math.round(alternative.estimatedPenalty * 100) / 100,
      })),
    room: data.room
      ? {
          assigned: data.room.roomId
            ? (data.labels.rooms[data.room.roomId] ?? data.room.roomId)
            : null,
          eligibleCount: data.room.eligibleRoomIds.length,
          rejectedCount: data.room.rejectedRooms.length,
        }
      : null,
  };
}

export function buildExplainPrompt(args: { compact: Record<string, unknown>; locale: AiLocale }): {
  systemInstruction: string;
  prompt: string;
} {
  const languageName = args.locale === 'ar' ? 'Arabic' : 'English';
  return {
    systemInstruction:
      'You explain a timetable engine decision in short plain language for a non-technical scheduler. Use only the facts provided; never invent reasons, slots, or people. Reply with JSON only.',
    prompt: [
      `Write a short explanation in ${languageName}: a title, a 2-4 sentence summary, and up to 5 bullets.`,
      'Reply with exactly: {"title": string, "summary": string, "bullets": string[]}',
      `Engine facts: ${JSON.stringify(args.compact)}`,
    ].join('\n'),
  };
}

export interface AdvisorCandidateForAi {
  id: string;
  kind: string;
  description: string;
  scoreDelta: number;
  hardDelta: number;
}

export function buildAdvisorPrompt(args: {
  sessionLabel: string;
  locale: AiLocale;
  candidates: AdvisorCandidateForAi[];
}): { systemInstruction: string; prompt: string } {
  const languageName = args.locale === 'ar' ? 'Arabic' : 'English';
  return {
    systemInstruction:
      'You rank pre-validated timetable fixes by impact and explain each in one plain sentence. You may only rank the candidate ids given; never invent new placements. Reply with JSON only.',
    prompt: [
      `Rank these fixes for the unscheduled session "${args.sessionLabel}" by impact. Write each reason in ${languageName}.`,
      'Candidates (scoreDelta/hardDelta are computed by the scheduling engine; lower is better):',
      JSON.stringify(args.candidates),
      'Reply with exactly: {"suggestions": [{"candidateId": string, "reason": string, "impact": "high"|"medium"|"low"}]}',
    ].join('\n'),
  };
}

export function buildImportCleanupPrompt(args: {
  entity: string;
  fields: string[];
  rows: Array<Record<string, string>>;
  locale: AiLocale;
}): { systemInstruction: string; prompt: string } {
  const languageName = args.locale === 'ar' ? 'Arabic' : 'English';
  return {
    systemInstruction:
      'You suggest cleanups for messy spreadsheet rows (inconsistent capitalization or spacing in names, duplicate rows, Arabic/English mismatches such as a Latin name in the Arabic-name field). Suggest values only for the listed fields; never invent references to other records. Reply with JSON only.',
    prompt: [
      `Entity: ${args.entity}. Fields: ${args.fields.join(', ')}.`,
      `For each fix write a short reason in ${languageName}. rowIndex is the zero-based index in the rows array.`,
      'Reply with exactly: {"suggestions": [{"rowIndex": number, "field": string, "suggestedValue": string, "reason": string, "kind": "messy_name"|"duplicate"|"language_mismatch"|"other"}]}',
      `Rows: ${JSON.stringify(args.rows)}`,
    ].join('\n'),
  };
}
