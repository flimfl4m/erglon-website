// Types for seed-sql.mjs, the SQL of database/seed.sql and of the generated migrations.

export type SeedValue = string | number | boolean | null;
export type SeedGroup = 'catalogue' | 'news';
export type RevisionSetting = 'catalog_revision' | 'news_revision';

/** One row, as the row builders give it: columns in key order, entries in the order seed.sql writes them. */
export interface SeedEntry {
  table: string;
  row: Record<string, SeedValue>;
  group: SeedGroup;
}

/** One generated migration file (MIGRATION_PLAN). */
export interface PlanFile {
  readonly name: string;
  readonly group: SeedGroup;
  readonly kind: 'data' | 'ddl';
  /** The header's description of the file. */
  readonly about: string;
  /** data: the tables whose rows it takes; ddl: the tables whose CREATE TABLE it copies from schema.sql. */
  readonly tables: readonly string[];
  /** Only rows whose `locale` is one of these. */
  readonly locales?: readonly string[];
  /** The revision setting its last statement adds 1 to. */
  readonly bump?: RevisionSetting;
}

export const SEED_TIME: '2026-12-02 00:00:00';
export const STATEMENT_MAX_BYTES: 262144;
export const IDENTITY: Readonly<Record<string, readonly string[]>>;
export const MIGRATION_PLAN: readonly PlanFile[];

export function sqlLiteral(v: SeedValue | undefined): string;
export function insertValues(table: string, row: Record<string, SeedValue>): string;
export function insertGuarded(table: string, row: Record<string, SeedValue>, identity?: readonly string[]): string;
export function bumpRevision(name: RevisionSetting): string;
export function renderSeed(entries: readonly SeedEntry[]): string;
export function batchProblem(name: string, statements: readonly string[]): string | null;
export function renderGroup(group: SeedGroup, entries: readonly SeedEntry[], schemaText: string): Map<string, string>;
export function measure(text: string): { statements: number; bytes: number; largest: number; fits: boolean };

export const LOCK_FILE: 'database/migrations.lock';
export const MIGRATION_NAME: RegExp;
export function readLock(root: string): Map<string, string>;
export function appendLock(root: string, files: readonly { name: string; sha1: string }[]): void;
