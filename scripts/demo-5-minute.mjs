import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();
const envLocal = path.join(root, '.env.local');

console.warn('\nOustime — five-minute demo\n');

if (!existsSync(envLocal)) {
  console.error(
    'Missing .env.local. Copy .env.example to .env.local, fill Supabase settings, apply migrations, and run again.',
  );
  process.exit(1);
}

console.warn(`1. Sign up at http://localhost:3000/en/signup and create an organization.`);
console.warn(`2. Open /en/data and choose “Load demo data” in an empty workspace.`);
console.warn(`3. Open /en/generate, choose Auto or DSATUR, seed 42, and generate a timetable.`);
console.warn(
  `4. Open /schedules/<id>/edit; move a session, see conflicts, undo/redo, lock, or re-optimise.`,
);
console.warn(
  `5. Save + publish in /schedules/<id>/versions, copy the public link, export PDF, and switch to /ar.\n`,
);
console.warn('AI is optional: add server-side NVIDIA_API_KEY only if you want AI assistance.\n');

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const child = spawn(npm, ['run', 'dev'], { cwd: root, stdio: 'inherit', shell: false });
child.on('exit', (code) => process.exit(code ?? 0));
child.on('error', (error) => {
  console.error('Could not start the local server.', error.message);
  process.exit(1);
});
