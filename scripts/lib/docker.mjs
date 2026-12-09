// Small helpers for this project's own containers (always named erglon-...; never touch anything else).
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { syncLocal } from './localdb.mjs';

export const ROOT = join(import.meta.dirname, '..', '..');
export const NETWORK = 'erglon_default';
export const HARNESS_IMAGE = 'erglon-php-harness';

export function sh(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { cwd: ROOT, stdio: opts.quiet ? 'pipe' : 'inherit', encoding: 'utf8', ...opts });
}

export function containerRunning(name) {
  const r = spawnSync('docker', ['ps', '--filter', `name=^/${name}$`, '--format', '{{.Names}}'], { encoding: 'utf8' });
  return r.stdout.trim() === name;
}

export function stopContainer(name) {
  if (!/^erglon-[a-z0-9-]+$/.test(name)) throw new Error('refusing to stop ' + name);
  spawnSync('docker', ['rm', '-f', name], { stdio: 'ignore' });
}

/** Like stopContainer, but also deletes the container's anonymous volumes (throwaway database containers). */
export function removeContainer(name) {
  if (!/^erglon-[a-z0-9-]+$/.test(name)) throw new Error('refusing to remove ' + name);
  spawnSync('docker', ['rm', '-f', '-v', name], { stdio: 'ignore' });
}

/** erglon-db running (docker compose) and healthy, which on a new volume means initdb has loaded schema.sql and seed.sql. */
export function ensureDbContainer() {
  sh('docker', ['compose', 'up', '-d', '--wait'], { quiet: true });
}

/** The local database running and in step with database/ by the controller's rules (Set up, record, or Apply pending). */
export function ensureDb() {
  ensureDbContainer();
  return syncLocal();
}

export function ensureHarnessImage() {
  const r = spawnSync('docker', ['image', 'inspect', HARNESS_IMAGE], { stdio: 'ignore' });
  if (r.status !== 0) {
    // The default bridge has no working DNS on this machine: build on the host network.
    sh('docker', ['build', '--network', 'host', '-t', HARNESS_IMAGE, join(ROOT, 'scripts/harness')]);
  }
}

export async function waitFor(url, { tries = 60, ok = (r) => r.ok } = {}) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url);
      if (ok(r)) return r;
      await r.arrayBuffer().catch(() => undefined); // an unread body can crash Node's fetch when the server closes
    } catch {
      /* not up yet */
    }
    await new Promise((res) => setTimeout(res, 500));
  }
  throw new Error('timed out waiting for ' + url);
}

export function hasDist() {
  return existsSync(join(ROOT, 'dist/index.html'));
}
