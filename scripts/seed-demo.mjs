/**
 * Loads the demo dataset (supabase/seed/demo-dataset.json) into one
 * organization through the seed_demo_data RPC.
 *
 * Usage:
 *   node scripts/seed-demo.mjs --org-id <organization-uuid>
 *   ORG_ID=<organization-uuid> node scripts/seed-demo.mjs
 *   node scripts/seed-demo.mjs --org-id <organization-uuid> --exam-only
 *
 * --exam-only calls seed_demo_exam_data instead: it backfills one exam
 * session per course plus the demo exam_config into a workspace that
 * already has academic data, skipping courses that already have an exam.
 *
 * Credentials come from the environment or .env.local:
 *   NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL)
 *   SUPABASE_SERVICE_ROLE_KEY
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function loadEnvFile() {
  const path = resolve(root, '.env.local');
  if (!existsSync(path)) return;

  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match && !process.env[match[1]]) {
      process.env[match[1]] = match[2].replace(/^"|"$/g, '');
    }
  }
}

function argValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

loadEnvFile();

const url = process.env['NEXT_PUBLIC_SUPABASE_URL'] ?? process.env['SUPABASE_URL'];
const serviceKey = process.env['SUPABASE_SERVICE_ROLE_KEY'];
const organizationId =
  argValue('--org-id') ?? process.env['SEED_ORG_ID'] ?? process.env['ORG_ID'];
const datasetPath =
  argValue('--dataset') ?? resolve(root, 'supabase', 'seed', 'demo-dataset.json');
const examOnly = process.argv.includes('--exam-only');

if (!url || !serviceKey) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(1);
}

if (!organizationId) {
  console.error('Missing organization id. Pass --org-id <uuid> or set ORG_ID.');
  process.exit(1);
}

const dataset = JSON.parse(readFileSync(datasetPath, 'utf8'));
const supabase = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const { data, error } = examOnly
  ? await supabase.rpc('seed_demo_exam_data', {
      p_organization_id: organizationId,
    })
  : await supabase.rpc('seed_demo_data', {
      p_organization_id: organizationId,
      p_dataset: dataset,
    });

if (error) {
  console.error(`Seed failed: ${error.message}`);
  process.exit(1);
}

console.warn(`Demo data loaded into organization ${organizationId}:`);
console.warn(JSON.stringify(data, null, 2));
