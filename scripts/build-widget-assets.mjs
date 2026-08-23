// ── Widget art pipeline ──────────────────────────────────────────────
// Regenerates the shipped widget PNGs from the untouched originals in
// assets/widget-src/. Re-runnable: it always reads the sources, never its own
// output, so running it twice cannot compound the effect.
//
//   node scripts/build-widget-assets.mjs
//
// Two transforms:
//   1. widget-frost.png  — the glass texture, thinned down. It sat around 13%
//      mean alpha over an already-white gradient, which read as milky plastic
//      rather than frost.
//   2. widget-preview-*.png — the launcher picker art. These were fully opaque
//      rectangles whose rounded corners were *painted* in the wallpaper's
//      lavender, so the picker showed a square block. Punching the corners out
//      to real transparency lets the launcher's own background show through.
//
// The preview PNGs are also copied into android/app/src/main/res/drawable/,
// which is where the react-native-android-widget config plugin puts them at
// prebuild time — so a plain gradle build picks the new art up without
// re-running prebuild.

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { PNG } from 'pngjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'assets', 'widget-src');
const OUT = path.join(ROOT, 'assets');
const RES = path.join(ROOT, 'android', 'app', 'src', 'main', 'res', 'drawable');

/** How much of the frost texture survives. 1 = unchanged, 0 = invisible. */
const FROST_ALPHA_SCALE = 0.45;

/** Below this colour distance a pixel is pure backdrop, whatever the art. */
const BG_EXACT = 6;

/**
 * Upper bound on the fill threshold, for art where card and backdrop are
 * nowhere near each other (the dark previews are ~237 apart).
 */
const BG_MATCH_CAP = 45;

/**
 * Fraction of the card's *closest* approach to the backdrop that the fill is
 * allowed to use. The light card gets within 40 of the lavender, so a fixed
 * threshold of 45 let the fill walk straight through the card edge and eat a
 * quarter of the image. Deriving it per image keeps a safe margin either way.
 */
const BG_MATCH_RATIO = 0.6;

/** How far the antialiased edge ramp is allowed to reach, in pixels. */
const FEATHER_DEPTH = 3;

const PREVIEWS = [
  ['widget-preview-all.png', 'allsalah_preview.png'],
  ['widget-preview-all-light.png', 'allsalahlight_preview.png'],
  ['widget-preview-next.png', 'nextsalah_preview.png'],
  ['widget-preview-next-light.png', 'nextsalahlight_preview.png'],
];

const read = (p) => PNG.sync.read(fs.readFileSync(p));
const write = (p, png) => fs.writeFileSync(p, PNG.sync.write(png));

/**
 * Punch the painted-in backdrop out of the corners.
 *
 * The corners are drawn as squircles, not circular arcs — a geometric
 * rounded-rect mask sits visibly inside them at the top and outside at the
 * bottom, leaving a lavender fringe either way. So the mask is taken from the
 * art instead: flood-fill inward from the four corners through pixels that
 * match the backdrop colour, and clear whatever the fill reaches.
 *
 * Flood fill rather than a plain colour key because it can only ever remove
 * backdrop that is *connected to the outside* — a card pixel that happens to
 * be close to lavender is unreachable and survives.
 *
 * Returns how many pixels were cleared, purely so the build can report it.
 */
function punchCorners(png) {
  const { width, height, data } = png;
  const bg = [data[0], data[1], data[2]];
  const dist = (p) => {
    const i = p * 4;
    return Math.hypot(data[i] - bg[0], data[i + 1] - bg[1], data[i + 2] - bg[2]);
  };

  // How close the card ever gets to the backdrop, measured along the straight
  // edges — those are card by definition, corners aside.
  const inset = Math.round(Math.min(width, height) * 0.2);
  let nearest = Infinity;
  for (let x = inset; x < width - inset; x++) {
    nearest = Math.min(nearest, dist(x), dist((height - 1) * width + x));
  }
  for (let y = inset; y < height - inset; y++) {
    nearest = Math.min(nearest, dist(y * width), dist(y * width + width - 1));
  }

  const match = Math.min(BG_MATCH_CAP, nearest * BG_MATCH_RATIO);
  const ceil = Math.max(match, nearest * 0.9);

  const outside = new Uint8Array(width * height);
  const stack = [0, width - 1, (height - 1) * width, height * width - 1];

  while (stack.length) {
    const p = stack.pop();
    if (outside[p] || dist(p) >= match) continue;
    outside[p] = 1;

    const x = p % width;
    const y = (p - x) / width;
    if (x > 0) stack.push(p - 1);
    if (x < width - 1) stack.push(p + 1);
    if (y > 0) stack.push(p - width);
    if (y < height - 1) stack.push(p + width);
  }

  // Ring out from the cleared region so the card's antialiased edge fades
  // rather than ending on a hard, still-lavender-tinted pixel.
  const depth = new Int8Array(width * height).fill(-1);
  let frontier = [];
  for (let p = 0; p < outside.length; p++) if (outside[p]) frontier.push(p);

  for (let d = 1; d <= FEATHER_DEPTH && frontier.length; d++) {
    const next = [];
    for (const p of frontier) {
      const x = p % width;
      const y = (p - x) / width;
      const neighbours = [];
      if (x > 0) neighbours.push(p - 1);
      if (x < width - 1) neighbours.push(p + 1);
      if (y > 0) neighbours.push(p - width);
      if (y < height - 1) neighbours.push(p + width);
      for (const q of neighbours) {
        if (outside[q] || depth[q] !== -1) continue;
        depth[q] = d;
        next.push(q);
      }
    }
    frontier = next;
  }

  let cleared = 0;
  for (let p = 0; p < outside.length; p++) {
    const i = p * 4;
    if (outside[p]) {
      data[i + 3] = 0;
      cleared++;
      continue;
    }
    if (depth[p] === -1) continue;
    const t = Math.max(0, Math.min(1, (dist(p) - BG_EXACT) / (ceil - BG_EXACT)));
    if (t < 1) data[i + 3] = Math.round(data[i + 3] * t);
  }

  return { cleared, match, nearest };
}

function thinAlpha(png, scale) {
  const { data } = png;
  for (let i = 3; i < data.length; i += 4) {
    data[i] = Math.round(data[i] * scale);
  }
  return png;
}

// ── frost ────────────────────────────────────────────────────────────
{
  const png = thinAlpha(read(path.join(SRC, 'widget-frost.png')), FROST_ALPHA_SCALE);
  write(path.join(OUT, 'widget-frost.png'), png);
  console.log(`frost      alpha x${FROST_ALPHA_SCALE}`);
}

// ── previews ─────────────────────────────────────────────────────────
for (const [name, resName] of PREVIEWS) {
  const png = read(path.join(SRC, name));
  const { cleared, match, nearest } = punchCorners(png);
  const pct = ((cleared / (png.width * png.height)) * 100).toFixed(2);
  const buf = PNG.sync.write(png);
  fs.writeFileSync(path.join(OUT, name), buf);
  fs.writeFileSync(path.join(RES, resName), buf);
  console.log(
    `${name.padEnd(30)} cleared ${pct.padStart(5)}%  ` +
    `(card gap ${nearest.toFixed(0)}, threshold ${match.toFixed(0)})  -> ${resName}`,
  );
}
