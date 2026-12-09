import type { Locale } from '@/i18n/routing';
import type {
  DataEntity,
  OptionSource,
  SelectOption,
  StaticOptionSet,
} from '@/lib/data/types';

export type LookupItem = {
  id: string;
  code: string;
  name: string;
  nameAr: string | null;
  email: string | null;
  studentNumber: string | null;
  groupId: string | null;
  buildingId: string | null;
};

export type DataLookups = {
  buildings: LookupItem[];
  rooms: LookupItem[];
  doctors: LookupItem[];
  groups: LookupItem[];
  courses: LookupItem[];
  students: LookupItem[];
  departments: string[];
};

export const emptyLookups: DataLookups = {
  buildings: [],
  rooms: [],
  doctors: [],
  groups: [],
  courses: [],
  students: [],
  departments: [],
};

export function localizedName(item: LookupItem, locale: Locale): string {
  return locale === 'ar' && item.nameAr ? item.nameAr : item.name;
}

export function lookupOptionLabel(item: LookupItem, locale: Locale): string {
  const name = localizedName(item, locale);
  return item.code ? `${item.code} — ${name}` : name;
}

export function buildLookupMaps(lookups: DataLookups): {
  buildings: Map<string, LookupItem>;
  rooms: Map<string, LookupItem>;
  doctors: Map<string, LookupItem>;
  groups: Map<string, LookupItem>;
  courses: Map<string, LookupItem>;
  students: Map<string, LookupItem>;
} {
  const toMap = (items: LookupItem[]) => new Map(items.map((item) => [item.id, item]));

  return {
    buildings: toMap(lookups.buildings),
    rooms: toMap(lookups.rooms),
    doctors: toMap(lookups.doctors),
    groups: toMap(lookups.groups),
    courses: toMap(lookups.courses),
    students: toMap(lookups.students),
  };
}

export function lookupItemsForSource(
  source: OptionSource,
  lookups: DataLookups,
): LookupItem[] {
  if (source.kind === 'static') {
    return [];
  }

  switch (source.set) {
    case 'buildings':
      return lookups.buildings;
    case 'rooms':
      return lookups.rooms;
    case 'doctors':
      return lookups.doctors;
    case 'groups':
      return lookups.groups;
    case 'students':
      return lookups.students;
    case 'courses':
      return lookups.courses;
    case 'departments':
      return lookups.departments.map((department) => ({
        id: department,
        code: '',
        name: department,
        nameAr: null,
        email: null,
        studentNumber: null,
        groupId: null,
        buildingId: null,
      }));
  }
}

export function staticOptionValues(set: StaticOptionSet): string[] {
  switch (set) {
    case 'roomType':
      return ['hall', 'lab', 'seminar', 'online'];
    case 'courseType':
      return ['lecture', 'lab', 'seminar'];
    case 'sessionKind':
      return ['lecture', 'lab', 'section', 'exam'];
    case 'weekday':
      return ['0', '1', '2', '3', '4', '5', '6'];
    case 'boolean':
      return ['true', 'false'];
    case 'level':
      return ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
  }
}

export type DataTranslate = (
  key: string,
  values?: Record<string, string | number>,
) => string;

export function staticOptionLabel(
  set: StaticOptionSet,
  value: string,
  t: DataTranslate,
): string {
  switch (set) {
    case 'roomType':
      return t(`options.roomType.${value}`);
    case 'courseType':
      return t(`options.courseType.${value}`);
    case 'sessionKind':
      return t(`options.sessionKind.${value}`);
    case 'weekday':
      return t(`options.weekday.${value}`);
    case 'level':
      return t('options.levelValue', { level: Number(value) });
    case 'boolean':
      return value === 'true' ? t('values.yes') : t('values.no');
  }
}

export function buildSelectOptions(
  source: OptionSource,
  lookups: DataLookups,
  locale: Locale,
  t: DataTranslate,
): SelectOption[] {
  if (source.kind === 'static') {
    return staticOptionValues(source.set).map((value) => {
      if (source.set === 'weekday') {
        return {
          value,
          label: t(`options.weekday.${value}`),
        };
      }

      return {
        value,
        label: staticOptionLabel(source.set, value, t),
      };
    });
  }

  return lookupItemsForSource(source, lookups).map((item) => {
    if (source.set === 'departments') {
      return { value: item.name, label: item.name };
    }

    if (source.set === 'students') {
      return {
        value: item.id,
        label: item.studentNumber
          ? `${item.studentNumber} — ${localizedName(item, locale)}`
          : localizedName(item, locale),
      };
    }

    return {
      value: item.id,
      label: lookupOptionLabel(item, locale),
    };
  });
}

export const dataEntityIconNames: Record<DataEntity, string> = {
  buildings: 'Building2',
  rooms: 'DoorOpen',
  doctors: 'Stethoscope',
  student_groups: 'UsersRound',
  students: 'Users',
  courses: 'BookOpen',
  sessions: 'CalendarClock',
  enrollments: 'ClipboardList',
  doctor_unavailability: 'CalendarX2',
  room_unavailability: 'CalendarOff',
};
