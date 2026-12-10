import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const migrationsDir = path.join(process.cwd(), 'supabase', 'migrations');
const migrationFiles = readdirSync(migrationsDir)
  .filter((file) => file.endsWith('.sql'))
  .sort();
const sql = migrationFiles
  .map((file) => readFileSync(path.join(migrationsDir, file), 'utf8'))
  .join('\n')
  .replace(/--.*$/gm, '');

function names(pattern: RegExp): Set<string> {
  const result = new Set<string>();
  for (const match of sql.matchAll(pattern)) {
    const name = match[1];
    if (name) result.add(name.toLowerCase());
  }
  return result;
}

const createdTables = names(/create\s+table\s+(?:if\s+not\s+exists\s+)?public\.([a-z0-9_]+)/gi);
const rlsTables = names(/alter\s+table\s+public\.([a-z0-9_]+)\s+enable\s+row\s+level\s+security/gi);
const policyTables = names(/create\s+policy\s+"[^"]+"\s+on\s+public\.([a-z0-9_]+)/gi);
const policyTablesUnquoted = names(/create\s+policy\s+[a-z0-9_]+\s+on\s+public\.([a-z0-9_]+)/gi);
const protectedPolicyTables = new Set([...policyTables, ...policyTablesUnquoted]);

describe('Supabase RLS coverage', () => {
  it('discovers every application table', () => {
    expect(createdTables.size).toBeGreaterThanOrEqual(23);
    expect([...createdTables].sort()).toContain('schedule_entries');
  });

  it.each([...createdTables].sort())('table %s has RLS and at least one policy', (table) => {
    expect(rlsTables.has(table), `${table} RLS`).toBe(true);
    expect(protectedPolicyTables.has(table), `${table} policy`).toBe(true);
  });

  it('keeps audit_log writes behind trusted database functions', () => {
    expect(sql).not.toMatch(/create\s+policy[\s\S]{0,240}on\s+public\.audit_log\s+for\s+insert/i);
    expect(sql).toMatch(/log_ai_call[\s\S]+security\s+definer/i);
  });

  it('adds tenant-local references for schedule, session, room, group, course, and schedule links', () => {
    for (const trigger of [
      'schedule_entries_schedule_same_organization',
      'schedule_entries_session_same_organization',
      'schedule_entries_room_same_organization',
      'schedule_entries_schedule_same_organization',
      'session_groups_session_same_organization',
      'session_groups_group_same_organization',
      'enrollments_course_same_organization',
      'enrollments_student_same_organization',
      'enrollments_group_same_organization',
      'sessions_course_same_organization',
      'sessions_doctor_same_organization',
    ]) {
      expect(sql).toContain(trigger);
    }
  });
});
