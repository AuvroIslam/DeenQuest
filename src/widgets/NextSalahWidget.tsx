import React from 'react';
import { FlexWidget, TextWidget } from 'react-native-android-widget';
import { WidgetCard } from './WidgetCard';
import { WidgetData } from './widgetData';
import { nextSalahMetrics } from './widgetMetrics';
import { translate } from '../lib/i18n';
import { paletteFor, WidgetTheme } from './widgetTheme';

export function NextSalahWidget({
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
  // Sizes come from the budget in widgetMetrics rather than being chosen here:
  // RemoteViews clips a stack that outgrows its cell instead of shrinking it.
  // allowFontScaling is off throughout for the same reason — left on (the
  // default) every size is an sp that the phone's font-size setting can grow
  // past the cell.
  const M = nextSalahMetrics(heightDp);

  // Inside a window the deadline is the useful fact; in the gaps between
  // windows there is nothing to end, so fall back to what is next.
  //
  // Resolved to plain values rather than branching in the tree: this library
  // renders its own element tree and does not understand React fragments, so
  // grouping siblings with <>…</> silently fails to render.
  const inWindow = data.activeName !== '';
  // Bangla has no uppercase, so the label is upper-cased only where that means
  // something — prayerName() has already localised the name itself.
  const topLabel = inWindow
    ? (data.lang === 'bn' ? data.activeName : data.activeName.toUpperCase())
    : translate(data.lang, 'widget.next');
  const midLabel = inWindow ? translate(data.lang, 'widget.ends') : data.nextName;
  const timeText = inWindow ? data.activeEnds12 : data.nextTime12;

  return (
    <WidgetCard C={C} padding={M.cardPadding}>
      {data.hasData ? (
        <FlexWidget style={{ flexDirection: 'column', width: 'match_parent', height: 'match_parent' }}>
          {/* Location sits top-right so the centre stays clear for the countdown */}
          <FlexWidget style={{ flexDirection: 'row', width: 'match_parent', justifyContent: 'flex-end' }}>
            <TextWidget
              text={data.locationLabel}
              allowFontScaling={false}
              maxLines={1}
              truncate="END"
              style={{ fontSize: M.headerSize, color: C.muted, fontWeight: 'bold' }}
            />
          </FlexWidget>

          {/* Hero — countdown leads, no pill behind it */}
          <FlexWidget
            style={{
              flexDirection: 'column',
              width: 'match_parent',
              flex: 1,
              alignItems: 'center',
              // Centred within a box shortened at the bottom, which lifts the
              // block clear of the widget's lower edge — optically centred
              // rather than mathematically centred.
              justifyContent: 'center',
              paddingBottom: M.heroLift,
            }}
          >
            <TextWidget
              text={topLabel}
              allowFontScaling={false}
              maxLines={1}
              truncate="END"
              style={{ fontSize: M.topLabelSize, color: C.muted, fontWeight: 'bold', paddingBottom: 2 }}
            />
            <TextWidget
              text={midLabel}
              allowFontScaling={false}
              maxLines={1}
              truncate="END"
              style={{ fontSize: M.midLabelSize, color: C.muted, paddingBottom: 2 }}
            />
            {/* Absolute, so it stays true however long the widget goes without
                a refresh — Android caps that at roughly 30 minutes. */}
            <TextWidget
              text={timeText}
              allowFontScaling={false}
              maxLines={1}
              style={{ fontSize: M.timeSize, color: C.text, fontWeight: 'bold', paddingBottom: 3 }}
            />
            {/* Advisory, so it is what goes when the cell is too short for
                everything — losing the time instead would be absurd. */}
            {M.showMakruh && data.makruhLabel !== '' && (
              <TextWidget
                text={data.makruhLabel}
                allowFontScaling={false}
                maxLines={2}
                truncate="END"
                style={{
                  fontSize: M.makruhSize,
                  color: data.makruhIsNow ? C.warn : C.muted,
                  fontWeight: 'bold',
                  marginTop: M.makruhGapTop,
                  textAlign: 'center',
                  paddingBottom: 2,
                }}
              />
            )}
          </FlexWidget>
        </FlexWidget>
      ) : (
        <FlexWidget
          style={{
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            height: 'match_parent',
          }}
        >
          <TextWidget
            text="DeenQuest"
            allowFontScaling={false}
            style={{ fontSize: 17, color: C.text, fontWeight: 'bold' }}
          />
          <TextWidget
            text={translate(data.lang, 'widget.setLocation')}
            allowFontScaling={false}
            maxLines={2}
            style={{ fontSize: 12, color: C.muted, marginTop: 4, textAlign: 'center' }}
          />
        </FlexWidget>
      )}
    </WidgetCard>
  );
}
