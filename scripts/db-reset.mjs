// npm run db:reset: drop this project's database volume and start again from database/, as the controller's Set up
// database does on an empty staging or live database: schema.sql, then seed.sql, then every migration in
// database/migrations recorded as already applied (the two files already hold what the migrations add). initdb
// loads the two files and syncLocal() records the migrations.
// Only the compose project "erglon" (container erglon-db, volume erglon_erglon-db-data) is touched.
import { sh } from './lib/docker.mjs';
import { PROJECT_DB, appliedMigrations, syncLocal } from './lib/localdb.mjs';

sh('docker', ['compose', 'down', '-v', '--remove-orphans']);
// The healthcheck passes only once initdb has loaded both files, so --wait returns with the volume complete.
sh('docker', ['compose', 'up', '-d', '--wait']);
try {
  const r = syncLocal({ log: () => {} });
  for (const w of r.warnings) console.log(w);
  if (r.action !== 'recorded' && r.action !== 'setup') {
    throw new Error(
      `the new database doesn't have exactly the tables and columns of database/schema.sql, so its migrations weren't recorded as Set up records them (${r.action}${r.applied.length ? `: applied ${r.applied.join(', ')}` : ''})`,
    );
  }
  console.log(`database reset: schema.sql + seed.sql loaded, ${appliedMigrations(PROJECT_DB).length} migrations recorded as applied`);
} catch (e) {
  console.error(`db:reset: ${e.message}`);
  process.exit(1);
}
