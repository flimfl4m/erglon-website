// .dev-www/: the folder the dev PHP container serves. A copy of public/api and public/private,
// kept in sync while `npm run dev` runs, so PHP never runs against public/ itself: what PHP writes at run time
// (uploads/, private/state/, private/logs/) stays in .dev-www/ (git-ignored) and can never reach a build.
// The strings the mailer and the publisher read (private/i18n/) come from the last build, if there is one.
//   node scripts/dev-www.mjs            copy once
//   node scripts/dev-www.mjs --watch    copy, then follow changes until stopped
import { cpSync, existsSync, mkdirSync, rmSync, watch } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(import.meta.dirname, '..');
export const DEV_WWW = join(ROOT, '.dev-www');
const SOURCES = ['api', 'private'];
// Runtime folders PHP owns: never copied over, never deleted.
const RUNTIME = /^private\/(state|logs)(\/|$)|^uploads(\/|$)/;

function copy(rel) {
  const from = join(ROOT, 'public', rel);
  const to = join(DEV_WWW, rel);
  if (RUNTIME.test(rel)) return;
  if (!existsSync(from)) {
    rmSync(to, { recursive: true, force: true });
    return;
  }
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to, { recursive: true, filter: (src) => !RUNTIME.test(relative(join(ROOT, 'public'), src)) });
}

export function syncAll() {
  for (const dir of SOURCES) copy(dir);
  for (const dir of ['uploads', 'private/state', 'private/logs']) mkdirSync(join(DEV_WWW, dir), { recursive: true });
  const i18n = join(ROOT, 'dist/private/i18n');
  if (existsSync(i18n)) cpSync(i18n, join(DEV_WWW, 'private/i18n'), { recursive: true });
}

/** Follow changes under public/api and public/private. Returns a function that stops watching. */
export function watchSources(log = console.log) {
  const watchers = SOURCES.map((dir) =>
    watch(join(ROOT, 'public', dir), { recursive: true }, (_event, name) => {
      if (!name) return;
      const rel = `${dir}/${name.split('\\').join('/')}`;
      try {
        copy(rel);
        log(`dev-www: ${rel}`);
      } catch (e) {
        log(`dev-www: ${rel}: ${e.message}`);
      }
    }),
  );
  return () => watchers.forEach((w) => w.close());
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  syncAll();
  console.log(`dev-www: ${relative(ROOT, DEV_WWW)}/ is a copy of public/api and public/private`);
  if (process.argv.includes('--watch')) {
    const stop = watchSources();
    process.on('SIGINT', () => {
      stop();
      process.exit(0);
    });
  }
}
