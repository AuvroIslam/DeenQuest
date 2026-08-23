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
  active: WColor;    // tile for the prayer window we're currently in
  transparent: WColor;
  primary: WColor;   // next-prayer time accent
  text: WColor;
  textDim: WColor;
  muted: WColor;
  /** Discouraged-time warning; readable on both wallpapers. */
  warn: WColor;
}

export const DARK_WIDGET: WidgetPalette = {
  bg: '#1A1240',
  next: '#7C3AED',
  active: '#2D1F6E',
  transparent: '#00000000',
  primary: '#A78BFA',
  text: '#F0EEFF',
  textDim: '#EDE9FE',
  muted: '#9D99CC',
  warn: '#FCA5A5',
};

export const LIGHT_WIDGET: WidgetPalette = {
  bg: 'rgba(255, 255, 255, 0.44)',
  glass: {
    // The fill, not the frost, is what makes the text readable over a busy
    // wallpaper. The texture was carrying that job before and lost — it went
    // milky without ever getting opaque enough to sit type on. So the frost is
    // thinned (see scripts/build-widget-assets.mjs) and the fill picks up the
    // slack: denser here, still translucent enough to read as glass.
    from: 'rgba(255, 255, 255, 0.60)',
    to: 'rgba(255, 255, 255, 0.38)',
    border: 'rgba(255, 255, 255, 0.88)',
  },
  next: '#7C3AED',
  active: 'rgba(124, 58, 237, 0.16)',
  transparent: '#00000000',
  primary: '#6D28D9',
  text: '#1E1B4B',
  textDim: '#F5F3FF',
  muted: '#5B5486',
  warn: '#B91C1C',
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
