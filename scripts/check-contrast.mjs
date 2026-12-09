// npm run check:contrast: every text/background pair the design uses meets WCAG AA:
// 4.5:1 for text, 3:1 for large text, focus rings and meaningful graphics (brackets, list markers).
// Colours come from src/styles/tokens.css, so a change of palette is checked too. The rendered pages are also
// checked by axe in the end-to-end tests; this catches a bad pair before anything is built.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const tokens = Object.fromEntries(
  [...readFileSync(join(ROOT, 'src/styles/tokens.css'), 'utf8').matchAll(/--color-([a-z-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2]]),
);
const color = (c) => {
  const hex = tokens[c] ?? c;
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`unknown colour ${c}`);
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
};
const lum = (rgb) => {
  const [r, g, b] = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
};

const DARK = ['void', 'night', 'armor', 'steel'];
const TEXT = 4.5;
const LARGE = 3; // large text (24 px, or 18.7 px bold), focus rings, graphics that carry meaning
/** [foreground, backgrounds, minimum, where it is used] */
const PAIRS = [
  ['white', DARK, TEXT, 'headings, buttons'],
  ['mist', DARK, TEXT, 'body text'],
  ['fog', DARK, TEXT, 'secondary text, labels'],
  ['cyan', DARK, TEXT, 'telemetry, eyebrows, active states'],
  ['heat', ['void', 'night', 'armor'], TEXT, 'heat eyebrows, news language tag, admin "required" marks'],
  ['lock', ['void', 'night', 'armor'], TEXT, 'success messages'],
  ['#8fb3ff', DARK, TEXT, 'links in text on dark surfaces'],
  ['#ff8a8a', ['void', 'night', 'armor'], TEXT, 'form errors'],
  ['#7d8ba0', ['void', 'night', 'armor'], TEXT, 'form placeholders'],
  ['white', ['blue-deep', 'blue-dark'], TEXT, 'filled buttons (normal and hover)'],
  ['blue', DARK, LARGE, 'focus rings, list markers, key lines'],
  ['lock', DARK, LARGE, 'target-lock brackets'],
  ['ink', ['paper', 'white'], TEXT, 'text on paper (specification sheets, legal pages)'],
  ['ink-soft', ['paper', 'white'], TEXT, 'secondary text on paper'],
  ['blue-dark', ['paper', 'white'], TEXT, 'links, numbers and eyebrows on paper'],
  ['#b3261e', ['paper', 'white'], TEXT, 'form errors on paper'],
  ['#ffb0b0', ['armor', 'steel'], TEXT, 'admin: danger buttons'],
  ['#ff9b9b', ['void', 'armor', 'steel'], TEXT, 'admin: errors'],
  ['#9dbcff', ['void', 'armor', 'steel'], TEXT, 'admin: links'],
];

let failed = 0;
const rows = [];
for (const [fg, bgs, min, where] of PAIRS) {
  for (const bg of bgs) {
    const r = ratio(color(fg), color(bg));
    const ok = r >= min;
    if (!ok) failed++;
    rows.push(`${ok ? '  ok' : '  ✗ '} ${fg.padEnd(10)} on ${bg.padEnd(10)} ${r.toFixed(2).padStart(5)} (needs ${min})  ${where}`);
  }
}
if (failed || process.argv.includes('--verbose')) console.log(rows.join('\n'));
console.log(`check:contrast: ${rows.length} pairs, ${failed ? `${failed} below WCAG AA` : 'all meet WCAG AA'}`);
process.exit(failed ? 1 : 0);
