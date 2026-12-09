// Image pipeline (run by hand: npm run assets; outputs are committed).
// Editorial images -> src/assets/img/<name>-<w>.{avif,webp} + manifest.json (imported, hashed by Vite).
// Never upscales. Prefers a larger recovered original when Phase 2 found one.
import sharp from 'sharp';
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// The recovered copy of the old site (its images and pages), which this one-off import read.
const SOURCE = process.env.ERGLON_SOURCE ?? 'source';
const OUT = join(ROOT, 'src/assets/img');
const assetMap = JSON.parse(readFileSync(join(ROOT, 'scripts/asset-map.json'), 'utf8'));
const recoveredIndexFile = join(SOURCE, 'recovered/images/index.json');
const recovered = existsSync(recoveredIndexFile) ? JSON.parse(readFileSync(recoveredIndexFile, 'utf8')) : {};

/** name -> { id | file, widths, crop?, quality? } */
export const EDITORIAL = {
  'operator-wide': { id: 'A2574', widths: [800, 1280, 1800] },
  'stage-sense': { id: 'A2575', widths: [500, 1000] },
  'stage-process': { id: 'A2576', widths: [500, 1000] },
  'stage-understand': { id: 'A2577', widths: [500, 1000] },
  'market-uav': { id: 'A2578', widths: [200, 400, 800] },
  'market-cuas': { id: 'A2579', widths: [200, 400, 800] },
  'market-defense': { id: 'A2580', widths: [200, 400, 800] },
  'market-robotics': { id: 'A2581', widths: [200, 400, 800] },
  'market-oem': { id: 'A2582', widths: [200, 400, 800] },
  'pixel-lock': { id: 'A2583', widths: [400, 800] },
  'npu-lock': { id: 'A2584', widths: [400, 800] },
  'p640-front': { id: 'A2546', widths: [400, 800] },
  'p640-rear': { id: 'A2547', widths: [400, 800] },
  'p1280': { id: 'A2540', widths: [400, 800] },
  'erg1045': { id: 'A2537', widths: [400, 800] },
  'about-products': { id: 'A2585', widths: [600, 1200] },
  'about-engineering': { id: 'A2586', widths: [500, 1000] },
  // CEO card (recovered from the live page; not in the old site's media library)
  'ceo-portrait': { src: `${SOURCE}/recovered/ceo/images/dr-stantchev-bs.jpg`, widths: [480, 960] },
  'partner-irarm': { src: `${SOURCE}/recovered/ceo/images/irarm-250-150-banner-1.webp`, widths: [250] },
  'partner-xtaz': { src: `${SOURCE}/recovered/ceo/images/xtaz-250-150-1.webp`, widths: [250] },
  'partner-comerg': { src: `${SOURCE}/recovered/ceo/images/comerg-banner-logo-250-150-1.webp`, widths: [250] },
  // The core's stills (npm run render:core): one render per size, each width cut from the smallest that covers it.
  'core-assembled': { renders: { 800: 'src/assets/img/core/core-assembled-800.webp', 1600: 'src/assets/img/core/core-assembled-1600.webp' }, widths: [480, 800, 1120] },
  'core-exploded': { renders: { 800: 'src/assets/img/core/core-exploded-800.webp', 1600: 'src/assets/img/core/core-exploded-1600.webp' }, widths: [800, 1200, 1600] },
};

/** The render to cut a width from: the smallest one at least that wide (the largest otherwise). */
function renderFor(spec, w) {
  const sizes = Object.keys(spec.renders).map(Number).sort((a, b) => a - b);
  const size = sizes.find((s) => s >= w) ?? sizes[sizes.length - 1];
  return join(ROOT, spec.renders[size]);
}

function sourceFor(id) {
  const rec = recovered[id]?.recovered;
  const packFile = join(SOURCE, assetMap[id].file);
  if (rec?.local) {
    const p = join(SOURCE, 'recovered/images', rec.local.replace(/^images\//, ''));
    const p2 = join(SOURCE, 'recovered', rec.local);
    for (const cand of [p, p2]) if (existsSync(cand)) return cand;
  }
  return packFile;
}

async function run() {
  mkdirSync(OUT, { recursive: true });
  for (const f of readdirSync(OUT)) if (/\.(avif|webp|jpg|png)$/.test(f)) rmSync(join(OUT, f));
  const manifest = {};
  for (const [name, spec] of Object.entries(EDITORIAL)) {
    const src = spec.renders ? renderFor(spec, Infinity) : (spec.src ?? (spec.file ? join(ROOT, spec.file) : sourceFor(spec.id)));
    const img = sharp(src, { failOn: 'none' }).rotate();
    const meta = await img.metadata();
    const W = meta.width, H = meta.height;
    const widths = [...new Set(spec.widths.map((w) => Math.min(w, W)))].sort((a, b) => a - b);
    for (const w of widths) {
      const from = spec.renders ? renderFor(spec, w) : src;
      const pipeline = sharp(from, { failOn: 'none' }).rotate().resize({ width: w, withoutEnlargement: true });
      await pipeline.clone().avif({ quality: 52, effort: 6 }).toFile(join(OUT, `${name}-${w}.avif`));
      await pipeline.clone().webp({ quality: 78, effort: 6 }).toFile(join(OUT, `${name}-${w}.webp`));
    }
    const source = spec.id ?? spec.file ?? (spec.renders ? 'npm run render:core' : spec.src.replace(SOURCE + '/', ''));
    const origin = spec.renders ? 'render' : src.includes('/recovered/') ? 'recovered' : 'pack';
    manifest[name] = { w: W, h: H, widths, source, from: origin };
    console.log(name.padEnd(20), `${W}x${H}`, widths.join(','), manifest[name].from);
  }
  writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
