import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const example = readFileSync(path.join(root, '.env.example'), 'utf8');
const keys = new Set(
  example
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#') && line.includes('='))
    .map((line) => line.split('=', 1)[0] ?? ''),
);

describe('.env.example completeness', () => {
  it('documents application, Supabase, NVIDIA, demo, test, and production variables', () => {
    for (const key of [
      'NEXT_PUBLIC_SUPABASE_URL',
      'NEXT_PUBLIC_SUPABASE_ANON_KEY',
      'SUPABASE_SERVICE_ROLE_KEY',
      'SUPABASE_URL',
      'NEXT_PUBLIC_SITE_URL',
      'NVIDIA_API_KEY',
      'NVIDIA_MODEL',
      'NVIDIA_BASE_URL',
      'SEED_ORG_ID',
      'ORG_ID',
      'PLAYWRIGHT_BASE_URL',
      'PLAYWRIGHT_LIVE',
    ]) {
      expect(keys.has(key), key).toBe(true);
    }
  });

  it('passes the repository environment completeness scanner', () => {
    expect(() =>
      execFileSync(process.execPath, ['scripts/check-env-example.mjs'], {
        cwd: root,
        stdio: 'pipe',
      }),
    ).not.toThrow();
  });

  it('contains no real-looking secrets', () => {
    expect(example).not.toMatch(/nvapi-[A-Za-z0-9_-]{8,}/);
    expect(example).not.toMatch(/sb_secret_[A-Za-z0-9_-]{8,}/i);
    expect(example).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}/);
  });
});
