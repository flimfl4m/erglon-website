// Contact sheet for a tall screenshot: cuts it into columns side by side, so a whole phone page fits in one image.
//   node scripts/sheet.mjs <in.png> [out.png] [--height 1800]
import sharp from 'sharp';

const argv = process.argv.slice(2);
const opt = (name, def) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : def);
const files = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && argv[i - 1].startsWith('--')));
const [input, output = input.replace(/\.png$/, '.sheet.png')] = files;
if (!input) throw new Error('usage: node scripts/sheet.mjs <in.png> [out.png] [--height 1800]');
const H = Number(opt('height', 1800));
const GAP = 12;

const { width, height } = await sharp(input).metadata();
const cols = Math.ceil(height / H);
const pieces = await Promise.all(
  Array.from({ length: cols }, (_, i) => sharp(input).extract({ left: 0, top: i * H, width, height: Math.min(H, height - i * H) }).toBuffer()),
);
await sharp({ create: { width: cols * width + (cols - 1) * GAP, height: Math.min(H, height), channels: 3, background: '#3a3f47' } })
  .composite(pieces.map((input, i) => ({ input, left: i * (width + GAP), top: 0 })))
  .png()
  .toFile(output);
console.log(`${output}: ${cols} column(s)`);
