import { spawnSync } from 'node:child_process';

process.env.ANALYZE = 'true';
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const result = spawnSync(npm, ['run', 'build'], {
  cwd: process.cwd(),
  stdio: 'inherit',
  shell: false,
});
process.exit(result.status ?? 1);
