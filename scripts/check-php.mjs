// npm run check:php: every PHP file passes `php -l` with the host's PHP (8.3 here) and with
// PHP 8.1 in the harness image (the version the host promises), then tests/php/*_test.php run in the harness. The
// tests that read the build (the templates, and the PHP strings with their format blocks) need `npm run build` first.
//   node scripts/check-php.mjs                  every PHP file in public/, scripts/ and tests/php/, and every test
//   node scripts/check-php.mjs <file>.php ...   only those files: lint them and run the tests among them; the build
//                                               is needed only when one of those tests reads it
// Exit code: 0 when all is good, 1 on any problem, 2 for bad arguments.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { ROOT, HARNESS_IMAGE, ensureHarnessImage } from './lib/docker.mjs';

const DIRS = ['public', 'scripts', 'tests/php'];
const TEST_RE = /^tests\/php\/.+_test\.php$/;
/** Tests that read the build (dist/private): the publisher's templates, and the PHP strings' format blocks. */
const BUILD_TESTS = ['tests/php/publisher_test.php', 'tests/php/news_publisher_test.php', 'tests/php/news_test.php'];
/** A build from before the news pages has the product templates only. */
const BUILD_FILES = ['product.en.html', 'post.en.html', 'news.en.html'].map((t) => `dist/private/templates/${t}`);
const USAGE = 'usage: node scripts/check-php.mjs [<file>.php ...]';

/**
 * The PHP files under a folder of the project, relative to the project. Not site.mjs's walk(): importing site.mjs
 * reads the catalogue, which this check has no need of.
 */
function phpFiles(dir) {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = `${dir}/${e.name}`;
    return e.isDirectory() ? phpFiles(rel) : e.name.endsWith('.php') ? [rel] : [];
  });
}

/** The PHP files named on the command line, relative to the project, each once; null when none are named. */
function namedFiles(args) {
  if (args.includes('--help')) {
    console.log(USAGE);
    process.exit(0);
  }
  if (!args.length) return null;
  const out = [];
  for (const a of args) {
    const rel = relative(ROOT, resolve(a)).split(sep).join('/');
    const inside = rel !== '' && rel !== '..' && !rel.startsWith('../');
    if (a.startsWith('-') || !inside || !rel.endsWith('.php') || !existsSync(join(ROOT, rel)) || !statSync(join(ROOT, rel)).isFile()) {
      console.error(`check:php: ${a} is not a PHP file of the project\n${USAGE}`);
      process.exit(2);
    }
    if (!out.includes(rel)) out.push(rel);
  }
  return out;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const files = namedFiles(process.argv.slice(2)) ?? DIRS.flatMap(phpFiles);
const tests = files.filter((f) => TEST_RE.test(f));
let failed = false;

// 1. The host's PHP, if there is one.
const host = spawnSync('php', ['-v'], { encoding: 'utf8' });
if (host.status === 0) {
  const version = host.stdout.split('\n')[0];
  let bad = 0;
  for (const f of files) {
    const r = spawnSync('php', ['-l', f], { cwd: ROOT, encoding: 'utf8' });
    if (r.status !== 0) {
      bad++;
      console.error((r.stdout + r.stderr).trim());
    }
  }
  console.log(`php -l (${version}): ${files.length - bad}/${plural(files.length, 'file')}`);
  if (bad) failed = true;
} else {
  console.log('php -l on the host: skipped (no php on the PATH)');
}

// 2. PHP 8.1 in the harness: lint every file, then run the tests. A failing test's name follows its own output.
ensureHarnessImage();
const readers = tests.filter((t) => BUILD_TESTS.includes(t));
const missing = BUILD_FILES.filter((f) => !existsSync(join(ROOT, f)));
if (readers.length && missing.length) {
  console.error(`check:php: dist/ has no templates: run npm run build first (missing: ${missing.join(', ')}; ` +
    `read by: ${readers.join(', ')})`);
  process.exit(1);
}
const script = [
  'set -u',
  'v=$(php -r "echo PHP_VERSION;")',
  'bad=0',
  'for f in "$@"; do php -l "$f" >/tmp/lint 2>&1 || { cat /tmp/lint; bad=$((bad+1)); }; done',
  '[ $# -eq 1 ] && s="" || s=s',
  'echo "php -l (PHP $v in the harness): $(( $# - bad ))/$# file$s"',
  'for f in "$@"; do case "$f" in tests/php/*_test.php) php -d display_errors=stderr "$f" || { echo "$f: FAILED" >&2; bad=$((bad+1)); } ;; esac; done',
  'exit $(( bad > 0 ))',
].join('\n');
const r = spawnSync(
  'docker',
  ['run', '--rm', '--name', `erglon-php-check-${process.pid}`, '-v', `${ROOT}:/app`, '-w', '/app', HARNESS_IMAGE, 'sh', '-c', script, 'sh', ...files],
  { stdio: 'inherit' },
);
if (r.status !== 0) failed = true;
console.log(failed ? 'check:php: FAILED' : `check:php: ok (${plural(files.length, 'file')}, ${plural(tests.length, 'test file')})`);
process.exit(failed ? 1 : 0);
