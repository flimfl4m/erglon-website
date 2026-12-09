// The exploded core's three tiers: the full tier at five points of its scroll, the still
// tier under reduced motion and without WebGL, and the no-JavaScript tier. Pictures of the five points go into the
// test report.
import { test, expect, type Page } from '@playwright/test';
import sharp from 'sharp';
import { watch, ready, noProblems } from './helpers';

const STAGE_JS = /\/assets\/stage-[\w-]+\.js$/;

/** Where the core's scroll timeline starts and ends (coreStage.ts: the track, less the stage's height). */
async function coreRange(page: Page): Promise<{ start: number; end: number }> {
  return page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('[data-core-scroll]')!;
    const track = root.querySelector<HTMLElement>('[data-core-track]')!.getBoundingClientRect();
    const stageH = parseFloat(getComputedStyle(root).getPropertyValue('--stage-h')) || innerHeight;
    return { start: track.top + scrollY, end: track.bottom + scrollY - stageH };
  });
}

/** The spread of grey levels in a picture: near 0 for a blank canvas. */
async function spread(png: Buffer): Promise<number> {
  const { channels } = await sharp(png).greyscale().stats();
  return channels[0].stdev;
}

test('@desktop the full tier: three.js waits for the visitor, then the core comes apart over five points of the scroll', async ({ page }, info) => {
  const problems = await watch(page);
  const stageLoads: string[] = [];
  page.on('request', (r) => {
    if (STAGE_JS.test(r.url())) stageLoads.push(r.url());
  });
  await page.goto('/');
  await ready(page);
  const root = page.locator('[data-core-scroll]');
  await expect(root).toHaveClass(/is-armed/);
  await page.waitForLoadState('load');
  await page.waitForTimeout(600);
  expect(stageLoads, 'three.js does not load before the visitor does anything').toEqual([]);

  await page.mouse.move(300, 300);
  await page.mouse.move(340, 330);
  await expect(root).toHaveClass(/is-live/, { timeout: 30_000 });
  expect(stageLoads.length, 'three.js loaded after the first gesture').toBeGreaterThan(0);

  const { start, end } = await coreRange(page);
  expect(end - start, 'the core has room to come apart').toBeGreaterThan(1000);
  // Five points of the story (three/core/pose.ts): assembled as in the hero; the optics locked on; three parts
  // labelled; fully exploded with all seven labels (EXPLODED_PROGRESS); the end, labels off as the stages take over.
  const POINTS = [
    { p: 0, locked: 0 },
    { p: 0.3, locked: 1 },
    { p: 0.5, locked: 3 },
    { p: 0.82, locked: 7 },
    { p: 1, locked: 0 },
  ];
  const locked: number[] = [];
  for (const { p } of POINTS) {
    await page.evaluate((y) => window.scrollTo(0, y), Math.round(start + (end - start) * p));
    await page.waitForTimeout(1400); // the timeline's scrub (0.6 s) and the smooth scroll settle
    locked.push(await page.locator('[data-core-parts] .core-part.is-locked').count());
    const shot = await page.screenshot();
    await info.attach(`core at ${p * 100}%`, { body: shot, contentType: 'image/png' });
    const canvas = await page.locator('[data-core-canvas] canvas').screenshot();
    expect(await spread(canvas), `the canvas draws the core at ${p * 100}%`).toBeGreaterThan(4);
  }
  expect(locked, 'labels lock on in turn, all seven when fully exploded, and switch off at the end').toEqual(POINTS.map((x) => x.locked));
  noProblems(problems);
});

test.describe('under reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('the still tier: the exploded still and the parts as a list, and three.js never loads', async ({ page }) => {
    const problems = await watch(page);
    const stageLoads: string[] = [];
    page.on('request', (r) => {
      if (STAGE_JS.test(r.url())) stageLoads.push(r.url());
    });
    await page.goto('/');
    await ready(page);
    await page.mouse.move(200, 200);
    await page.mouse.move(260, 240);
    const root = page.locator('[data-core-scroll]');
    await expect(root).not.toHaveClass(/is-armed/);
    const still = page.locator('[data-core-still] img');
    await still.scrollIntoViewIfNeeded();
    await expect(still).toBeVisible();
    expect(await still.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    const parts = page.locator('[data-core-parts] .core-part');
    expect(await parts.count()).toBeGreaterThanOrEqual(7);
    for (const li of await parts.all()) await expect(li).toBeVisible();
    await expect(page.locator('[data-core-stages] [data-stage]')).toHaveCount(3);
    await page.waitForTimeout(800);
    expect(stageLoads, 'three.js never loads under reduced motion').toEqual([]);
    noProblems(problems);
  });
});

test('without WebGL: the still tier comes back at the first gesture, and three.js never loads', async ({ page }) => {
  // As in a browser that has the API but refuses a context (WebGL turned off, a blocklisted GPU, Firefox headless).
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      if (/webgl/i.test(type)) return null;
      return (getContext as (...a: unknown[]) => RenderingContext | null).call(this, type, ...rest);
    } as typeof getContext;
  });
  const problems = await watch(page);
  const stageLoads: string[] = [];
  page.on('request', (r) => {
    if (STAGE_JS.test(r.url())) stageLoads.push(r.url());
  });
  await page.goto('/');
  await ready(page);
  const root = page.locator('[data-core-scroll]');
  await expect(root).toHaveClass(/is-armed/);
  await page.mouse.move(200, 200);
  await page.mouse.move(260, 240);
  await expect(root).not.toHaveClass(/is-armed/);
  await expect(root).not.toHaveClass(/is-live/);
  const still = page.locator('[data-core-still] img');
  await still.scrollIntoViewIfNeeded();
  await expect(still).toBeVisible();
  for (const li of await page.locator('[data-core-parts] .core-part').all()) await expect(li).toBeVisible();
  await page.waitForTimeout(800);
  expect(stageLoads, 'three.js is not downloaded when it could not draw').toEqual([]);
  noProblems(problems);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the no-JavaScript tier: the stills, the parts list, and contact details where forms would be', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).not.toHaveClass(/\bjs\b/);
    await expect(page.locator('.hero__core img')).toBeVisible();
    const still = page.locator('[data-core-still] img');
    await still.scrollIntoViewIfNeeded();
    await expect(still).toBeVisible();
    for (const li of await page.locator('[data-core-parts] .core-part').all()) await expect(li).toBeVisible();
    await expect(page.locator('.no-js-only').first()).toBeVisible();
    for (const el of await page.locator('.needs-js').all()) await expect(el).toBeHidden();
    // A product page: its details and the contact details are all there.
    await page.goto('/product/truvision-640-pro/');
    await expect(page.locator('main h1')).toHaveText(/TruVision 640 PRO/i);
    await expect(page.locator('[data-details] table').first()).toBeVisible();
    await expect(page.locator('#quote .no-js-only')).toBeVisible();
  });
});
