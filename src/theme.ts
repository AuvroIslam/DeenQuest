// ── DeenQuest design tokens ──────────────────────────────────────────
//
// Verdigris & brass on stone (2026-12-18 shade pass; families from /REDESIGN.md): the palette of the mosque and the
// illuminated mushaf — deep emerald, muted gold, ivory — laid out with
// Upscroll's calm. Gold is reserved for the one thing that matters on a
// screen: the main action, the active tab, the next prayer, the streak.
// Everything else is tone-on-tone. No gradients, no glows, no 3D buttons.
//
// The older token names (card, primaryBg, textMuted…) are kept and mapped onto
// the new palette so every screen keeps compiling while it is redesigned.

import { Platform } from 'react-native';

const GOLD = '#CFA14A';
const GOLD_LIGHT = '#E2BF78';
const GOLD_DEEP = '#9B7429';

// Cards must read as clearly lifted off the page: each step up is a visible
// jump in lightness, not a 3% nudge.
export const DARK_COLORS = {
  // New names
  bg: '#0B1413',
  surface: '#15231F',
  raised: '#1F332D',
  line: '#2C4740',
  onPrimary: '#0B1413',
  danger: '#D9725A',
  ok: '#86BFAE',

  // Legacy names, mapped
  bgDeep: '#0B1413',
  card: '#15231F',
  cardBorder: '#1F332D',
  surfaceDark: '#0B1413',
  primary: GOLD,
  primaryLight: GOLD_LIGHT,
  primaryDark: GOLD_DEEP,
  primaryBg: '#2F3D2E',
  accent: GOLD,
  accentLight: GOLD_LIGHT,
  accentDark: GOLD_DEEP,
  error: '#D9725A',
  errorLight: '#E9A08C',
  success: '#86BFAE',
  successLight: '#B1D6CB',
  text: '#ECEAE4',
  textSub: '#C3C7C1',
  textMuted: '#99A39E',
  /** Text and icons placed ON the primary colour. Not literally white. */
  white: '#0B1413',
  gold: GOLD,
};

// Parchment pages with emerald ink, like a printed mushaf. Gold is too faint
// to carry text on parchment, so emerald is the light theme's primary and
// gold stays for highlights (streak, stars, ornaments).
export const LIGHT_COLORS: typeof DARK_COLORS = {
  bg: '#E9E7E0',
  surface: '#F5F4EF',
  raised: '#DEDBD2',
  line: '#CDC9BE',
  onPrimary: '#F5F4EF',
  danger: '#A8432F',
  ok: '#24614F',

  bgDeep: '#E9E7E0',
  card: '#F5F4EF',
  cardBorder: '#D6D2C7',
  surfaceDark: '#DEDBD2',
  primary: '#0F5A50',
  primaryLight: '#2E7B70',
  primaryDark: '#0A3E37',
  primaryBg: '#D2E1DC',
  accent: '#A8772A',
  accentLight: '#CFA25A',
  accentDark: '#7E5A1E',
  error: '#A8432F',
  errorLight: '#DE9C8B',
  success: '#24614F',
  successLight: '#86B3A6',
  text: '#141D1B',
  textSub: '#38433F',
  textMuted: '#69716D',
  white: '#F5F4EF',
  gold: '#A8772A',
};

export type AppColors = typeof DARK_COLORS;

// Kept for backward compat during migration — screens use useTheme().colors.
export const COLORS = DARK_COLORS;

// ── Type ──────────────────────────────────────────────────────────────
// Fonts are embedded at build time by the expo-font config plugin (app.json).
// Android finds an embedded font by its file name (NunitoSans_400Regular);
// iOS only by the PostScript name inside it (NunitoSans-Regular). An unknown
// name silently falls back to the system font, so every set below goes
// through onIos(). Bangla has its own faces (the Latin fonts have no Bengali
// glyphs): Noto Sans Bengali for titles and text. Anek Bangla was the title
// face, but its line box is 1.87 em tall, so iOS cut the tops off every title
// drawn at the screens' ~1.15 line heights.
type FontSet = {
  display: string;
  displayBold: string;
  light: string;
  body: string;
  semi: string;
  bold: string;
};

/** File name → PostScript name on iOS: `Name_800ExtraBold` → `Name-ExtraBold`. */
export const iosFontName = (file: string) => file.replace(/_\d{3}/, '-');

function onIos(set: FontSet): FontSet {
  if (Platform.OS !== 'ios') return set;
  const out = { ...set };
  for (const k of Object.keys(out) as (keyof FontSet)[]) out[k] = iosFontName(out[k]);
  return out;
}

export const FONTS: FontSet = onIos({
  display: 'BricolageGrotesque_800ExtraBold',
  displayBold: 'BricolageGrotesque_700Bold',
  light: 'NunitoSans_300Light',
  body: 'NunitoSans_400Regular',
  semi: 'NunitoSans_600SemiBold',
  bold: 'NunitoSans_700Bold',
});

const BN_FONTS = onIos({
  display: 'NotoSansBengali_800ExtraBold',
  displayBold: 'NotoSansBengali_700Bold',
  light: 'NotoSansBengali_300Light',
  body: 'NotoSansBengali_400Regular',
  semi: 'NotoSansBengali_600SemiBold',
  bold: 'NotoSansBengali_700Bold',
});

// Arabic and Persian: Vazirmatn, a modern Arabic-script UI face.
const AR_FONTS = onIos({
  display: 'Vazirmatn_800ExtraBold',
  displayBold: 'Vazirmatn_700Bold',
  light: 'Vazirmatn_400Regular',
  body: 'Vazirmatn_400Regular',
  semi: 'Vazirmatn_600SemiBold',
  bold: 'Vazirmatn_700Bold',
});

// Urdu: Naskh rather than Nastaliq. Nastaliq's tall stacked letters get
// clipped by the fixed line heights the screens are laid out with.
const UR_FONTS = onIos({
  display: 'NotoNaskhArabic_700Bold',
  displayBold: 'NotoNaskhArabic_700Bold',
  light: 'NotoNaskhArabic_400Regular',
  body: 'NotoNaskhArabic_400Regular',
  semi: 'NotoNaskhArabic_600SemiBold',
  bold: 'NotoNaskhArabic_700Bold',
});

const HI_FONTS = onIos({
  display: 'NotoSansDevanagari_800ExtraBold',
  displayBold: 'NotoSansDevanagari_700Bold',
  light: 'NotoSansDevanagari_400Regular',
  body: 'NotoSansDevanagari_400Regular',
  semi: 'NotoSansDevanagari_600SemiBold',
  bold: 'NotoSansDevanagari_700Bold',
});

/**
 * Minimum line height, as a multiple of the font size, for each non-Latin
 * face. The screens set line heights tuned for the Latin fonts (~1.15 for
 * titles); a script whose glyphs reach higher than that gets its tops cut off
 * on iOS. Taken from each font's hhea ascent + descent and tallest glyphs.
 */
const SCRIPT_LINE_RATIO: [prefix: string, ratio: number][] = [
  ['NotoSansBengali', 1.4],
  ['NotoSansDevanagari', 1.55],
  ['Vazirmatn', 1.6],
  ['NotoNaskhArabic', 1.75],
];

/**
 * Raise any explicit lineHeight that is too tight for its font's script.
 * Styles without a lineHeight keep the font's own (which never clips), and
 * Latin faces are left alone. Wrap a StyleSheet.create() argument in it.
 */
export function fitLines<T extends Record<string, any>>(styles: T): T {
  const out: Record<string, any> = {};
  for (const [name, style] of Object.entries(styles)) {
    const family = style?.fontFamily;
    const size = style?.fontSize;
    const lh = style?.lineHeight;
    const ratio = typeof family === 'string'
      ? SCRIPT_LINE_RATIO.find(([prefix]) => family.startsWith(prefix))?.[1]
      : undefined;
    out[name] = ratio && typeof size === 'number' && typeof lh === 'number' && lh < size * ratio
      ? { ...style, lineHeight: Math.ceil(size * ratio) }
      : style;
  }
  return out as T;
}

/** Font set for a UI language. Indonesian uses the Latin faces. */
export function fontsFor(lang: string): typeof FONTS {
  switch (lang) {
    case 'bn': return BN_FONTS;
    case 'ar':
    case 'fa': return AR_FONTS;
    case 'ur': return UR_FONTS;
    case 'hi': return HI_FONTS;
    default: return FONTS;
  }
}

export const RADIUS = {
  sm: 10,
  md: 14,
  lg: 20,
  xl: 24,
  xxl: 32,
  full: 999,
};

// The old Duolingo-style 3D depth, now flat. Kept as no-ops so screens that
// still spread these compile; they are removed as each screen is redesigned.
export const DEPTH = {
  button: { borderBottomWidth: 0 },
  buttonPressed: {},
  card: { borderBottomWidth: 0 },
  cardPressed: {},
};

// Flat design: depth comes from surface tone, not shadows.
const NO_SHADOW = { shadowOpacity: 0, elevation: 0 };
export const SHADOW = {
  card: NO_SHADOW,
  strong: NO_SHADOW,
  glow: (_color: string) => NO_SHADOW,
};
