import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { getDataLookups } from '@/lib/supabase/queries/data';
import {
  constraintFormFromRow,
  type ConstraintFormValues,
} from '@/lib/constraints/schemas';
import type { DataLookups } from '@/lib/data/options';
import type { Database } from '@/types/database';
import type { Locale } from '@/i18n/routing';

type ConstraintRow = Database['public']['Tables']['constraints']['Row'];

export interface SessionOption {
  id: string;
  label: string;
  kind: string;
}

export interface ConstraintEditorData {
  constraints: Array<{ row: ConstraintRow; form: ConstraintFormValues }>;
  /** Rows whose type is not supported by the editor; shown as raw read-only rows. */
  unsupported: ConstraintRow[];
  lookups: DataLookups;
  sessions: SessionOption[];
}

export type ConstraintEditorResult =
  | { status: 'ok'; data: ConstraintEditorData }
  | { status: 'error' };

function localizedName(
  locale: Locale,
  name: string | null | undefined,
  nameAr: string | null | undefined,
): string {
  if (locale === 'ar' && nameAr) return nameAr;
  return name ?? '';
}

export async function getConstraintEditorData(
  organizationId: string,
  locale: Locale,
): Promise<ConstraintEditorResult> {
  const supabase = await createClient();

  const [constraintResult, lookups, sessionResult] = await Promise.all([
    supabase
      .from('constraints')
      .select('*')
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: true }),
    getDataLookups(organizationId),
    supabase
      .from('sessions')
      .select('id, course_id, kind, duration_periods')
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: true })
      .limit(2000),
  ]);

  if (constraintResult.error || sessionResult.error) return { status: 'error' };

  const sessionRows = sessionResult.data ?? [];
  const courseIds = [...new Set(sessionRows.map((session) => session.course_id))];
  const courseNames = new Map<string, { code: string; name: string; nameAr: string | null }>();
  if (courseIds.length > 0) {
    const { data: courses, error: courseError } = await supabase
      .from('courses')
      .select('id, code, name, name_ar')
      .eq('organization_id', organizationId)
      .in('id', courseIds);
    if (courseError) return { status: 'error' };
    for (const course of courses ?? []) {
      courseNames.set(course.id, { code: course.code, name: course.name, nameAr: course.name_ar });
    }
  }

  const constraints: ConstraintEditorData['constraints'] = [];
  const unsupported: ConstraintRow[] = [];
  for (const row of constraintResult.data ?? []) {
    const form = constraintFormFromRow(row);
    if (form) constraints.push({ row, form });
    else unsupported.push(row);
  }

  return {
    status: 'ok',
    data: {
      constraints,
      unsupported,
      lookups,
      sessions: sessionRows.map((session) => {
        const course = courseNames.get(session.course_id);
        const label = course
          ? `${course.code} · ${localizedName(locale, course.name, course.nameAr)}`
          : session.id;
        return { id: session.id, label, kind: session.kind };
      }),
    },
  };
}
