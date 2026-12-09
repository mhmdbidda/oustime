/**
 * Shared, framework-agnostic types for the academic data workspace.
 * Imported by server pages/actions and client components.
 */

export const DATA_ENTITIES = [
  'buildings',
  'rooms',
  'doctors',
  'student_groups',
  'students',
  'courses',
  'sessions',
  'enrollments',
  'doctor_unavailability',
  'room_unavailability',
] as const;

export type DataEntity = (typeof DATA_ENTITIES)[number];

export const AVAILABILITY_ENTITIES = [
  'doctor_unavailability',
  'room_unavailability',
] as const;

export type AvailabilityEntity = (typeof AVAILABILITY_ENTITIES)[number];

export function isDataEntity(value: string): value is DataEntity {
  return (DATA_ENTITIES as readonly string[]).includes(value);
}

export function isAvailabilityEntity(value: DataEntity): value is AvailabilityEntity {
  return (AVAILABILITY_ENTITIES as readonly string[]).includes(value);
}

export type DataFieldValue = string | number | boolean | string[] | number[] | null;

export type RecordValues = Record<string, DataFieldValue>;

export type BadgeTone =
  | 'default'
  | 'secondary'
  | 'destructive'
  | 'success'
  | 'warning'
  | 'outline';

export type DataCell =
  | { kind: 'text'; value: string; dir?: 'ltr' | 'rtl'; muted?: boolean }
  | { kind: 'badge'; value: string; tone?: BadgeTone }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'list'; values: string[] }
  | { kind: 'date'; value: string };

export type DataRow = {
  id: string;
  values: RecordValues;
  cells: Record<string, DataCell>;
};

export type SelectOption = {
  value: string;
  label: string;
};

export type StaticOptionSet =
  | 'roomType'
  | 'courseType'
  | 'sessionKind'
  | 'weekday'
  | 'boolean'
  | 'level';

export type DynamicOptionSet =
  | 'buildings'
  | 'rooms'
  | 'doctors'
  | 'groups'
  | 'students'
  | 'courses'
  | 'departments';

export type OptionSource =
  | { kind: 'static'; set: StaticOptionSet }
  | { kind: 'dynamic'; set: DynamicOptionSet };

export type FieldKind =
  | 'text'
  | 'textarea'
  | 'number'
  | 'email'
  | 'date'
  | 'select'
  | 'checkbox'
  | 'multiselect'
  | 'days';

export type EntityField = {
  name: string;
  labelKey: string;
  kind: FieldKind;
  required?: boolean;
  options?: OptionSource;
  placeholderKey?: string;
  helpKey?: string;
  min?: number;
  max?: number;
  step?: number;
  dir?: 'ltr' | 'rtl';
  colSpan?: 1 | 2;
  defaultValue?: DataFieldValue;
};

export type EntityColumn = {
  key: string;
  labelKey: string;
  className?: string;
};

export type EntityFilter = {
  key: string;
  labelKey: string;
  options: OptionSource;
};

export type SearchRelationTable =
  | 'buildings'
  | 'rooms'
  | 'doctors'
  | 'courses'
  | 'student_groups';

export type EntitySearchRelation = {
  table: SearchRelationTable;
  foreignKey: string;
  columns: string[];
};

export type EntityDefinition = {
  entity: DataEntity;
  titleKey: string;
  descriptionKey: string;
  singularKey: string;
  searchPlaceholderKey: string;
  emptyTitleKey: string;
  emptyDescriptionKey: string;
  deleteDescriptionKey: string;
  deleteWarningKey?: string;
  columns: EntityColumn[];
  fields: EntityField[];
  filters: EntityFilter[];
  searchColumns: string[];
  searchRelations: EntitySearchRelation[];
  orderBy: { column: string; ascending: boolean };
};

export type ResourceField = {
  name: string;
  label: string;
  kind: FieldKind;
  required: boolean;
  options: SelectOption[];
  placeholder?: string;
  help?: string;
  min?: number;
  max?: number;
  step?: number;
  dir?: 'ltr' | 'rtl';
  colSpan: 1 | 2;
  defaultValue?: DataFieldValue;
};

export type ResourceColumn = {
  key: string;
  label: string;
  className?: string;
};

export type ResourceFilter = {
  key: string;
  label: string;
  allLabel: string;
  options: SelectOption[];
  value: string;
};

export type ResourcePageData = {
  entity: DataEntity;
  title: string;
  description: string;
  singular: string;
  searchPlaceholder: string;
  searchQuery: string;
  searchable: boolean;
  emptyTitle: string;
  emptyDescription: string;
  deleteDescription: string;
  deleteWarning?: string;
  addLabel: string;
  columns: ResourceColumn[];
  fields: ResourceField[];
  filters: ResourceFilter[];
  rows: DataRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  canEdit: boolean;
};

export type DataListParams = {
  organizationId: string;
  page: number;
  pageSize: number;
  query: string;
  filters: Record<string, string>;
};

export type DataListResult =
  | { status: 'ok'; rows: DataRow[]; total: number }
  | { status: 'error' };

export type ImportSourceRow = Record<string, string>;

export type ImportRowError = {
  code: string;
  field?: string;
  value?: string;
};

export type ImportNormalizedValues = Record<string, DataFieldValue>;

export type ImportPreviewRow = {
  index: number;
  summary: string[];
  errors: ImportRowError[];
};

export type ImportPreviewResult =
  | {
      status: 'ok';
      entity: DataEntity;
      total: number;
      validCount: number;
      invalidCount: number;
      rows: ImportPreviewRow[];
      errors: ImportRowError[];
    }
  | { status: 'error'; code: string };

export type ImportCommitResult =
  | {
      status: 'ok';
      entity: DataEntity;
      total: number;
      imported: number;
      skipped: number;
      errors: ImportRowError[];
    }
  | { status: 'error'; code: string };

export const IMPORT_ROW_LIMIT = 2000;
export const IMPORT_FILE_SIZE_LIMIT = 5 * 1024 * 1024;
