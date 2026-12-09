// npm run og: the share cards and the icons. Run by hand after changing the logo, the
// assembled-core still or a hero string; commit the output (public/og/, public/icons/, public/favicon.*,
// public/site.webmanifest). `npm run build` never needs a browser.
//
//   Open Graph cards, 1200 × 630 JPEG, the assembled-core still on --void with the text in the display face:
//     public/og/home-<lang>.jpg      the home page: its heading and the hero's line
//     public/og/default-<lang>.jpg   every other page without a picture of its own: the positioning line
//   Product pages use the product's primary image (the publisher), posts their own image.
//
//   Icons, drawn from the logo's cube mark (src/components/Logo.tsx):
//     public/favicon.svg, public/favicon.ico (16, 32, 48), public/icons/apple-touch-icon.png (180),
//     public/icons/icon-192.png, icon-512.png, icon-maskable-512.png, erglon-logo-512.png (the JSON-LD logo),
//     public/site.webmanifest
import { chromium } from 'playwright';
import sharp from 'sharp';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const PUB = join(ROOT, 'public');
const LANGS = ['en', 'fr', 'de', 'uk', 'it', 'es', 'bg'];
const VOID = '#05080d';

// ---------- the mark ----------
const MARK_PATHS = [
  ['M9.5 31V20A10.5 10.5 0 0 1 20 9.5H31', 'b'],
  ['M33 9.5H44A10.5 10.5 0 0 1 54.5 20V31', 's'],
  ['M54.5 33V44A10.5 10.5 0 0 1 44 54.5H33', 'o'],
  ['M31 54.5H20A10.5 10.5 0 0 1 9.5 44V33', 'd'],
];
const GRADIENTS = `
  <linearGradient id="b" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#2a6fd6"/><stop offset="1" stop-color="#7cb4f6"/></linearGradient>
  <linearGradient id="s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e3e8ee"/><stop offset="1" stop-color="#8d97a3"/></linearGradient>
  <linearGradient id="o" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6a24c"/><stop offset="1" stop-color="#e2661c"/></linearGradient>
  <linearGradient id="d" x1="1" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#c6ccd4"/><stop offset="1" stop-color="#6f7884"/></linearGradient>`;

/** The mark in a square of `size`, filling `scale` of it, on `bg` (or transparent). */
function markSvg(size, scale = 1, bg = null) {
  const s = (size * scale) / 64;
  const off = (size - 64 * s) / 2;
  const paths = MARK_PATHS.map(([d, g]) => `<path d="${d}" stroke="url(#${g})"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><defs>${GRADIENTS}</defs>${
    bg ? `<rect width="${size}" height="${size}" fill="${bg}"/>` : ''
  }<g transform="translate(${off} ${off}) scale(${s})" fill="none" stroke-width="9">${paths}</g></svg>`;
}

/** An .ico holding PNG images (supported by every current browser). */
function ico(pngs) {
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, e);
    header.writeUInt8(size >= 256 ? 0 : size, e + 1);
    header.writeUInt16LE(1, e + 4); // colour planes
    header.writeUInt16LE(32, e + 6); // bits per pixel
    header.writeUInt32LE(data.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...pngs.map((p) => p.data)]);
}

async function icons() {
  mkdirSync(join(PUB, 'icons'), { recursive: true });
  // The favicon: the mark alone, slightly larger than in the logo so it reads at 16 px.
  writeFileSync(join(PUB, 'favicon.svg'), markSvg(64, 1.12) + '\n');
  const png = (svg) => sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
  const sizes = [16, 32, 48];
  writeFileSync(join(PUB, 'favicon.ico'), ico(await Promise.all(sizes.map(async (size) => ({ size, data: await png(markSvg(size, 1.12)) })))));
  // On a dark plate: iOS rounds the corners itself; maskable icons keep the mark inside the 80% safe zone.
  writeFileSync(join(PUB, 'icons/apple-touch-icon.png'), await png(markSvg(180, 0.72, VOID)));
  writeFileSync(join(PUB, 'icons/icon-192.png'), await png(markSvg(192, 0.78, VOID)));
  writeFileSync(join(PUB, 'icons/icon-512.png'), await png(markSvg(512, 0.78, VOID)));
  writeFileSync(join(PUB, 'icons/icon-maskable-512.png'), await png(markSvg(512, 0.6, VOID)));
  // The JSON-LD logo: search engines show it on white, so the mark alone, transparent.
  writeFileSync(join(PUB, 'icons/erglon-logo-512.png'), await png(markSvg(512, 0.9)));
  const manifest = {
    name: 'ERGLON',
    short_name: 'ERGLON',
    description: 'EU/NATO-made thermal imaging and edge-AI components.',
    start_url: '/',
    scope: '/',
    display: 'browser',
    background_color: VOID,
    theme_color: VOID,
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
  writeFileSync(join(PUB, 'site.webmanifest'), JSON.stringify(manifest, null, 2) + '\n');
  console.log('icons: favicon.svg, favicon.ico, apple-touch-icon, 192, 512, maskable, logo; site.webmanifest');
}

// ---------- the share cards ----------
const fontUrl = (file) => `data:font/woff2;base64,${readFileSync(join(ROOT, file)).toString('base64')}`;
const FS = 'node_modules/@fontsource-variable';
// One family per subset, chained: each character comes from the first file that has it. The Cyrillic display and
// text files are the project's own, picked by the lang attribute.
const FACES = [
  ['D1', `${FS}/sofia-sans-condensed/files/sofia-sans-condensed-latin-wght-normal.woff2`],
  ['D2', `${FS}/sofia-sans-condensed/files/sofia-sans-condensed-latin-ext-wght-normal.woff2`],
  ['D3', 'src/assets/fonts/sofia-sans-condensed-cyrillic-wght-normal.woff2'],
  ['D4', `${FS}/sofia-sans-condensed/files/sofia-sans-condensed-cyrillic-ext-wght-normal.woff2`],
  ['T1', `${FS}/sofia-sans/files/sofia-sans-latin-wght-normal.woff2`],
  ['T2', `${FS}/sofia-sans/files/sofia-sans-latin-ext-wght-normal.woff2`],
  ['T3', 'src/assets/fonts/sofia-sans-cyrillic-wght-normal.woff2'],
  ['M1', `${FS}/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2`],
  ['M2', `${FS}/jetbrains-mono/files/jetbrains-mono-cyrillic-wght-normal.woff2`],
];
const FONT_CSS = FACES.map(([name, file]) => `@font-face{font-family:${name};src:url(${fontUrl(file)}) format('woff2');font-weight:100 900;}`).join('\n');

const LOGO = `<svg viewBox="0 0 352 64" width="264" height="48" aria-hidden="true">
  <g fill="none" stroke-width="9"><path d="M9.5 31V20A10.5 10.5 0 0 1 20 9.5H31" stroke="#3f86e6"/><path d="M33 9.5H44A10.5 10.5 0 0 1 54.5 20V31" stroke="#c3cad3"/><path d="M54.5 33V44A10.5 10.5 0 0 1 44 54.5H33" stroke="#ec8b34"/><path d="M31 54.5H20A10.5 10.5 0 0 1 9.5 44V33" stroke="#8d97a3"/></g>
  <g transform="translate(0 6)" fill="none" stroke="#f2f6fa" stroke-width="8" stroke-linejoin="miter" stroke-miterlimit="10">
    <path d="M112 4H82V36H112M82 20H108"/><path d="M125 40V4H147A8 8 0 0 1 155 12V14A8 8 0 0 1 147 22H125M141 22L155 40"/>
    <path d="M206 4H180A8 8 0 0 0 172 12V28A8 8 0 0 0 180 36H198A8 8 0 0 0 206 28V20H190"/><path d="M223 0V36H251"/>
    <path d="M272 4H290A8 8 0 0 1 298 12V28A8 8 0 0 1 290 36H272A8 8 0 0 1 264 28V12A8 8 0 0 1 272 4Z"/>
    <path d="M311 40V0H320L341 27V0H349V40H340L319 13V40Z" fill="#f2f6fa" stroke="none"/>
  </g></svg>`;

function card({ lang, title, line, tags, core, big }) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><style>
${FONT_CSS}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:1200px;height:630px;background:${VOID};overflow:hidden}
body{position:relative;color:#f2f6fa;font-family:T1,T2,T3,sans-serif}
.bg{position:absolute;inset:0;background:radial-gradient(60% 75% at 80% 48%,rgba(70,127,247,.2),transparent 70%),radial-gradient(35% 45% at 88% 78%,rgba(236,139,52,.12),transparent 70%)}
.grid{position:absolute;inset:0;background-image:linear-gradient(rgba(140,155,176,.07) 1px,transparent 1px),linear-gradient(90deg,rgba(140,155,176,.07) 1px,transparent 1px);background-size:24px 24px;-webkit-mask-image:radial-gradient(80% 80% at 72% 50%,#000,transparent)}
.core{position:absolute;right:28px;top:50%;width:520px;height:520px;transform:translateY(-50%)}
.core img{width:100%;height:100%;object-fit:contain}
.brk i{position:absolute;width:22px;height:22px;border:0 solid #06d9fa}
.brk i:nth-child(1){left:-6px;top:-6px;border-top-width:2px;border-left-width:2px}
.brk i:nth-child(2){right:-6px;top:-6px;border-top-width:2px;border-right-width:2px}
.brk i:nth-child(3){right:-6px;bottom:-6px;border-bottom-width:2px;border-right-width:2px}
.brk i:nth-child(4){left:-6px;bottom:-6px;border-bottom-width:2px;border-left-width:2px}
.text{position:absolute;left:64px;top:56px;bottom:56px;width:620px;display:flex;flex-direction:column}
.title{margin-top:auto;font-family:D1,D2,D3,D4,sans-serif;font-weight:${big ? 800 : 700};text-transform:uppercase;line-height:.9;letter-spacing:-.005em;overflow-wrap:break-word}
.line{margin-top:22px;font-family:D1,D2,D3,D4,sans-serif;font-weight:600;font-size:22px;letter-spacing:.04em;text-transform:uppercase;color:#c9d3e0;line-height:1.25}
.tags{margin-top:18px;font-family:M1,M2,monospace;font-size:15px;letter-spacing:.12em;text-transform:uppercase;color:#06d9fa}
.rule{position:absolute;left:64px;right:64px;bottom:0;height:4px;background:linear-gradient(90deg,#467ff7,#06d9fa 55%,#ec8b34)}
</style></head><body>
<div class="bg"></div><div class="grid"></div>
<div class="core"><img src="${core}" alt=""><span class="brk"><i></i><i></i><i></i><i></i></span></div>
<div class="text">${LOGO}<h1 class="title" id="t">${esc(title)}</h1><p class="line">${esc(line)}</p><p class="tags">${esc(tags)}</p></div>
<div class="rule"></div>
<script>
  // The largest size at which the heading fits its box in at most ${big ? 3 : 4} lines, without breaking a word.
  // (After every face has loaded: measured with a fallback font, the sizes would be wrong.)
  Promise.all([...document.fonts].map((f) => f.load())).then(() => {
    const t = document.getElementById('t');
    const max = ${big ? 92 : 64}, min = 34, lines = ${big ? 3 : 4};
    // No word may break: each must fit the box's width on its own.
    t.style.overflowWrap = 'normal';
    let size = max;
    const fits = () => t.scrollWidth <= t.clientWidth + 1 && t.getBoundingClientRect().height <= size * 0.9 * lines + 4;
    for (; size > min; size -= 2) {
      t.style.fontSize = size + 'px';
      if (fits()) break;
    }
    t.style.fontSize = size + 'px';
    window.__done = true;
  });
</script></body></html>`;
}

async function cards() {
  mkdirSync(join(PUB, 'og'), { recursive: true });
  const core = `data:image/png;base64,${(await sharp(join(ROOT, 'src/assets/img/core/core-assembled-800.webp')).resize(560).png().toBuffer()).toString('base64')}`;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  try {
    for (const lang of LANGS) {
      const hero = JSON.parse(readFileSync(join(ROOT, `src/i18n/${lang}/home.json`), 'utf8')).hero;
      const tags = hero.badges1.join(' · ');
      const line = hero.line.replace(/\s*•\s*/g, ' · ');
      for (const [name, title, big] of [
        ['home', hero.title, true],
        ['default', hero.sub, false],
      ]) {
        // Names like C-UAS never break at their hyphen.
        const nb = (t) => t.replace(/\b([A-Z]{1,4})-([A-Z]{2,})\b/g, '$1\u2011$2');
        await page.setContent(card({ lang, title: nb(title), line: nb(line), tags, core, big }), { waitUntil: 'load' });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForFunction(() => window.__done);
        const shot = await page.screenshot({ type: 'png' });
        const file = join(PUB, 'og', `${name}-${lang}.jpg`);
        await sharp(shot).jpeg({ quality: 84, mozjpeg: true }).toFile(file);
        console.log(`${file.replace(ROOT + '/', '')}  ${(readFileSync(file).length / 1024).toFixed(0)} KB`);
      }
    }
  } finally {
    await browser.close();
  }
}

await icons();
await cards();
