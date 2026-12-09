// Helpers for tests/api/run.mjs: an HTTP client with a cookie jar, the database, captured mail, assertions.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, readdirSync, statSync, mkdirSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';

export const ROOT = join(import.meta.dirname, '..', '..');
export const PORT = Number(process.env.PORT || 4530);
export const BASE = `http://127.0.0.1:${PORT}`;
export const DIST = join(ROOT, 'dist');
export const UPLOADS = join(ROOT, '.preview-uploads');
const MAIL = join(ROOT, 'qa/mail/capture.eml');

// ---------- reporting ----------

let failures = 0;
let passes = 0;
let current = '';
export function section(name) {
  current = name;
  console.log(`\n${name}`);
}
export function ok(cond, what, detail = '') {
  if (cond) {
    passes++;
    console.log(`  ✓ ${what}`);
  } else {
    failures++;
    console.log(`  ✗ ${what}${detail ? `\n      ${String(detail).slice(0, 600)}` : ''}`);
  }
  return Boolean(cond);
}
export function eq(actual, expected, what) {
  return ok(JSON.stringify(actual) === JSON.stringify(expected), what, `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
export function summary() {
  console.log(`\ncheck:api: ${passes} passed, ${failures} failed`);
  return failures;
}
export function currentSection() {
  return current;
}

// ---------- database (our own container only) ----------

import { PROJECT_DB, exec, listTables } from '../../scripts/lib/localdb.mjs';
import { ident, projectDatabase, setupStatements } from '../../scripts/lib/sitedb.mjs';

const DB_ARGS = ['exec', '-i', 'erglon-db', 'mariadb', '-uerglon', '-perglon-local-dev', '--default-character-set=utf8mb4', 'erglon', '-N', '-B'];
export function sql(query) {
  return execFileSync('docker', [...DB_ARGS, '-e', query], { encoding: 'utf8' }).trim();
}
export function sqlVal(query) {
  return sql(query).split('\n')[0] ?? '';
}
export function sqlNum(query) {
  return Number(sqlVal(query) || 0);
}
/**
 * Drop every table (the migrations record too) and Set up as the controller does: schema.sql, seed.sql, then every
 * migration recorded as applied (seconds, no container restart).
 */
export function resetDatabase() {
  const tables = listTables(PROJECT_DB);
  const r = exec(PROJECT_DB, ['SET FOREIGN_KEY_CHECKS=0', ...tables.map((t) => `DROP TABLE IF EXISTS ${ident(t)}`), 'SET FOREIGN_KEY_CHECKS=1', ...setupStatements(projectDatabase(ROOT)).statements]);
  if (r.error) throw new Error(`resetDatabase: statement ${r.done + 1} failed: ${r.error}`);
}
export function clearRateLimits() {
  sql('DELETE FROM rate_limits');
}
/**
 * Back to a fresh site: the seed database, no admin, no setup token, and every page republished from the seed
 * (a stale publish marker makes the next API call republish).
 */
export async function resetSite(base = BASE) {
  resetDatabase();
  rmSync(join(DIST, 'private/state/setup-token.txt'), { force: true });
  writeFileSync(join(DIST, 'private/state/published-build.txt'), 'stale');
  const r = await fetchDrained(`${base}/api/catalog.php?lang=en`);
  if (!r.ok) throw new Error('republish after reset failed: ' + r.status);
}

// ---------- mail capture ----------

export function mailCount() {
  return existsSync(MAIL) ? readFileSync(MAIL, 'utf8').split('----- erglon-captured-message -----').length - 1 : 0;
}
export function resetMail() {
  mkdirSync(join(ROOT, 'qa/mail'), { recursive: true });
  writeFileSync(MAIL, '');
}
function decodeWords(s) {
  return s
    .replace(/\?=\s+=\?/g, '?==?')
    .replace(/=\?UTF-8\?([BQ])\?([^?]*)\?=/gi, (_, enc, text) =>
      enc.toUpperCase() === 'B' ? Buffer.from(text, 'base64').toString('utf8') : Buffer.from(text.replace(/_/g, ' ').replace(/=([0-9A-F]{2})/gi, (_m, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8'),
    );
}
function decodeQp(s) {
  const bytes = s.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  return Buffer.from(bytes, 'latin1').toString('utf8').replace(/\r\n/g, '\n');
}
/** The last captured message: headers (unfolded, decoded) and the decoded body. */
export function lastMail() {
  const raw = existsSync(MAIL) ? readFileSync(MAIL, 'utf8') : '';
  const parts = raw.split('----- erglon-captured-message -----');
  const msg = parts[parts.length - 1].replace(/^\r?\n/, '');
  const split = msg.search(/\r?\n\r?\n/);
  const head = msg.slice(0, split).replace(/\r?\n[ \t]+/g, ' ');
  const body = msg.slice(split).replace(/^\r?\n\r?\n/, '');
  const headers = {};
  for (const line of head.split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = decodeWords(line.slice(i + 1).trim());
  }
  return { headers, body: /quoted-printable/i.test(headers['content-transfer-encoding'] ?? '') ? decodeQp(body) : body };
}

// ---------- files ----------

export function exists(rel) {
  return existsSync(join(DIST, rel));
}
export function read(rel) {
  return readFileSync(join(DIST, rel), 'utf8');
}
/** Every file under dir (relative paths), skipping some top folders. */
export function listFiles(dir, skip = []) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      const rel = relative(dir, p);
      if (skip.some((s) => rel === s || rel.startsWith(s + '/'))) continue;
      if (statSync(p).isDirectory()) walk(p);
      else out.push(rel);
    }
  };
  if (existsSync(dir)) walk(dir);
  return out.sort();
}

// ---------- HTTP ----------

export class Client {
  constructor(base = BASE) {
    this.base = base;
    this.cookies = new Map();
    this.csrf = '';
  }
  cookieHeader() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  keep(res) {
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const pair = c.split(';')[0];
      const i = pair.indexOf('=');
      const k = pair.slice(0, i).trim();
      const v = pair.slice(i + 1).trim();
      if (v === '' || v === 'deleted' || /Max-Age=0/i.test(c)) this.cookies.delete(k);
      else this.cookies.set(k, v);
    }
  }
  /**
   * @param {string} method
   * @param {string} path
   * @param {{json?: unknown, form?: FormData, urlencoded?: Record<string,string>, body?: string|Buffer, headers?: Record<string,string>, origin?: string|false, csrf?: string|false}} o
   */
  async req(method, path, o = {}) {
    const headers = { Accept: 'application/json', ...(o.headers ?? {}) };
    if (this.cookies.size) headers.Cookie = this.cookieHeader();
    if (method !== 'GET' && o.origin !== false) headers.Origin = o.origin ?? this.base;
    if (method !== 'GET' && o.csrf !== false && (o.csrf ?? this.csrf)) headers['X-CSRF-Token'] = o.csrf ?? this.csrf;
    let body;
    if (o.json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(o.json);
    } else if (o.urlencoded) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams(o.urlencoded).toString();
    } else if (o.form) {
      body = o.form;
    } else if (o.body !== undefined) {
      body = o.body;
    }
    const res = await fetch(this.base + path, { method, headers, body, redirect: 'manual' });
    this.keep(res);
    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
    return { status: res.status, headers: res.headers, data, text };
  }
  get(path, o) {
    return this.req('GET', path, o);
  }
  post(path, json, o = {}) {
    return this.req('POST', path, { ...o, json });
  }
  async login(email, password) {
    const r = await this.post('/api/admin/session.php', { action: 'login', email, password }, { csrf: false });
    if (r.data?.csrf) this.csrf = r.data.csrf;
    return r;
  }
}

/**
 * fetch() that always reads the body. Node's fetch (undici) throws an uncatchable assertion when a server closes
 * the connection while an unread body is paused, which PHP's built-in server does after every response.
 */
export async function fetchDrained(url, init) {
  const r = await fetch(url, init);
  const body = Buffer.from(await r.arrayBuffer());
  return { ok: r.ok, status: r.status, headers: r.headers, body };
}

export function docker(args, opts = {}) {
  return spawnSync('docker', args, { encoding: 'utf8', ...opts });
}

export async function waitFor(fn, { tries = 80, delay = 500 } = {}) {
  for (let i = 0; i < tries; i++) {
    try {
      if (await fn()) return true;
    } catch {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, delay));
  }
  return false;
}
