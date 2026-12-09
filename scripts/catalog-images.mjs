// Seed product images: content/catalog/products/*.json "images" ->
// public/assets/catalog/<slug>/<name>.<hash8>.<width>.webp, never upscaled, and content/catalog/images.json.
// Run by hand (npm run seed runs it when images.json is missing or stale); outputs are committed.
import sharp from 'sharp';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, dirname, basename, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// The recovered copy of the old site, for the product pictures' originals.
const SOURCE_DIR = process.env.ERGLON_SOURCE ?? 'source';
const CAT = join(ROOT, 'content/catalog');
const OUT = join(ROOT, 'public/assets/catalog');
const WIDTHS = [480, 960, 1600];

const slugify = (s) => s.toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'image';

export async function buildCatalogImages({ quiet = false } = {}) {
  const files = readdirSync(join(CAT, 'products')).filter((f) => /^[a-z0-9-]+\.json$/.test(f));
  rmSync(OUT, { recursive: true, force: true });
  const manifest = {};
  for (const f of files) {
    const p = JSON.parse(readFileSync(join(CAT, 'products', f), 'utf8'));
    for (const img of p.images) {
      const src = img.src.startsWith('/') ? img.src : join(SOURCE_DIR, img.src);
      const buf = readFileSync(src);
      const hash = createHash('sha1').update(buf).digest('hex').slice(0, 8);
      const name = slugify(basename(src, extname(src)));
      const meta = await sharp(buf, { failOn: 'none' }).metadata();
      const widths = [...new Set(WIDTHS.map((w) => Math.min(w, meta.width)))].sort((a, b) => a - b);
      const dir = join(OUT, p.slug);
      mkdirSync(dir, { recursive: true });
      for (const w of widths) {
        await sharp(buf, { failOn: 'none' }).rotate().resize({ width: w, withoutEnlargement: true }).webp({ quality: 82, effort: 6, alphaQuality: 90 }).toFile(join(dir, `${name}.${hash}.${w}.webp`));
      }
      // Link previews: 1200 x 630 JPEG on the plate's light ground (some networks don't read WebP).
      await sharp(buf, { failOn: 'none' })
        .rotate()
        .resize({ width: 1040, height: 560, fit: 'contain', background: '#eef2f7', withoutEnlargement: true })
        .flatten({ background: '#eef2f7' })
        .extend({ top: 35, bottom: 35, left: 80, right: 80, background: '#eef2f7' })
        .resize({ width: 1200, height: 630, fit: 'contain', background: '#eef2f7' })
        .jpeg({ quality: 82, mozjpeg: true })
        .toFile(join(dir, `${name}.${hash}.og.jpg`));
      const height = Math.round((meta.height * widths[widths.length - 1]) / meta.width);
      manifest[`${p.slug}:${img.src}`] = { base: `/assets/catalog/${p.slug}/${name}.${hash}`, widths, width: widths[widths.length - 1], height };
      if (!quiet) console.log(p.slug.padEnd(36), `${name}.${hash}`, widths.join(','));
    }
  }
  writeFileSync(join(CAT, 'images.json'), JSON.stringify(manifest, null, 1) + '\n');
  return manifest;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  buildCatalogImages().then((m) => console.log(`${Object.keys(m).length} images`), (e) => {
    console.error(e);
    process.exit(1);
  });
}
