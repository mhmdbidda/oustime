/**
 * Privacy filter for everything sent to the AI provider (pure).
 *
 * Student personal data never leaves the server. The sanitizer deep-
 * clones a payload and:
 * - redacts contact/identifier fields everywhere (`email`, `phone`,
 *   `student_number`, API keys, tokens, …),
 * - reduces student records (anything under a `students` key, or an
 *   object carrying a student number) to their anonymized `id` and
 *   group link — names and numbers are replaced, never forwarded,
 * - collapses `studentIds` arrays to a count when they appear outside
 *   the engine's own anonymized-id context is unnecessary: engine
 *   student ids are opaque UUIDs, which the spec explicitly allows.
 *
 * Staff (doctor) names are kept because constraint/explanation features
 * must refer to the doctor in the request; doctor emails and phones
 * are still redacted. `findSensitiveViolations` lets tests (and the
 * services) assert a payload is clean before it is sent.
 */

const REDACTED = '[redacted]';

function normalizedKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Keys whose string values must never reach the model. */
const ALWAYS_REDACTED = new Set([
  'email',
  'phone',
  'phonenumber',
  'mobilenumber',
  'studentnumber',
  'studentidnumber',
  'nationalid',
  'password',
  'apikey',
  'apitoken',
  'accesstoken',
  'refreshtoken',
  'secret',
  'sharetoken',
]);

/** Name-ish keys redacted only inside student records. */
const STUDENT_NAME_KEYS = new Set([
  'fullname',
  'name',
  'namear',
  'firstname',
  'lastname',
  'middlename',
]);

const STUDENT_KEEP_KEYS = new Set(['id', 'studentid', 'groupid', 'groupcode']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function looksLikeStudentRecord(record: Record<string, unknown>): boolean {
  const keys = Object.keys(record).map(normalizedKey);
  return keys.includes('studentnumber');
}

function sanitizeStudentRecord(record: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    const nk = normalizedKey(key);
    if (STUDENT_KEEP_KEYS.has(nk)) {
      out[key] = value;
    } else if (STUDENT_NAME_KEYS.has(nk) || ALWAYS_REDACTED.has(nk)) {
      out[key] = REDACTED;
    }
    // Every other student field (notes, emails, …) is dropped entirely.
  }
  if (!('id' in out)) {
    const studentId = record['studentId'] ?? record['student_id'];
    if (typeof studentId === 'string') out['id'] = studentId;
  }
  return out;
}

function sanitizeValue(value: unknown, parentKey: string | null, inStudents: boolean): unknown {
  if (Array.isArray(value)) {
    const childInStudents =
      inStudents || (parentKey !== null && normalizedKey(parentKey) === 'students');
    return value.map((item) => sanitizeValue(item, parentKey, childInStudents));
  }
  if (isRecord(value)) {
    if (inStudents || looksLikeStudentRecord(value)) {
      return sanitizeStudentRecord(value);
    }
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      const nk = normalizedKey(key);
      if (ALWAYS_REDACTED.has(nk)) {
        out[key] = REDACTED;
        continue;
      }
      if (nk === 'students') {
        out[key] = sanitizeValue(child, key, true);
        continue;
      }
      out[key] = sanitizeValue(child, key, false);
    }
    return out;
  }
  return value;
}

/**
 * Deep-clone `value` with student personal data and contact identifiers
 * removed. Safe to JSON-serialize and send to the AI provider.
 */
export function sanitizeForAi<T>(value: T): T {
  return sanitizeValue(value, null, false) as T;
}

/**
 * Walk a payload and report where sensitive student/contact values were
 * found (paths only, never the values). Empty array = clean.
 */
export function findSensitiveViolations(value: unknown, path = '$'): string[] {
  const violations: string[] = [];

  function walk(current: unknown, currentPath: string, inStudents: boolean): void {
    if (Array.isArray(current)) {
      current.forEach((item, index) => walk(item, `${currentPath}[${index}]`, inStudents));
      return;
    }
    if (!isRecord(current)) return;
    const studentHere = inStudents || looksLikeStudentRecord(current);
    for (const [key, child] of Object.entries(current)) {
      const nk = normalizedKey(key);
      const childPath = `${currentPath}.${key}`;
      if (ALWAYS_REDACTED.has(nk) && typeof child === 'string' && child !== REDACTED) {
        violations.push(childPath);
        continue;
      }
      if (
        studentHere &&
        STUDENT_NAME_KEYS.has(nk) &&
        typeof child === 'string' &&
        child !== REDACTED
      ) {
        violations.push(childPath);
        continue;
      }
      walk(child, childPath, nk === 'students' ? true : inStudents);
    }
  }

  walk(value, path, false);
  return violations;
}

/** True when the payload contains no student personal data or contact identifiers. */
export function isSafeForAi(value: unknown): boolean {
  return findSensitiveViolations(value).length === 0;
}

const SENSITIVE_IMPORT_FIELDS = new Set([
  'full_name',
  'full_name_ar',
  'email',
  'phone',
  'student_number',
  'doctor_email',
]);

/**
 * Fields whose values must never be sent to (or suggested by) the model
 * during import cleanup. Suggestions for these fields are dropped by
 * the service, so an accepted suggestion can never overwrite a real
 * student name/number with a redacted placeholder.
 */
export function isSensitiveImportField(field: string): boolean {
  return SENSITIVE_IMPORT_FIELDS.has(field);
}

/**
 * Sanitize mapped import rows for the cleanup prompt. Sensitive fields
 * are replaced with a shape-only placeholder; everything else is kept
 * so the model can spot messy names, duplicates, and ar/en mismatches.
 */
export function sanitizeImportRowsForAi(
  entity: string,
  rows: ReadonlyArray<Record<string, string>>,
): Array<Record<string, string>> {
  return rows.map((row) => {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(row)) {
      if (isSensitiveImportField(key)) {
        out[key] = value ? REDACTED : value;
        continue;
      }
      out[key] = value;
    }
    void entity;
    return out;
  });
}

export { REDACTED as AI_REDACTED };
