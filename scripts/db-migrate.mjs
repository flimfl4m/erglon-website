// npm run db:migrate: bring the local database in step with database/ by the controller's rules, then say where it
// stands. An empty database is set up (schema.sql, seed.sql, every migration recorded as applied). A fresh volume,
// where initdb loaded schema.sql and seed.sql, has every migration recorded. Any other database gets its pending
// migrations applied in order, as Deploy does on staging. erglon-db is started first when it isn't running.
//   --status   only say where the local database stands; change nothing
import { ROOT, ensureDbContainer } from './lib/docker.mjs';
import { PROJECT_DB, missingTablesWarning, stateOf, syncLocal } from './lib/localdb.mjs';
import { describeState, projectDatabase } from './lib/sitedb.mjs';

const args = process.argv.slice(2);
const unknown = args.filter((a) => a !== '--status');
if (unknown.length) {
  console.error(`db:migrate: unknown option ${unknown.join(' ')} (the only one is --status)`);
  process.exit(1);
}
const statusOnly = args.includes('--status');

try {
  const project = projectDatabase(ROOT);
  if (!project) {
    console.log('db:migrate: this project has no database/ folder');
    process.exit(0);
  }
  ensureDbContainer();
  // What syncLocal did comes first, then where the database stands, then the warnings (⚠ lines), in both modes.
  const warnings = [];
  if (!statusOnly) syncLocal({ log: (s) => (s.startsWith('⚠') ? warnings.push(s) : console.log(s)) });
  const lines = describeState(stateOf(PROJECT_DB, project), 'local');
  for (const line of lines) if (!line.startsWith('⚠')) console.log(`• ${line}`);
  if (statusOnly) warnings.push(...lines.filter((l) => l.startsWith('⚠')), ...[missingTablesWarning(PROJECT_DB, project)].filter(Boolean));
  for (const w of warnings) console.log(w);
} catch (e) {
  console.error(`db:migrate: ${e.message}`);
  process.exit(1);
}
