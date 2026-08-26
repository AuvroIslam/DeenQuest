import React from 'react';
import { FlexWidget, TextWidget } from 'react-native-android-widget';
import { translate } from '../lib/i18n';
import { WidgetCard } from './WidgetCard';
import { WidgetData, WidgetPrayer } from './widgetData';
import { AllSalahMetrics, allSalahMetrics } from './widgetMetrics';
import { paletteFor, WidgetPalette, WidgetTheme } from './widgetTheme';

// A widget cell is a hard ceiling — RemoteViews clips overflow instead of
// shrinking it — so no size here is a free choice. They all come from
// widgetMetrics, which budgets them against the height Android reports.
//
// allowFontScaling is off for the same reason: it is on by default, which makes
// every size an sp that grows with the phone's font-size setting, and a budget
// that a large-font user silently blows is not a budget.

function PrayerCol({ p, C, M }: { p: WidgetPrayer; C: WidgetPalette; M: AllSalahMetrics }) {
  const bg = p.isNext ? C.next : p.isActive ? C.active : C.transparent;
  const nameColor = p.isNext ? '#FFFFFF' : C.muted;
  const timeColor = p.isNext ? C.textDim : C.text;
  return (
    <FlexWidget
      style={{
        flex: 1,
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: M.colPadV,
        marginHorizontal: 2,
        borderRadius: 12,
        backgroundColor: bg,
      }}
    >
      {/* paddingBottom keeps descenders in — without it the "j" in Fajr and
          the "g" in Maghrib are clipped and read as "Fair" and "Maqhrib". */}
      <TextWidget
        text={p.name}
        allowFontScaling={false}
        style={{ fontSize: M.colNameSize, color: nameColor, fontWeight: 'bold', paddingBottom: 3 }}
      />
      <TextWidget
        text={p.time12}
        allowFontScaling={false}
        style={{ fontSize: M.colTimeSize, color: timeColor, paddingBottom: 3 }}
      />
    </FlexWidget>
  );
}

export function AllSalahWidget({
  data,
  theme = 'dark',
  heightDp,
}: {
  data: WidgetData;
  theme?: WidgetTheme;
  /** Height Android gave this placement, in dp. Picks the layout tier. */
  heightDp?: number;
}) {
  const C = paletteFor(theme);
  const M = allSalahMetrics(heightDp);
  return (
    <WidgetCard C={C} padding={M.cardPadding}>
      {data.hasData ? (
        <FlexWidget
          style={{
            flexDirection: 'column',
            width: 'match_parent',
            height: 'match_parent',
            // Keep the block cohesive and vertically centred so the card reads
            // well at any height the user resizes it to.
            justifyContent: 'center',
          }}
        >
          {/* Header */}
          <FlexWidget
            style={{
              flexDirection: 'row',
              width: 'match_parent',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <TextWidget
              text={data.locationLabel}
              allowFontScaling={false}
              maxLines={1}
              truncate="END"
              style={{ fontSize: M.headerSize, color: C.muted, fontWeight: 'bold' }}
            />
            <TextWidget
              text={data.hijri}
              allowFontScaling={false}
              maxLines={1}
              truncate="END"
              style={{ fontSize: M.headerSize - 1, color: C.muted }}
            />
          </FlexWidget>

          {/* Hero — the countdown is the thing you glance at, so it leads */}
          <FlexWidget
            style={{
              flexDirection: 'column',
              width: 'match_parent',
              alignItems: 'center',
              marginTop: M.heroGapTop,
              marginBottom: M.heroGapBottom,
            }}
          >
            {/* Absolute times only. The widget refreshes at most every ~30
                minutes, so a countdown would be wrong most of the time. */}
            <TextWidget
              text={data.activeName !== '' ? `${data.activeName} ends` : `${data.nextName} at`}
              allowFontScaling={false}
              maxLines={1}
              truncate="END"
              style={{ fontSize: M.heroLabelSize, color: C.muted, fontWeight: 'bold', paddingBottom: 2 }}
            />
            <TextWidget
              text={data.activeName !== '' ? data.activeEnds12 : data.nextTime12}
              allowFontScaling={false}
              maxLines={1}
              style={{ fontSize: M.heroTimeSize, color: C.text, fontWeight: 'bold', paddingBottom: 3 }}
            />
            {/* Just the name: the current window's end time IS the next
                prayer's start, so repeating the number says nothing. Only in
                the tall tier — the short one has no dp to spare. */}
            {data.activeName !== '' && M.showNextHint && (
              <TextWidget
                text={`next · ${data.nextName}`}
                allowFontScaling={false}
                maxLines={1}
                style={{ fontSize: M.heroHintSize, color: C.muted, paddingBottom: 2 }}
              />
            )}
          </FlexWidget>

          {/* Discouraged period — the one we are in, or the next one still to
              come today, so the user sees it before it arrives. First line cut
              when the cell is short: advisory, unlike the times below it. */}
          {M.showMakruh && data.makruhLabel !== '' && (
            <TextWidget
              text={data.makruhLabel}
              allowFontScaling={false}
              maxLines={1}
              truncate="END"
              style={{
                fontSize: M.makruhSize,
                color: data.makruhIsNow ? C.warn : C.muted,
                fontWeight: 'bold',
                width: 'match_parent',
                textAlign: 'center',
                marginBottom: M.makruhGapBottom,
              }}
            />
          )}

          {/* 5 prayers — natural height; the column below spreads the sections */}
          <FlexWidget style={{ flexDirection: 'row', width: 'match_parent' }}>
            {data.prayers.map((p) => (
              <PrayerCol key={p.name} p={p} C={C} M={M} />
            ))}
          </FlexWidget>
        </FlexWidget>
      ) : (
        <FlexWidget style={{ flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: 'match_parent' }}>
          <TextWidget
            text={translate(data.lang, 'widget.title')}
            allowFontScaling={false}
            style={{ fontSize: 16, color: C.text, fontWeight: 'bold' }}
          />
          <TextWidget
            text={translate(data.lang, 'widget.setLocation')}
            allowFontScaling={false}
            maxLines={2}
            style={{ fontSize: 12, color: C.muted, marginTop: 6, textAlign: 'center' }}
          />
        </FlexWidget>
      )}
    </WidgetCard>
  );
}
