// ── Widget vertical budget ───────────────────────────────────────────
// A home-screen widget is a fixed box. RemoteViews has no scrolling and no
// shrink-to-fit, so a column taller than the cell is not squeezed to fit —
// Android simply clips whatever falls off the bottom. That is what ate the
// prayer-time row under the names on a 4x2 AllSalah placement: the stack came
// to roughly 207dp inside a 180dp cell, and the last child lost its lower half.
//
// 180dp is measured, not guessed: `adb shell dumpsys appwidget` on a One UI
// home screen reports appWidgetMaxHeight=180 for a 4-column x 2-row placement
// (at semDisplayDensity=2.8125). That is what the AllSalah widget gets by
// default, so MEDIUM — not REGULAR — is the tier the average user sees, and it
// is tuned to be the one that looks right rather than the one that merely fits.
//
// So the layout is budgeted rather than guessed. Every number below is a dp
// contribution to the single column a widget draws, `budget()` adds them up,
// and the tier is the tallest one whose budget fits the height Android
// actually reports. Because the sum is derived from the same constants the
// components render with, the two cannot drift apart.
//
// Tiers rather than a single cutoff on purpose: the exact dp a launcher hands
// out is not knowable from here, so a two-way threshold turns a small estimate
// error into a cliff. A ladder degrades — it drops the least useful line
// first, then the next — and every rung is a complete card.
//
// Rule of thumb: a TextWidget's line box is about 1.25x its fontSize, so a
// size-S line costs `line(S)` plus whatever padding sits under it.

/**
 * Launcher chrome counted inside the reported height that we cannot draw into
 * (widget insets, the shadow the launcher paints). Small, but the whole point
 * of the budget is to not spend the last few dp.
 */
const CHROME_SLACK_DP = 8;

/** Height of one text line at `size`, plus any padding underneath it. */
const line = (size: number, extra = 0) => Math.round(size * 1.25) + extra;

// ── AllSalah ─────────────────────────────────────────────────────────

export interface AllSalahMetrics {
  cardPadding: number;
  /**
   * "next · Asr" under the hero. Dropped first — the hero label already names
   * the window you are in, and the row below already highlights what is next.
   */
  showNextHint: boolean;
  /**
   * The makruh line. Dropped second: it is the only remaining row that is
   * advisory rather than a time you came to read. Losing it beats clipping
   * the five prayer times, which are the reason the widget exists.
   */
  showMakruh: boolean;
  headerSize: number;
  heroGapTop: number;
  heroLabelSize: number;
  heroTimeSize: number;
  heroHintSize: number;
  heroGapBottom: number;
  makruhSize: number;
  makruhGapBottom: number;
  colPadV: number;
  colNameSize: number;
  colTimeSize: number;
}

/** Everything on, at the sizes the card was designed at. */
const ALL_SALAH_REGULAR: AllSalahMetrics = {
  cardPadding: 12,
  showNextHint: true,
  showMakruh: true,
  headerSize: 12,
  heroGapTop: 5,
  heroLabelSize: 13,
  heroTimeSize: 28,
  heroHintSize: 11,
  heroGapBottom: 5,
  makruhSize: 11,
  makruhGapBottom: 5,
  colPadV: 7,
  colNameSize: 12,
  colTimeSize: 11,
};

/**
 * What a default 4x2 placement gets. Only the hero hint goes — the makruh line
 * and a full-size hero both stay, because at 180dp there is room for them once
 * the hint is gone. Budget lands ~13dp under the cell.
 */
const ALL_SALAH_MEDIUM: AllSalahMetrics = {
  ...ALL_SALAH_REGULAR,
  cardPadding: 11,
  showNextHint: false,
  heroGapTop: 4,
  heroLabelSize: 12,
  colPadV: 6,
};

/** Times and the hero only, at the smallest sizes that still read at arm's length. */
const ALL_SALAH_COMPACT: AllSalahMetrics = {
  cardPadding: 10,
  showNextHint: false,
  showMakruh: false,
  headerSize: 11,
  heroGapTop: 4,
  heroLabelSize: 11,
  heroTimeSize: 23,
  heroHintSize: 10,
  heroGapBottom: 4,
  makruhSize: 10,
  makruhGapBottom: 4,
  colPadV: 5,
  colNameSize: 11,
  colTimeSize: 10,
};

/**
 * What one tier costs vertically. Mirrors the order of the tree in
 * AllSalahWidget; the `extra` arguments are the paddings that keep descenders
 * (the "j" in Fajr, the "g" in Maghrib) from being clipped.
 */
export function allSalahBudget(m: AllSalahMetrics): number {
  const card = m.cardPadding * 2;
  const header = line(m.headerSize);
  const hero =
    m.heroGapTop +
    line(m.heroLabelSize, 2) +
    line(m.heroTimeSize, 3) +
    (m.showNextHint ? line(m.heroHintSize, 2) : 0) +
    m.heroGapBottom;
  const makruh = m.showMakruh ? line(m.makruhSize) + m.makruhGapBottom : 0;
  const row = m.colPadV * 2 + line(m.colNameSize, 3) + line(m.colTimeSize, 3);
  return card + header + hero + makruh + row;
}

/** Tallest first — `allSalahMetrics` takes the first rung that fits. */
const ALL_SALAH_TIERS = [ALL_SALAH_REGULAR, ALL_SALAH_MEDIUM, ALL_SALAH_COMPACT];

/**
 * Pick the tallest tier that fits.
 *
 * `heightDp` is `WidgetInfo.height`, which the library reads from
 * `OPTION_APPWIDGET_MAX_HEIGHT` in portrait. It comes back as 0 when the
 * launcher has not populated the widget's options yet, and undefined from the
 * dev preview — both fall to the shortest tier, because a card that fits is
 * recoverable on the next update and a clipped one is not.
 */
export function allSalahMetrics(heightDp?: number): AllSalahMetrics {
  if (!heightDp) return ALL_SALAH_COMPACT;
  return (
    ALL_SALAH_TIERS.find((t) => heightDp >= allSalahBudget(t) + CHROME_SLACK_DP) ??
    ALL_SALAH_COMPACT
  );
}

// ── NextSalah ────────────────────────────────────────────────────────
// Same box, a shorter stack — but the declared 110dp floor does not fit the
// full-size hero either, so it gets the same treatment before someone resizes
// it down and loses the time.

export interface NextSalahMetrics {
  cardPadding: number;
  showMakruh: boolean;
  headerSize: number;
  topLabelSize: number;
  midLabelSize: number;
  timeSize: number;
  makruhSize: number;
  makruhGapTop: number;
  /** Shortens the hero box at the bottom so the block sits optically centred. */
  heroLift: number;
}

const NEXT_SALAH_REGULAR: NextSalahMetrics = {
  cardPadding: 10,
  showMakruh: true,
  headerSize: 11,
  topLabelSize: 10,
  midLabelSize: 12,
  timeSize: 26,
  makruhSize: 10,
  makruhGapTop: 4,
  heroLift: 18,
};

const NEXT_SALAH_COMPACT: NextSalahMetrics = {
  cardPadding: 8,
  showMakruh: false,
  headerSize: 10,
  topLabelSize: 9,
  midLabelSize: 11,
  timeSize: 22,
  makruhSize: 9,
  makruhGapTop: 3,
  heroLift: 8,
};

export function nextSalahBudget(m: NextSalahMetrics): number {
  const card = m.cardPadding * 2;
  const header = line(m.headerSize);
  const makruh = m.showMakruh ? m.makruhGapTop + line(m.makruhSize, 2) : 0;
  const hero =
    line(m.topLabelSize, 2) + line(m.midLabelSize, 2) + line(m.timeSize, 3) + makruh + m.heroLift;
  return card + header + hero;
}

const NEXT_SALAH_TIERS = [NEXT_SALAH_REGULAR, NEXT_SALAH_COMPACT];

export function nextSalahMetrics(heightDp?: number): NextSalahMetrics {
  if (!heightDp) return NEXT_SALAH_COMPACT;
  return (
    NEXT_SALAH_TIERS.find((t) => heightDp >= nextSalahBudget(t) + CHROME_SLACK_DP) ??
    NEXT_SALAH_COMPACT
  );
}

/**
 * Smallest height each widget can be resized to and still render whole — the
 * shortest tier plus slack. `app.json`'s `minHeight` is set from these, so the
 * launcher cannot hand out a cell that nothing fits in.
 */
export const MIN_HEIGHT_DP = {
  AllSalah: allSalahBudget(ALL_SALAH_COMPACT) + CHROME_SLACK_DP,
  NextSalah: nextSalahBudget(NEXT_SALAH_COMPACT) + CHROME_SLACK_DP,
};
