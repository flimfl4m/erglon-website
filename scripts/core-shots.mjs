// The exploded core at given points of its timeline, on desktop and on a phone: scrolls the home page with motion on and WebGL (SwiftShader in headless Chromium), waits for the scrub
// to settle, and saves the screen. Shots: qa/screens/core/<lang>-<device>-<progress>.png.
//   node scripts/core-shots.mjs [--at 0,0.25,0.5,0.75,1] [--devices desktop,phone] [--langs en] [--base URL]
import { chromium, devices } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const argv = process.argv.slice(2);
const arg = (name, def) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : def);
const BASE = arg('base', `http://127.0.0.1:${process.env.PORT || 4530}`);
const AT = arg('at', '0,0.25,0.5,0.75,1').split(',').map(Number);
const DEVICES = arg('devices', 'desktop,phone').split(',');
const LANGS = arg('langs', 'en').split(',');
const OUT = join(ROOT, 'qa/screens/core');
mkdirSync(OUT, { recursive: true });

const PROFILES = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  laptop: { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 },
  phone: { ...devices['Pixel 7'], deviceScaleFactor: 2 },
};

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = false;
for (const device of DEVICES) {
  const errors = [];
  for (const lang of LANGS) {
    // A browser in the page's language, so the "also available in English" suggestion stays away.
    const ctx = await browser.newContext({ ...PROFILES[device], reducedMotion: 'no-preference', locale: lang });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${BASE}${lang === 'en' ? '/' : `/${lang}/`}`, { waitUntil: 'networkidle' });
    await page.locator('.core-scroll.is-armed').waitFor({ timeout: 15_000 });
    // three.js waits for a gesture: give it one.
    if (device === 'phone') await page.evaluate(() => window.dispatchEvent(new Event('touchstart')));
    else await page.mouse.move(700, 450);
    await page.locator('.core-scroll.is-live').waitFor({ timeout: 30_000 });
    for (const p of AT) {
      await page.evaluate((p) => {
        const track = document.querySelector('[data-core-track]');
        const stage = document.querySelector('[data-core-stage]');
        const top = track.getBoundingClientRect().top + window.scrollY;
        const dist = track.offsetHeight - stage.offsetHeight;
        window.scrollTo(0, Math.round(top + p * dist));
      }, p);
      await page.waitForTimeout(2200); // the scrub (0.6 s) and a frame or two
      const file = join(OUT, `${lang}-${device}-${String(p).replace('.', '_')}.png`);
      await page.screenshot({ path: file });
      console.log(file.replace(ROOT + '/', ''));
    }
    await ctx.close();
  }
  if (errors.length) {
    failed = true;
    console.error(`${device}: page errors:\n  ${errors.join('\n  ')}`);
  }
}
await browser.close();
process.exit(failed ? 1 : 0);
