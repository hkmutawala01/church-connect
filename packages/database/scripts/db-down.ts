/** Stop the embedded PostgreSQL server (development). */
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { loadEnv, REPO_ROOT } from './env';

const execFileAsync = promisify(execFile);
const DATA_DIR = path.join(REPO_ROOT, '.data', 'pg');

async function main() {
  loadEnv();
  const entry = require.resolve('@embedded-postgres/linux-x64');
  const pkgRoot = path.dirname(path.dirname(entry));
  const bin = path.join(pkgRoot, 'native', 'bin', 'pg_ctl');
  await execFileAsync(bin, ['-D', DATA_DIR, '-m', 'fast', 'stop'], { cwd: REPO_ROOT });
  console.log('PostgreSQL stopped.');
}

main().catch((err) => {
  console.error('db:down failed:', err.message);
  process.exit(1);
});
