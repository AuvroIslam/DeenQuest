// ── Story feed bundle ─────────────────────────────────────────────────────
// Copies the micro stories from the story desk (../storyFeed) into the app and
// into docs/feed/v1 (served by GitHub Pages; the app downloads it):
//   src/data/feed/stories.json   the cards, trimmed to what the app shows
//   src/data/feed/images.ts      static require() map (Metro needs literals)
//   assets/feed/<id>.jpg         1200×800 JPEGs from the 1536×1024 ChatGPT PNGs
//
// Only cards that already have an illustration are included, so re-run it
// after more images land:   node scripts/build-feed.mjs
//
// The pillars are interleaved (question, story, why, ...) so the feed never
// runs five hard questions in a row.

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import Jimp from 'jimp-compact';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DESK = path.resolve(ROOT, '..', 'storyFeed', 'content');
const MICRO = path.join(DESK, 'micro');
const IMAGES = path.join(DESK, 'images');
// Translations written by storyFeed/scripts/translate.mjs, one folder per language.
const I18N = path.join(DESK, 'micro-i18n');
const LANGS = ['bn', 'hi', 'ur', 'id', 'ar', 'fa'];

/** The translated title, micro story, body and lesson for each language that has one. */
function translationsFor(id, paragraphs) {
  const out = {};
  for (const lang of LANGS) {
    const file = path.join(I18N, lang, `${id}.json`);
    if (!fs.existsSync(file)) continue;
    const tr = JSON.parse(fs.readFileSync(file, 'utf8'));
    // A translation that lost or gained paragraphs is skipped, not shown half-right.
    if (!tr.title || !tr.micro || !Array.isArray(tr.body) || tr.body.length !== paragraphs) continue;
    // The English was rewritten after this translation was made; show English instead.
    if (tr.model === 'stale-en-changed') continue;
    out[lang] = { title: tr.title, micro: tr.micro, body: tr.body, lesson: tr.lesson ?? '' };
  }
  return out;
}
const OUT_DATA = path.join(ROOT, 'src', 'data', 'feed');
const OUT_IMG = path.join(ROOT, 'assets', 'feed');

fs.mkdirSync(OUT_DATA, { recursive: true });
fs.mkdirSync(OUT_IMG, { recursive: true });

const cards = fs
  .readdirSync(MICRO)
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(fs.readFileSync(path.join(MICRO, f), 'utf8')))
  .filter((c) => fs.existsSync(path.join(IMAGES, `${c.id}.png`)))
  .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

// The opening cards: a new reader (and an App Store reviewer) meets gentle
// stories first, not the hardest questions. The first 8 are also the bundled
// starter set. Ids missing from the desk are skipped.
const OPENING = [
  'yunus-in-the-whale',
  'why-even-a-smile-is-charity',
  'the-ant-that-warned-its-people',
  'the-branch-on-the-road',
  'maryam-and-the-palm-tree',
  'why-five-prayers-not-fifty',
  'the-loan-sent-across-the-sea',
  'the-day-makkah-was-forgiven',
  'was-islam-spread-by-the-sword',
  'the-tree-trunk-that-cried',
  'hajar-and-the-water-in-the-desert',
  'why-say-salam',
];
const opening = OPENING.map((id) => cards.find((c) => c.id === id)).filter(Boolean);

// The hardest topics are answered honestly, but never in the first screenful
// a new reader (or an App Store reviewer) swipes through: none before card
// DEFER_FROM, then one every DEFER_GAP cards.
const DEFERRED = [
  'aishas-age-at-marriage',
  'why-four-wives',
  'did-islam-allow-slavery',
  'kill-them-wherever-you-find-them',
  'why-the-prophet-had-more-than-four-wives',
  'why-cant-a-woman-have-two-husbands',
  'the-boy-and-the-king',
  'what-islam-says-about-leaving-islam',
  'what-happened-to-banu-qurayza',
  'why-blasphemy-is-taken-so-seriously',
  'why-hudud-punishments-are-so-harsh',
];
const DEFER_FROM = 45;
const DEFER_GAP = 4;
const deferred = DEFERRED.map((id) => cards.find((c) => c.id === id)).filter(Boolean);
const rest = cards.filter((c) => !OPENING.includes(c.id) && !DEFERRED.includes(c.id));

// After the opening, three lanes taken in turn.
const lanes = {
  questions: rest.filter((c) => c.pillar === 'questions'),
  stories: rest.filter((c) => !['questions', 'why'].includes(c.pillar)),
  why: rest.filter((c) => c.pillar === 'why'),
};
const order = [...opening];
while (Object.values(lanes).some((l) => l.length)) {
  for (const key of ['questions', 'stories', 'why']) {
    const next = lanes[key].shift();
    if (next) order.push(next);
  }
}
deferred.forEach((c, i) => order.splice(Math.min(order.length, DEFER_FROM - 1 + i * DEFER_GAP), 0, c));

const stories = order.map((c) => ({
  id: c.id,
  pillar: c.pillar,
  title: c.titles[c.chosenTitle] ?? c.titles[0],
  micro: c.micro,
  body: c.body,
  lesson: c.lesson,
  i18n: translationsFor(c.id, c.body.length),
  sources: (c.sources ?? []).map((s) => ({
    label: s.label || s.ref,
    ...(s.grade ? { grade: s.grade } : {}),
    ...(s.url ? { url: s.url } : {}),
  })),
}));

// ── Hosted copy: every story, served by GitHub Pages from the repo's docs/ ──
// https://auvroislam.github.io/DeenQuest/feed/v1/stories.json
const HOST_DIR = path.join(ROOT, 'docs', 'feed', 'v1');
const HOST_IMG = path.join(HOST_DIR, 'images');
fs.mkdirSync(HOST_IMG, { recursive: true });

async function jpeg(id, out, width) {
  const src = path.join(IMAGES, `${id}.png`);
  if (fs.existsSync(out) && fs.statSync(out).mtimeMs > fs.statSync(src).mtimeMs) return;
  const img = await Jimp.read(src);
  await img.resize(width, Jimp.AUTO).quality(78).writeAsync(out);
}

for (const c of order) await jpeg(c.id, path.join(HOST_IMG, `${c.id}.jpg`), 1080);
const hosted = stories.map((s) => ({ ...s, image: `images/${s.id}.jpg` }));
fs.writeFileSync(
  path.join(HOST_DIR, 'stories.json'),
  JSON.stringify({ version: new Date().toISOString(), count: hosted.length, stories: hosted }) + '\n',
);

// ── Bundled starter set: the first few stories ship inside the app, so the
// Feed works offline and on first launch before the hosted list arrives.
const STARTER = 8;
const starter = stories.slice(0, STARTER);
for (const s of starter) await jpeg(s.id, path.join(OUT_IMG, `${s.id}.jpg`), 1080);
// Drop bundled images that are no longer in the starter set.
const keep = new Set(starter.map((s) => `${s.id}.jpg`));
for (const f of fs.readdirSync(OUT_IMG)) if (!keep.has(f)) fs.rmSync(path.join(OUT_IMG, f));

fs.writeFileSync(path.join(OUT_DATA, 'stories.json'), JSON.stringify(starter, null, 1) + '\n');
fs.writeFileSync(
  path.join(OUT_DATA, 'images.ts'),
  '// Generated by scripts/build-feed.mjs. Do not edit.\n' +
    '/* eslint-disable */\n' +
    'export const FEED_IMAGES: Record<string, number> = {\n' +
    starter.map((s) => `  '${s.id}': require('../../../assets/feed/${s.id}.jpg'),`).join('\n') +
    '\n};\n',
);

const size = (dir) => fs.readdirSync(dir).reduce((n, f) => n + fs.statSync(path.join(dir, f)).size, 0) / 1024;
const counts = LANGS.map((l) => `${l} ${stories.filter((s) => s.i18n[l]).length}`).join(', ');
console.log(`hosted: ${hosted.length} stories, images ${Math.round(size(HOST_IMG))} KB`);
console.log(`bundled: ${starter.length} stories, images ${Math.round(size(OUT_IMG))} KB`);
console.log(`translations: ${counts}`);