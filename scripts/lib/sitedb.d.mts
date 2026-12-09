// Types for sitedb.mjs, the port of the controller's database rules. The interfaces are copied from the controller's
// migrations.ts:16-27 and 76-87.

export interface MigrationFile {
  name: string;
  file: string;
  sha1: string;
}

export interface ProjectDatabase {
  dir: string;
  schema: string | null;
  seed: string | null;
  migrations: MigrationFile[];
}

export interface MigrationState {
  /** The database's own tables (the migrations table left out). */
  tables: string[];
  /** Whether it has the migrations table at all. */
  tracked: boolean;
  applied: { name: string; sha1: string; applied_at: string | null }[];
  pending: MigrationFile[];
  /** Applied, but the file has changed since: reported, never re-run. */
  changed: MigrationFile[];
  /** Recorded as applied, but the file isn't in the project any more. */
  missing: string[];
}

export const PORTED_FROM: Readonly<Record<'sql.ts' | 'migrations.ts' | 'client.ts' | 'helper.ts', string>>;
export const MIGRATIONS_TABLE: '_rebuildly_migrations';

export function splitSql(text: string): string[];
export function prepareStatements(statements: string[]): { statements: string[]; notes: string[] };
export const isSessionSetting: (s: string) => boolean;
export function sqlString(s: string): string;
export const ident: (name: string) => string;
export function textStatements(text: string): { statements: string[]; notes: string[] };
export function fileStatements(file: string): { statements: string[]; notes: string[] };

export function projectDatabase(projectDir: string): ProjectDatabase | null;
export const CREATE_MIGRATIONS_TABLE: string;
export const recordMigration: (m: Pick<MigrationFile, 'name' | 'sha1'>) => string;
export function migrationState(allTables: string[], applied: MigrationState['applied'], project: ProjectDatabase): MigrationState;
export const isDataOnly: (statements: string[]) => boolean;
export const ONE_BATCH: Readonly<{ statements: number; bytes: number }>;
export const fitsOneBatch: (statements: string[]) => boolean;
export function runList(statements: string[], m: Pick<MigrationFile, 'name' | 'sha1'>, o?: { direct?: boolean }): { tx: boolean; run: string[] };
export function setupStatements(project: ProjectDatabase): { statements: string[]; notes: string[]; parts: string[] };
export function describeState(state: MigrationState, where: string): string[];
export function phpBatches(statements: string[]): string[][];

export function schemaTables(text: string): string[];
export function schemaColumns(text: string): Map<string, string[]>;
