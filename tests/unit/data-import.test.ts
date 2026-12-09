import { describe, expect, it } from 'vitest';
import { entityDefinitions } from '@/lib/data/entities';
import { importDefinitions } from '@/lib/data/import-fields';
import {
  autoMapHeaders,
  buildMappedRows,
  normalizeDigits,
  normalizeHeader,
  normalizeImportRow,
  parseBoolean,
  parseDateValue,
  parseNumberValue,
  parseWeekday,
  type ImportLookups,
} from '@/lib/data/import-normalize';
import { DATA_ENTITIES } from '@/lib/data/types';
import en from '@/messages/en.json';
import ar from '@/messages/ar.json';

const uuid = 'a0000000-0000-4000-8000-000000000001';
const uuid2 = 'a0000000-0000-4000-8000-000000000002';
const uuid3 = 'a0000000-0000-4000-8000-000000000003';

function lookups(overrides: Partial<ImportLookups> = {}): ImportLookups {
  return {
    buildingsByCode: new Map([['eng', uuid]]),
    roomsByCode: new Map([['main-101', uuid]]),
    coursesByCode: new Map([['cs101', uuid]]),
    groupsByCode: new Map([
      ['l1-a', uuid2],
      ['l1-b', uuid3],
    ]),
    studentsByNumber: new Map([['20260001', uuid2]]),
    doctorsByEmail: new Map([['ahmed@university.edu', uuid2]]),
    existingKeys: new Set(),
    enrollmentKeys: new Set(),
    ...overrides,
  };
}

describe('header normalization and mapping', () => {
  it('normalizes Arabic digits and punctuation', () => {
    expect(normalizeDigits('١٢٣')).toBe('123');
    expect(normalizeHeader('  Building Code ')).toBe('building_code');
    expect(normalizeHeader('رمز المبنى')).toBe('رمز_المبنى');
  });

  it('auto-maps English and Arabic aliases', () => {
    const mapping = autoMapHeaders('rooms', ['Room Code', 'Seats', 'النوع', 'Extra']);
    expect(mapping['code']).toBe('Room Code');
    expect(mapping['capacity']).toBe('Seats');
    expect(mapping['type']).toBe('النوع');
  });

  it('builds mapped rows from source rows', () => {
    const mapped = buildMappedRows(
      [{ seats: '40', ignored: 'x' }],
      { capacity: 'seats' },
      'rooms',
    );
    expect(mapped[0]).toEqual({ capacity: '40' });
  });

  it('defines import fields for every entity', () => {
    for (const entity of DATA_ENTITIES) {
      expect(importDefinitions[entity].length).toBeGreaterThan(0);
      expect(entityDefinitions[entity].fields.length).toBeGreaterThan(0);
    }
  });
});

describe('scalar parsing', () => {
  it('parses booleans in both languages', () => {
    expect(parseBoolean('yes')).toBe(true);
    expect(parseBoolean('نعم')).toBe(true);
    expect(parseBoolean('FALSE')).toBe(false);
    expect(parseBoolean('لا')).toBe(false);
    expect(parseBoolean('maybe')).toBeUndefined();
  });

  it('parses Arabic-Indic numbers', () => {
    expect(parseNumberValue('١٢٠')).toBe(120);
    expect(parseNumberValue('1,200')).toBe(1200);
    expect(parseNumberValue('abc')).toBeUndefined();
  });

  it('parses weekday names and numbers', () => {
    expect(parseWeekday('Wednesday')).toBe(3);
    expect(parseWeekday('الأربعاء')).toBe(3);
    expect(parseWeekday('2')).toBe(2);
    expect(parseWeekday('Funday')).toBeUndefined();
  });

  it('parses and validates dates', () => {
    expect(parseDateValue('2026-09-16')).toBe('2026-09-16');
    expect(parseDateValue('16/9/2026')).toBe('2026-09-16');
    expect(parseDateValue('2026-02-31')).toBeUndefined();
  });
});

describe('import row normalization', () => {
  it('normalizes a valid room and resolves its building', () => {
    const row = normalizeImportRow(
      'rooms',
      0,
      {
        code: 'ENG-101',
        name: 'Engineering Hall',
        capacity: '120',
        type: 'hall',
        building_code: 'ENG',
        equipment: 'projector,whiteboard',
      },
      lookups(),
      new Set(),
    );

    expect(row.errors).toEqual([]);
    expect(row.values['building_id']).toBe(uuid);
    expect(row.values['equipment']).toEqual(['projector', 'whiteboard']);
    expect(row.values['active']).toBe(true);
  });

  it('reports unknown references and invalid numbers', () => {
    const row = normalizeImportRow(
      'rooms',
      0,
      { code: 'X-1', name: 'Hall', capacity: 'big', building_code: 'NOPE' },
      lookups(),
      new Set(),
    );

    const codes = row.errors.map((error) => error.code);
    expect(codes).toContain('invalidNumber');
    expect(codes).toContain('unknownBuilding');
  });

  it('flags duplicates already in the database and in the file', () => {
    const existing = normalizeImportRow(
      'buildings',
      0,
      { code: 'MAIN', name: 'Main' },
      lookups({ existingKeys: new Set(['main']) }),
      new Set(),
    );
    expect(existing.errors.map((e) => e.code)).toContain('alreadyExists');

    const used = new Set<string>();
    const first = normalizeImportRow(
      'buildings',
      0,
      { code: 'NEW', name: 'New' },
      lookups(),
      used,
    );
    const second = normalizeImportRow(
      'buildings',
      1,
      { code: 'new', name: 'New copy' },
      lookups(),
      used,
    );
    expect(first.errors).toEqual([]);
    expect(second.errors.map((e) => e.code)).toContain('duplicateInFile');
  });

  it('resolves doctor preferred days from names', () => {
    const row = normalizeImportRow(
      'doctors',
      0,
      { full_name: 'Ahmed Al-Qahtani', preferred_days: 'Sunday,Tuesday' },
      lookups(),
      new Set(),
    );

    expect(row.errors).toEqual([]);
    expect(row.values['preferred_days']).toEqual([0, 2]);
  });

  it('resolves session groups and rejects unknown groups', () => {
    const ok = normalizeImportRow(
      'sessions',
      0,
      { course_code: 'CS101', group_codes: 'L1-A;L1-B' },
      lookups(),
      new Set(),
    );
    expect(ok.errors).toEqual([]);
    expect(ok.values['group_ids']).toEqual([uuid2, uuid3]);

    const bad = normalizeImportRow(
      'sessions',
      1,
      { course_code: 'CS101', group_codes: 'L9-Z' },
      lookups(),
      new Set(),
    );
    expect(bad.errors.map((e) => e.code)).toContain('unknownGroup');
  });

  it('enforces exactly one enrollment target', () => {
    const both = normalizeImportRow(
      'enrollments',
      0,
      { course_code: 'CS101', group_code: 'L1-A', student_number: '20260001' },
      lookups(),
      new Set(),
    );
    expect(both.errors.map((e) => e.code)).toContain('exactlyOne');

    const ok = normalizeImportRow(
      'enrollments',
      1,
      { course_code: 'CS101', group_code: 'L1-A' },
      lookups(),
      new Set(),
    );
    expect(ok.errors).toEqual([]);
    expect(ok.values['group_id']).toBe(uuid2);
  });

  it('validates unavailability windows', () => {
    const noWindow = normalizeImportRow(
      'doctor_unavailability',
      0,
      { doctor_email: 'ahmed@university.edu' },
      lookups(),
      new Set(),
    );
    expect(noWindow.errors.map((e) => e.code)).toContain('weeklyOrDate');

    const ok = normalizeImportRow(
      'doctor_unavailability',
      1,
      { doctor_email: 'ahmed@university.edu', weekday: 'Wednesday', period_start: '1', period_end: '2' },
      lookups(),
      new Set(),
    );
    expect(ok.errors).toEqual([]);
    expect(ok.values['weekday']).toBe(3);
  });
});

describe('entity definitions are translated', () => {
  const dictionaries = [
    ['en', en],
    ['ar', ar],
  ] as const;

  function lookup(dict: unknown, path: string): unknown {
    return path.split('.').reduce<unknown>((value, key) => {
      if (value && typeof value === 'object') {
        return (value as Record<string, unknown>)[key];
      }
      return undefined;
    }, dict);
  }

  it('has a translation for every Data key referenced by definitions', () => {
    for (const [localeName, dict] of dictionaries) {
      for (const entity of DATA_ENTITIES) {
        const definition = entityDefinitions[entity];
        const keys = [
          definition.titleKey,
          definition.descriptionKey,
          definition.singularKey,
          definition.searchPlaceholderKey,
          definition.emptyTitleKey,
          definition.deleteDescriptionKey,
          ...definition.columns.map((c) => c.labelKey),
          ...definition.fields.map((f) => f.labelKey),
          ...definition.filters.map((f) => f.labelKey),
        ];

        for (const key of keys) {
          expect(
            typeof lookup(dict, `Data.${key}`),
            `${localeName} Data.${key}`,
          ).toBe('string');
        }
      }
    }
  });
});
