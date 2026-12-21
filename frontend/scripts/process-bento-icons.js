// One-time processor: takes the hero desk-object PNGs and produces separate
// *-bento.webp files for the features-bento tile icons, so the hero keeps
// using the untouched originals. Run with: node scripts/process-bento-icons.js
const path = require('path');
const sharp = require('sharp');

const SRC_DIR = path.join(__dirname, '..', 'src', 'images');
const DISPLAY_HEIGHT = 36;
const EXPORT_SCALE = 2;
const TARGET_HEIGHT = DISPLAY_HEIGHT * EXPORT_SCALE; // 72px

const FILES = ['headphonesfinal', 'stickynotefinal', 'coffeecupfinal', 'tabletfinal'];

function makeGrain(width, height, opacity) {
  // Monochrome gaussian-ish noise, centered on mid-gray with a small spread -
  // "very fine" grain. Alpha is uniform so compositing it reads as a fixed
  // low opacity rather than a second contrast pass.
  const a = Math.round(opacity * 255);
  const buf = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const n = Math.round(128 + (Math.random() + Math.random() + Math.random() - 1.5) * 18);
    const v = Math.max(0, Math.min(255, n));
    buf[i * 4] = v;
    buf[i * 4 + 1] = v;
    buf[i * 4 + 2] = v;
    buf[i * 4 + 3] = a;
  }
  return { raw: buf, info: { width, height, channels: 4 } };
}

async function processOne(name) {
  const inPath = path.join(SRC_DIR, `${name}.png`);
  const outPath = path.join(SRC_DIR, `${name}-bento.webp`);

  const base = sharp(inPath).resize({ height: TARGET_HEIGHT, kernel: sharp.kernel.lanczos3 });
  const resizedBuf = await base.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = resizedBuf.info;

  // Feather the alpha edge by ~1px to kill the hard sticker-cutout outline.
  const feathered = await sharp(path.join(SRC_DIR, `${name}.png`))
    .resize({ height: TARGET_HEIGHT, kernel: sharp.kernel.lanczos3 })
    .ensureAlpha()
    .extractChannel('alpha')
    .blur(0.6)
    .raw()
    .toBuffer();

  // Color grade the RGB: -15% saturation, slight warm shift, +5% contrast,
  // shadows/highlights rolled off a touch (less glossy) via gamma.
  const CONTRAST = 1.05;
  const pivotOffset = 128 * (1 - CONTRAST);
  const graded = await sharp(path.join(SRC_DIR, `${name}.png`))
    .resize({ height: TARGET_HEIGHT, kernel: sharp.kernel.lanczos3 })
    .removeAlpha()
    .modulate({ saturation: 0.85 })
    .linear(
      [CONTRAST, CONTRAST, CONTRAST],
      [pivotOffset + 3, pivotOffset, pivotOffset - 3],
    )
    .gamma(1.08)
    .toBuffer();

  const grain = makeGrain(width, height, 0.05);

  const withGrain = await sharp(graded)
    .composite([{ input: grain.raw, raw: grain.info, blend: 'overlay' }])
    .toBuffer();

  // Strip the overlay blend's spurious alpha (a uniform leak of the grain's
  // opacity) and materialize to a plain RGB buffer before joining the real
  // feathered alpha - chaining removeAlpha+joinChannel on one lazy pipeline
  // mis-tracks the channel count.
  const rgbOnly = await sharp(withGrain).removeAlpha().toBuffer();

  await sharp(rgbOnly)
    .joinChannel(feathered, { raw: { width, height, channels: 1 } })
    .webp({ quality: 92, alphaQuality: 90 })
    .toFile(outPath);

  console.log(`${name}: ${width}x${height} -> ${path.relative(process.cwd(), outPath)}`);
}

(async () => {
  for (const f of FILES) {
    await processOne(f);
  }
})().catch(err => {
  console.error(err);
  process.exit(1);
});
