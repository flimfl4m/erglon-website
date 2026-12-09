// npm run dev: Vite with hot reload on http://127.0.0.1:${VITE_PORT:-4532}. Vite sends /api and
// /uploads to PHP 8.1 with the database: the harness container erglon-dev-php on 127.0.0.1:${DEV_PHP_PORT:-4531},
// serving .dev-www/ (see dev-www.mjs), never public/ itself. Stopping dev (Ctrl+C) stops the container.
// Product pages are written by the publisher only in `npm run preview`; in dev they render in fallback mode.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { NETWORK, HARNESS_IMAGE, ROOT, sh, stopContainer, ensureDb, ensureHarnessImage, waitFor } from './lib/docker.mjs';
import { syncAll, watchSources } from './dev-www.mjs';

const NAME = 'erglon-dev-php';
const PHP_PORT = Number(process.env.DEV_PHP_PORT || 4531);

ensureDb();
ensureHarnessImage();
syncAll();
stopContainer(NAME);
sh('docker', [
  'run', '-d', '--name', NAME, '--network', NETWORK,
  '-p', `127.0.0.1:${PHP_PORT}:8080`,
  '-e', 'DB_HOST=erglon-db',
  '-v', `${ROOT}:/app`,
  HARNESS_IMAGE,
  'php', '-S', '0.0.0.0:8080', '-t', '/app/.dev-www', '/app/scripts/dev-router.php',
], { quiet: true });
const health = await waitFor(`http://127.0.0.1:${PHP_PORT}/api/health.php`, { ok: (r) => r.status === 200 || r.status === 500 });
console.log(`dev PHP: ${health.status} ${await health.text()}`);

const stopWatching = watchSources((line) => console.log(line));
// Vite's own entry, not `npx vite`: npx doesn't pass signals on, and Vite would outlive this script.
const vite = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js')], {
  cwd: ROOT,
  stdio: 'inherit',
  env: { ...process.env, DEV_PHP_PORT: String(PHP_PORT) },
});

let stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  stopWatching();
  if (vite.exitCode === null && vite.signalCode === null) {
    const exited = new Promise((res) => vite.once('exit', res));
    vite.kill('SIGTERM');
    await Promise.race([exited, new Promise((res) => setTimeout(res, 3000))]);
    if (vite.exitCode === null && vite.signalCode === null) vite.kill('SIGKILL');
  }
  stopContainer(NAME);
  process.exit(code);
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
vite.on('exit', (code) => stop(code ?? 0));
