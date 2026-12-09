// npm run render:core: renders the core's stills with the same model, lights and framing as the live
// stage, so WebGL can replace the hero's still without a flash. Starts the Vite dev server (the render page is a
// development-only route), opens it in headless Chromium with software WebGL (SwiftShader), and writes WebP files
// with transparent backgrounds to src/assets/img/core/. Run it by hand after changing the model, then `npm run
// assets` and commit both; `npm run build` never needs a browser.
//   node scripts/render-core.mjs [--port 4539]
import { createServer } from 'vite';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const OUT = join(ROOT, 'src/assets/img/core');
const argv = process.argv.slice(2);
const port = Number(argv.includes('--port') ? argv[argv.indexOf('--port') + 1] : 4539);

/** [view, width, height]: the assembled core is square (the hero), the exploded one wide (the still tier). */
const SHOTS = [
  ['assembled', 1600, 1600],
  ['assembled', 800, 800],
  ['exploded', 1600, 1000],
  ['exploded', 800, 500],
];

mkdirSync(OUT, { recursive: true });
const server = await createServer({ root: ROOT, configFile: join(ROOT, 'vite.config.ts'), logLevel: 'error', server: { port, strictPort: false, host: '127.0.0.1' } });
await server.listen();
const base = server.resolvedUrls?.local[0] ?? `http://127.0.0.1:${port}/`;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1700, height: 1700 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(new URL('dev/core-render/', base).href, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__core?.ready, null, { timeout: 60_000 }).catch(() => {
    throw new Error(`the render page did not start${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  });
  for (const [view, w, h] of SHOTS) {
    const dataUrl = await page.evaluate(([v, w, h]) => window.__core.render(v, w, h), [view, w, h]);
    const png = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
    const file = join(OUT, `core-${view}-${w}.webp`);
    await sharp(png).webp({ quality: 90, alphaQuality: 100, effort: 6 }).toFile(file);
    const { channels } = await sharp(file).metadata();
    const stats = await page.evaluate(() => window.__core.stats());
    console.log(`${file.replace(ROOT + '/', '')}  ${w}×${h}${channels === 4 ? ', transparent' : ''}  ${stats.triangles} triangles, ${stats.calls} draw calls`);
    // The budget: under 60 000 triangles.
    if (stats.triangles >= 60_000) throw new Error(`the model draws ${stats.triangles} triangles (budget: under 60 000)`);
  }
  if (errors.length) console.warn(`page errors:\n  ${errors.join('\n  ')}`);
} finally {
  await browser.close();
  await server.close();
}
