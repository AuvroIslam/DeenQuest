// The widget clipping bug was a layout that cost more dp than the cell it was
// drawn in. These tests pin the two properties that made it possible: that a
// tier's own budget is what selects it, and that the ladder only ever gets
// shorter as the cell does.

import {
  allSalahBudget,
  allSalahMetrics,
  MIN_HEIGHT_DP,
  nextSalahBudget,
  nextSalahMetrics,
} from '../widgets/widgetMetrics';

describe('AllSalah vertical budget', () => {
  // At or above the declared minimum resize height nothing may clip. Below it
  // there is no tier that fits, which is exactly why app.json declares one.
  it('never picks a tier taller than the cell it was given', () => {
    for (let h = MIN_HEIGHT_DP.AllSalah; h <= 400; h += 1) {
      expect(allSalahBudget(allSalahMetrics(h))).toBeLessThanOrEqual(h);
    }
  });

  it('fits the declared minimum resize height', () => {
    expect(allSalahBudget(allSalahMetrics(MIN_HEIGHT_DP.AllSalah))).toBeLessThanOrEqual(
      MIN_HEIGHT_DP.AllSalah,
    );
  });

  it('falls to the shortest tier when the launcher reports no size', () => {
    // 0 is what getAppWidgetOptions returns before the launcher fills them in.
    expect(allSalahMetrics(0)).toEqual(allSalahMetrics(undefined));
    expect(allSalahBudget(allSalahMetrics(0))).toBeLessThanOrEqual(MIN_HEIGHT_DP.AllSalah);
  });

  it('grows monotonically with the height available', () => {
    let prev = 0;
    for (let h = MIN_HEIGHT_DP.AllSalah; h <= 400; h += 1) {
      const budget = allSalahBudget(allSalahMetrics(h));
      expect(budget).toBeGreaterThanOrEqual(prev);
      prev = budget;
    }
  });

  it('keeps the five prayer times at every tier', () => {
    // The row is never optional — dropping it would defeat the widget. Only
    // the advisory lines above it are allowed to go.
    for (const h of [MIN_HEIGHT_DP.AllSalah, 150, 200, 300]) {
      const m = allSalahMetrics(h);
      expect(m.colNameSize).toBeGreaterThan(0);
      expect(m.colTimeSize).toBeGreaterThan(0);
    }
  });

  // The size that actually caused the bug. dumpsys appwidget reports
  // appWidgetMaxHeight=180 for a 4x2 One UI placement, which is what this
  // widget is added at; the old layout cost ~207dp there and clipped.
  it('fits a default 4x2 One UI cell with the makruh line intact', () => {
    const ONE_UI_4X2_DP = 180;
    const m = allSalahMetrics(ONE_UI_4X2_DP);
    expect(allSalahBudget(m)).toBeLessThanOrEqual(ONE_UI_4X2_DP);
    expect(m.showMakruh).toBe(true);
    // Not so conservative that the default placement gets the fallback card.
    expect(m).not.toEqual(allSalahMetrics(0));
  });

  it('drops the hero hint before the makruh line', () => {
    const tiers = [400, 180, 150].map(allSalahMetrics);
    expect(tiers.map((m) => m.showNextHint)).toEqual([true, false, false]);
    expect(tiers.map((m) => m.showMakruh)).toEqual([true, true, false]);
  });
});

describe('NextSalah vertical budget', () => {
  it('never picks a tier taller than the cell it was given', () => {
    for (let h = MIN_HEIGHT_DP.NextSalah; h <= 400; h += 1) {
      expect(nextSalahBudget(nextSalahMetrics(h))).toBeLessThanOrEqual(h);
    }
  });

  it('fits the declared minimum resize height', () => {
    expect(nextSalahBudget(nextSalahMetrics(MIN_HEIGHT_DP.NextSalah))).toBeLessThanOrEqual(
      MIN_HEIGHT_DP.NextSalah,
    );
  });
});
