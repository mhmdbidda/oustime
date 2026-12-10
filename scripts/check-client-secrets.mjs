import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const staticDir = path.join(root, '.next', 'static');
const secretVariables = [
  'NVIDIA_API_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_SERVICE_ROLE',
  'SUPABASE_JWT_SECRET',
  'DATABASE_URL',
  'DATABASE_PASSWORD',
  'POSTGRES_PASSWORD',
];
const findings = [];

function walk(directory) {
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(absolute);
    else if (/\.(?:js|mjs|cjs|css|map|json|txt)$/i.test(entry.name)) inspect(absolute);
  }
}

function inspect(absolute) {
  const relative = path.relative(root, absolute).replaceAll('\\', '/');
  const contents = readFileSync(absolute, 'utf8');

  const genericPatterns = [
    { name: 'NVIDIA API key', pattern: /nvapi-[A-Za-z0-9_-]{8,}/ },
    { name: 'Supabase secret key', pattern: /sb_secret_[A-Za-z0-9_-]{8,}/i },
    { name: 'private key', pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
    {
      name: 'service-role assignment',
      pattern: /(?:SUPABASE_SERVICE_ROLE_KEY|NVIDIA_API_KEY)\s*[:=]\s*["'][^"']+["']/,
    },
  ];
  for (const { name, pattern } of genericPatterns) {
    if (pattern.test(contents)) findings.push({ file: relative, secret: name });
  }

  for (const key of secretVariables) {
    const actualValue = process.env[key]?.trim();
    if (actualValue && actualValue.length >= 8 && contents.includes(actualValue)) {
      findings.push({ file: relative, secret: `${key} value` });
    }
  }
}

walk(staticDir);

if (findings.length > 0) {
  console.error('Possible secrets in client bundle output. Values are intentionally not printed.');
  for (const finding of findings) console.error(`- ${finding.file}: ${finding.secret}`);
  process.exit(1);
}

console.warn('No secret-looking values found in .next/static. Secret values are not printed.');
