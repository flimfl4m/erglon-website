// Writes tests/fixtures/slug.json from slug-cases.mjs using the TypeScript helper.
// Run: node --experimental-strip-types tests/fixtures/make-slug.mjs
import { writeFileSync } from 'node:fs';
import { makeSlug } from '../../src/lib/slug.ts';
import cases from './slug-cases.mjs';

const seen = new Set();
for (const c of cases) {
  const key = JSON.stringify([c.text, c.max ?? null]);
  if (seen.has(key)) throw new Error(`slug-cases.mjs has this case twice: ${key}`);
  seen.add(key);
}
const out = cases.map((c) => ({ ...c, slug: makeSlug(c.text, c.max) }));
writeFileSync(new URL('./slug.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
console.log(`${out.length} cases`);
