// ── Widget palettes ──────────────────────────────────────────────────
// Widgets render outside React context, so they can't read ThemeContext.
// Each widget ships as a light and a dark provider and the user picks the
// one that suits their wallpaper when adding it from the launcher.

/** Matches the library's ColorProp. */
type WColor = `#${string}` | `rgba(${number}, ${number}, ${number}, ${number})`;

export interface WidgetPalette {
  /** Flat fill, used when the variant isn't glass. */
  bg: WColor;
  /** Frosted-glass sheen: a soft vertical gradient plus a bright hairline edge. */
  glass?: { from: WColor; to: WColor; border: WColor };
  next: WColor;      // highlighted "next prayer" tile
  /** Text on the next-prayer tile. */
  onNext: WColor;
  active: WColor;    // tile for the prayer window we're currently in
  transparent: WColor;
  primary: WColor;   // next-prayer time accent
  text: WColor;
  textDim: WColor;
  muted: WColor;
  /** Discouraged-time warning; readable on both wallpapers. */
  warn: WColor;
}

// Emerald & gold, matching the app (src/theme.ts).
export const DARK_WIDGET: WidgetPalette = {
  bg: '#13221F',
  next: '#CFA14A',
  onNext: '#0B1413',
  active: '#1F332D',
  transparent: '#00000000',
  primary: '#CFA14A',
  text: '#ECEAE4',
  textDim: '#CFC7B6',
  muted: '#A8B3A6',
  warn: '#E9A08C',
};

export const LIGHT_WIDGET: WidgetPalette = {
  bg: 'rgba(251, 247, 236, 0.52)',
  glass: {
    // The fill, not the frost, is what makes the text readable over a busy
    // wallpaper. The texture was carrying that job before and lost — it went
    // milky without ever getting opaque enough to sit type on. So the frost is
    // thinned (see scripts/build-widget-assets.mjs) and the fill picks up the
    // slack: denser here, still translucent enough to read as glass. The tint
    // is parchment, not white, to match the app's light theme.
    from: 'rgba(251, 247, 236, 0.72)',
    to: 'rgba(246, 240, 226, 0.50)',
    border: 'rgba(255, 253, 245, 0.90)',
  },
  next: '#0F5A50',
  onNext: '#F5F4EF',
  active: 'rgba(31, 92, 70, 0.14)',
  transparent: '#00000000',
  primary: '#0F5A50',
  text: '#141D1B',
  textDim: '#3F4A42',
  muted: '#4F5A50',
  warn: '#A8432F',
};

export type WidgetTheme = 'light' | 'dark';

export const paletteFor = (theme: WidgetTheme): WidgetPalette =>
  (theme === 'light' ? LIGHT_WIDGET : DARK_WIDGET);

/**
 * Background + edge for the widget's outer card. RemoteViews can't blur what's
 * behind them, so "glass" is a translucent gradient with a bright hairline
 * border — the wallpaper showing through is what sells the effect.
 */
export function cardSurface(C: WidgetPalette) {
  if (!C.glass) return { backgroundColor: C.bg };
  return {
    backgroundGradient: {
      from: C.glass.from,
      to: C.glass.to,
      orientation: 'TOP_BOTTOM' as const,
    },
    borderWidth: 1,
    borderColor: C.glass.border,
  };
}
