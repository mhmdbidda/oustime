import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const envExamplePath = path.join(root, '.env.example');
const sourceExtensions = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts']);
const skippedDirectories = new Set(['.git', '.next', 'node_modules', 'test-results', 'coverage']);
const references = new Map();

const systemVariables = new Set([
  'CI',
  'NODE_ENV',
  'NODE_RUNTIME',
  'NEXT_RUNTIME',
  'PORT',
  'PWD',
  'VERCEL',
  'VERCEL_ENV',
  'VERCEL_URL',
  'VERCEL_PROJECT_PRODUCTION_URL',
  'OPENCODE_SESSION_ID',
]);

const requiredForDeployment = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'NEXT_PUBLIC_SITE_URL',
  'NVIDIA_MODEL',
  'NVIDIA_BASE_URL',
];
const optionalDocumented = ['NVIDIA_API_KEY'];

function addReference(key, source) {
  if (!key) return;
  const locations = references.get(key) ?? [];
  if (locations.length < 5) locations.push(source);
  references.set(key, locations);
}

function walk(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!skippedDirectories.has(entry.name)) walk(path.join(directory, entry.name));
      continue;
    }
    if (!sourceExtensions.has(path.extname(entry.name))) continue;
    const absolute = path.join(directory, entry.name);
    const relative = path.relative(root, absolute).replaceAll('\\', '/');
    const contents = readFileSync(absolute, 'utf8');

    for (const match of contents.matchAll(/process\.env\.([A-Z][A-Z0-9_]*)/g)) {
      addReference(match[1], relative);
    }
    for (const match of contents.matchAll(/process\.env\[['"]([A-Z][A-Z0-9_]*)['"]\]/g)) {
      addReference(match[1], relative);
    }
    for (const match of contents.matchAll(/trimmedEnv\(['"]([A-Z][A-Z0-9_]*)['"]\)/g)) {
      addReference(match[1], relative);
    }
  }
}

walk(root);

let envExample;
try {
  envExample = readFileSync(envExamplePath, 'utf8');
} catch {
  console.error('Missing .env.example');
  process.exit(1);
}

const documented = new Set(
  envExample
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => line.split('=', 1)[0]?.trim() ?? '')
    .filter(Boolean),
);

const missing = [...references.keys()]
  .filter((key) => !documented.has(key) && !systemVariables.has(key))
  .sort();

const missingRequired = [...requiredForDeployment, ...optionalDocumented]
  .filter((key) => !documented.has(key))
  .sort();

const invalidValues = [];
const forbiddenValuePatterns = [
  /nvapi-[A-Za-z0-9_-]{8,}/,
  /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/,
  /sb_secret_[A-Za-z0-9_-]{8,}/i,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
];
for (const line of envExample.split(/\r?\n/)) {
  if (!line.trim() || line.trim().startsWith('#')) continue;
  const separator = line.indexOf('=');
  if (separator < 0) {
    invalidValues.push(`${line.split('=')[0]}: missing '='`);
    continue;
  }
  const key = line.slice(0, separator).trim();
  const value = line.slice(separator + 1).trim();
  if (forbiddenValuePatterns.some((pattern) => pattern.test(value))) {
    invalidValues.push(`${key}: secret-looking value in .env.example`);
  }
  if (
    key.startsWith('NEXT_PUBLIC_') &&
    /(?:SECRET|SERVICE_ROLE|PRIVATE|TOKEN|PASSWORD|API_KEY)/.test(key)
  ) {
    invalidValues.push(`${key}: secret-looking public variable name`);
  }
}

if (missing.length > 0 || missingRequired.length > 0 || invalidValues.length > 0) {
  if (missing.length > 0) {
    console.error('Referenced environment variables missing from .env.example:');
    for (const key of missing) {
      console.error(`- ${key}`);
      for (const source of references.get(key) ?? []) console.error(`  referenced by ${source}`);
    }
  }
  if (missingRequired.length > 0) {
    console.error('Required documented environment variables missing:');
    for (const key of missingRequired) console.error(`- ${key}`);
  }
  if (invalidValues.length > 0) {
    console.error('Invalid .env.example entries:');
    for (const issue of invalidValues) console.error(`- ${issue}`);
  }
  process.exit(1);
}

console.warn(
  `.env.example documents ${documented.size} keys; no missing references or secret-looking values.`,
);
