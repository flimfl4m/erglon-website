// npm run preview: build, then serve dist/ through PHP 8.1 (the harness container erglon-php) with the
// database, on http://127.0.0.1:${PORT:-4530}. This is the real local site and what every test uses.
//   --no-build   serve the current dist/
//   --stop       stop the preview container and exit
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, NETWORK, HARNESS_IMAGE, sh, stopContainer, ensureDb, ensureHarnessImage, waitFor, hasDist } from './lib/docker.mjs';

const NAME = 'erglon-php';
// This machine's firewall allows loopback ports 4100-4999 only (plus a few others): 4530-4539 are this project's.
const PORT = Number(process.env.PORT || 4530);
const args = process.argv.slice(2);

stopContainer(NAME); // also before a build: dist/ is replaced and the uploads mount lives inside it
if (args.includes('--stop')) process.exit(0);

ensureDb();
ensureHarnessImage();
if (!args.includes('--no-build') || !hasDist()) sh('npm', ['run', 'build']);

const uploads = join(ROOT, '.preview-uploads');
mkdirSync(uploads, { recursive: true });
mkdirSync(join(ROOT, 'qa/mail'), { recursive: true });
sh('docker', [
  'run', '-d', '--name', NAME, '--network', NETWORK,
  '-p', `127.0.0.1:${PORT}:8080`,
  '-e', 'DB_HOST=erglon-db',
  // Several requests at once, as a web server would (PHP's built-in server answers one at a time otherwise).
  '-e', 'PHP_CLI_SERVER_WORKERS=6',
  '-v', `${ROOT}:/app`,
  '-v', `${uploads}:/app/dist/uploads`,
  HARNESS_IMAGE,
], { quiet: true });

const base = `http://127.0.0.1:${PORT}`;
const r = await waitFor(`${base}/api/health.php`, { ok: (res) => res.status === 200 || res.status === 500 });
console.log(`health: ${r.status} ${await r.text()}`);
// The health call ran the publisher's sync; one more request lets a slow first publish finish.
const s = await (await fetch(`${base}/api/sync.php`)).json();
console.log(`publisher: build ${s.build}, published ${s.published}`);
console.log(`preview: ${base}/  (stop: npm run preview -- --stop)`);
