import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { getEntityDefinition } from '@/lib/data/entities';
import { rowToFormValues } from '@/lib/data/mappers';
import {
  buildLookupMaps,
  localizedName,
  lookupOptionLabel,
  type DataLookups,
  type DataTranslate,
  type LookupItem,
} from '@/lib/data/options';
import type { ImportLookups } from '@/lib/data/import-normalize';
import type {
  DataCell,
  DataEntity,
  DataListParams,
  DataListResult,
  DataRow,
} from '@/lib/data/types';
import type { Locale } from '@/i18n/routing';

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function orPattern(query: string): string {
  return `%${escapeLike(query.replace(/[,()]/g, ' '))}%`;
}

function textCell(value: string | null | undefined, dir?: 'ltr' | 'rtl', muted = false): DataCell {
  return { kind: 'text', value: value ?? '', dir, muted };
}

function availabilitySlot(
  row: Record<string, unknown>,
  t: DataTranslate,
): string {
  const weekday = typeof row['weekday'] === 'number' ? row['weekday'] : null;
  const date = typeof row['specific_date'] === 'string' ? row['specific_date'] : null;
  const start = typeof row['period_start'] === 'number' ? row['period_start'] : null;
  const end = typeof row['period_end'] === 'number' ? row['period_end'] : null;
  const dayLabel = weekday !== null ? t(`options.weekday.${weekday}`) : date ?? '';

  if (start !== null && end !== null) {
    return date && weekday === null
      ? t('values.datePeriods', { date, start, end })
      : t('values.dayPeriods', { day: dayLabel, start, end });
  }

  return dayLabel || t('values.wholeDay');
}

export async function getDataLookups(organizationId: string): Promise<DataLookups> {
  const supabase = await createClient();

  const [buildings, rooms, doctors, groups, courses, students] = await Promise.all([
    supabase.from('buildings').select('id, code, name, name_ar').eq('organization_id', organizationId).order('code'),
    supabase.from('rooms').select('id, code, name, name_ar, building_id').eq('organization_id', organizationId).order('code'),
    supabase.from('doctors').select('id, full_name, full_name_ar, email').eq('organization_id', organizationId).order('full_name'),
    supabase.from('student_groups').select('id, code, name, name_ar').eq('organization_id', organizationId).order('code'),
    supabase.from('courses').select('id, code, name, name_ar').eq('organization_id', organizationId).order('code'),
    supabase.from('students').select('id, full_name, student_number, group_id').eq('organization_id', organizationId).order('student_number'),
  ]);

  const departments = new Set<string>();

  const [doctorDepts, courseDepts, groupDepts] = await Promise.all([
    supabase.from('doctors').select('department').eq('organization_id', organizationId).not('department', 'is', null),
    supabase.from('courses').select('department').eq('organization_id', organizationId).not('department', 'is', null),
    supabase.from('student_groups').select('department').eq('organization_id', organizationId).not('department', 'is', null),
  ]);

  for (const result of [doctorDepts, courseDepts, groupDepts]) {
    for (const row of result.data ?? []) {
      const value = (row as { department: string | null }).department;
      if (value) departments.add(value);
    }
  }

  const toItem = (
    row: Record<string, unknown>,
    nameKey: string,
    nameArKey: string,
  ): LookupItem => ({
    id: String(row['id']),
    code: typeof row['code'] === 'string' ? row['code'] : '',
    name: typeof row[nameKey] === 'string' ? row[nameKey] : '',
    nameAr: typeof row[nameArKey] === 'string' ? (row[nameArKey] as string) : null,
    email: typeof row['email'] === 'string' ? (row['email'] as string) : null,
    studentNumber: typeof row['student_number'] === 'string' ? (row['student_number'] as string) : null,
    groupId: typeof row['group_id'] === 'string' ? (row['group_id'] as string) : null,
    buildingId: typeof row['building_id'] === 'string' ? (row['building_id'] as string) : null,
  });

  return {
    buildings: (buildings.data ?? []).map((r) => toItem(r as Record<string, unknown>, 'name', 'name_ar')),
    rooms: (rooms.data ?? []).map((r) => toItem(r as Record<string, unknown>, 'name', 'name_ar')),
    doctors: (doctors.data ?? []).map((r) => toItem(r as Record<string, unknown>, 'full_name', 'full_name_ar')),
    groups: (groups.data ?? []).map((r) => toItem(r as Record<string, unknown>, 'name', 'name_ar')),
    courses: (courses.data ?? []).map((r) => toItem(r as Record<string, unknown>, 'name', 'name_ar')),
    students: (students.data ?? []).map((r) => toItem(r as Record<string, unknown>, 'full_name', 'full_name_ar')),
    departments: [...departments].sort((a, b) => a.localeCompare(b)),
  };
}

export async function getEntityCounts(
  organizationId: string,
  entities: DataEntity[],
): Promise<Record<string, number>> {
  const supabase = await createClient();
  const results = await Promise.all(
    entities.map((entity) =>
      supabase.from(entity).select('*', { count: 'exact', head: true }).eq('organization_id', organizationId),
    ),
  );

  const counts: Record<string, number> = {};
  entities.forEach((entity, index) => {
    counts[entity] = results[index]?.count ?? 0;
  });
  return counts;
}

export async function getImportLookups(
  organizationId: string,
  lookups: DataLookups,
): Promise<ImportLookups> {
  const supabase = await createClient();

  const byCode = (items: LookupItem[]) =>
    new Map(items.map((item) => [item.code.toLowerCase(), item.id]));
  const existingKeys = new Set<string>();

  for (const item of [...lookups.buildings, ...lookups.rooms, ...lookups.courses, ...lookups.groups]) {
    if (item.code) existingKeys.add(item.code.toLowerCase());
  }
  for (const item of lookups.students) {
    if (item.studentNumber) existingKeys.add(item.studentNumber.toLowerCase());
  }

  const { data: enrollmentRows } = await supabase
    .from('enrollments')
    .select('course_id, student_id, group_id')
    .eq('organization_id', organizationId);

  const enrollmentKeys = new Set<string>();
  for (const row of enrollmentRows ?? []) {
    const target = row.group_id ?? row.student_id;
    if (target) enrollmentKeys.add(`${row.course_id}:${target}`);
  }

  return {
    buildingsByCode: byCode(lookups.buildings),
    roomsByCode: byCode(lookups.rooms),
    coursesByCode: byCode(lookups.courses),
    groupsByCode: byCode(lookups.groups),
    studentsByNumber: new Map(
      lookups.students
        .filter((s) => s.studentNumber)
        .map((s) => [(s.studentNumber as string).toLowerCase(), s.id]),
    ),
    doctorsByEmail: new Map(
      lookups.doctors
        .filter((d) => d.email)
        .map((d) => [(d.email as string).toLowerCase(), d.id]),
    ),
    existingKeys,
    enrollmentKeys,
  };
}

function buildCells(
  entity: DataEntity,
  row: Record<string, unknown>,
  lookups: DataLookups,
  maps: ReturnType<typeof buildLookupMaps>,
  locale: Locale,
  t: DataTranslate,
  extras: { roomCounts: Map<string, number>; sessionGroups: Map<string, string[]> },
): Record<string, DataCell> {
  const str = (key: string): string | null =>
    typeof row[key] === 'string' ? (row[key] as string) : null;
  const num = (key: string): number | null =>
    typeof row[key] === 'number' ? (row[key] as number) : null;
  const bool = (key: string): boolean => row[key] === true;
  const labelOf = (item: LookupItem | undefined): string =>
    item ? lookupOptionLabel(item, locale) : t('values.unassigned');
  const localized = (name: string | null, nameAr: string | null): string =>
    locale === 'ar' && nameAr ? nameAr : name ?? '';

  switch (entity) {
    case 'buildings':
      return {
        code: textCell(str('code'), 'ltr'),
        name: textCell(localized(str('name'), str('name_ar'))),
        campus: textCell(str('campus'), undefined, true),
        rooms: textCell(String(extras.roomCounts.get(String(row['id'])) ?? 0)),
      };
    case 'rooms': {
      const building = str('building_id') ? maps.buildings.get(str('building_id') as string) : undefined;
      return {
        code: textCell(str('code'), 'ltr'),
        name: textCell(localized(str('name'), str('name_ar'))),
        building: textCell(building ? labelOf(building) : t('values.unassigned'), undefined, !building),
        capacity: textCell(String(num('capacity') ?? '')),
        type: { kind: 'badge', value: t(`options.roomType.${str('type') ?? 'hall'}`), tone: 'secondary' },
        active: { kind: 'boolean', value: bool('active') },
      };
    }
    case 'doctors':
      return {
        full_name: textCell(localized(str('full_name'), str('full_name_ar'))),
        department: textCell(str('department'), undefined, true),
        email: textCell(str('email'), 'ltr', true),
        max_sessions_per_day: textCell(String(num('max_sessions_per_day') ?? '')),
        active: { kind: 'boolean', value: bool('active') },
      };
    case 'student_groups':
      return {
        code: textCell(str('code'), 'ltr'),
        name: textCell(localized(str('name'), str('name_ar'))),
        level: { kind: 'badge', value: t('options.levelValue', { level: num('level') ?? 0 }), tone: 'outline' },
        size: textCell(String(num('size') ?? '')),
        department: textCell(str('department'), undefined, true),
      };
    case 'students': {
      const group = str('group_id') ? maps.groups.get(str('group_id') as string) : undefined;
      return {
        student_number: textCell(str('student_number'), 'ltr'),
        full_name: textCell(str('full_name')),
        group: textCell(group ? labelOf(group) : t('values.unassigned'), undefined, !group),
        email: textCell(str('email'), 'ltr', true),
      };
    }
    case 'courses':
      return {
        code: textCell(str('code'), 'ltr'),
        name: textCell(localized(str('name'), str('name_ar'))),
        type: { kind: 'badge', value: t(`options.courseType.${str('type') ?? 'lecture'}`), tone: 'secondary' },
        hours: textCell(String(num('hours') ?? '')),
        level: textCell(num('level') !== null ? t('options.levelValue', { level: num('level') as number }) : '—', undefined, num('level') === null),
        requires_lab: { kind: 'boolean', value: bool('requires_lab') },
      };
    case 'sessions': {
      const course = maps.courses.get(str('course_id') ?? '');
      const doctor = str('doctor_id') ? maps.doctors.get(str('doctor_id') as string) : undefined;
      const groupIds = extras.sessionGroups.get(String(row['id'])) ?? [];
      const groupLabels = groupIds
        .map((id) => maps.groups.get(id))
        .filter((g): g is LookupItem => Boolean(g))
        .map((g) => lookupOptionLabel(g, locale));
      const fixedDay = num('fixed_day');
      const fixedPeriod = num('fixed_period');
      return {
        course: textCell(course ? labelOf(course) : '—'),
        doctor: textCell(doctor ? labelOf(doctor) : t('values.unassigned'), undefined, !doctor),
        groups: { kind: 'list', values: groupLabels },
        kind: { kind: 'badge', value: t(`options.sessionKind.${str('kind') ?? 'lecture'}`), tone: 'secondary' },
        slot: textCell(
          fixedDay !== null && fixedPeriod !== null
            ? t('values.fixedSlot', { day: t(`options.weekday.${fixedDay}`), period: fixedPeriod })
            : t('values.flexibleSlot'),
          undefined,
          fixedDay === null,
        ),
        locked: bool('locked')
          ? { kind: 'badge', value: t('values.locked'), tone: 'warning' }
          : { kind: 'badge', value: t('values.unlocked'), tone: 'outline' },
      };
    }
    case 'enrollments': {
      const course = maps.courses.get(str('course_id') ?? '');
      const group = str('group_id') ? maps.groups.get(str('group_id') as string) : undefined;
      const student = str('student_id') ? maps.students.get(str('student_id') as string) : undefined;
      const target = group
        ? t('values.groupTarget', { name: labelOf(group) })
        : student
          ? t('values.studentTarget', { name: localizedName(student, locale) })
          : '—';
      return {
        course: textCell(course ? labelOf(course) : '—'),
        target: textCell(target),
        created_at: str('created_at') ? { kind: 'date', value: str('created_at') as string } : textCell('—'),
      };
    }
    case 'doctor_unavailability': {
      const doctor = maps.doctors.get(str('doctor_id') ?? '');
      return {
        doctor: textCell(doctor ? labelOf(doctor) : '—'),
        slot: textCell(availabilitySlot(row, t)),
        reason: textCell(str('reason'), undefined, true),
      };
    }
    case 'room_unavailability': {
      const room = maps.rooms.get(str('room_id') ?? '');
      return {
        room: textCell(room ? labelOf(room) : '—'),
        slot: textCell(availabilitySlot(row, t)),
        reason: textCell(str('reason'), undefined, true),
      };
    }
  }
}

export async function listEntityRows(
  params: DataListParams,
  lookups: DataLookups,
  locale: Locale,
  t: DataTranslate,
  entity: DataEntity,
): Promise<DataListResult> {
  const supabase = await createClient();
  const definition = getEntityDefinition(entity);
  const queryText = params.query.trim();
  const pattern = orPattern(queryText);

  let builder = supabase
    .from(entity)
    .select('*', { count: 'exact' })
    .eq('organization_id', params.organizationId)
    .order(definition.orderBy.column, { ascending: definition.orderBy.ascending });

  if (queryText) {
    const conditions: string[] = definition.searchColumns.map(
      (column) => `${column}.ilike.${pattern}`,
    );

    for (const relation of definition.searchRelations) {
      const { data } = await supabase
        .from(relation.table)
        .select('id')
        .eq('organization_id', params.organizationId)
        .or(relation.columns.map((c) => `${c}.ilike.${pattern}`).join(','))
        .limit(500);

      const ids = (data ?? []).map((r) => (r as { id: string }).id);
      if (ids.length > 0) {
        conditions.push(`${relation.foreignKey}.in.(${ids.join(',')})`);
      }
    }

    if (conditions.length > 0) {
      builder = builder.or(conditions.join(','));
    }
  }

  for (const filter of definition.filters) {
    const raw = params.filters[filter.key];
    if (!raw) continue;

    if (filter.options.kind === 'static' && filter.options.set === 'boolean') {
      builder = builder.eq(filter.key, raw === 'true');
    } else if (
      filter.options.kind === 'static' &&
      (filter.options.set === 'level' || filter.options.set === 'weekday')
    ) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) builder = builder.eq(filter.key, parsed);
    } else {
      builder = builder.eq(filter.key, raw);
    }
  }

  const from = (params.page - 1) * params.pageSize;
  const { data, count, error } = await builder.range(from, from + params.pageSize - 1);

  if (error) {
    return { status: 'error' };
  }

  const rawRows = (data ?? []) as unknown as Record<string, unknown>[];
  const pageIds = rawRows.map((r) => String(r['id']));

  const roomCounts = new Map<string, number>();
  const sessionGroups = new Map<string, string[]>();

  if (entity === 'buildings' && pageIds.length > 0) {
    const { data: roomRows } = await supabase
      .from('rooms')
      .select('building_id')
      .in('building_id', pageIds);
    for (const r of roomRows ?? []) {
      const bid = (r as { building_id: string | null }).building_id;
      if (bid) roomCounts.set(bid, (roomCounts.get(bid) ?? 0) + 1);
    }
  }

  if (entity === 'sessions' && pageIds.length > 0) {
    const { data: joinRows } = await supabase
      .from('session_groups')
      .select('session_id, group_id')
      .in('session_id', pageIds);
    for (const r of joinRows ?? []) {
      const row = r as { session_id: string; group_id: string };
      const list = sessionGroups.get(row.session_id) ?? [];
      list.push(row.group_id);
      sessionGroups.set(row.session_id, list);
    }
  }

  const maps = buildLookupMaps(lookups);
  void lookups;

  const rows: DataRow[] = rawRows.map((row) => {
    const withGroups = { ...row, group_ids: sessionGroups.get(String(row['id'])) ?? [] };
    return {
      id: String(row['id']),
      values: rowToFormValues(entity, withGroups),
      cells: buildCells(entity, row, lookups, maps, locale, t, { roomCounts, sessionGroups }),
    };
  });

  return { status: 'ok', rows, total: count ?? rows.length };
}
