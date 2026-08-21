import React from 'react';
import { FlexWidget, TextWidget } from 'react-native-android-widget';
import { WidgetCard } from './WidgetCard';
import { WidgetData } from './widgetData';
import { paletteFor, WidgetTheme } from './widgetTheme';

export function NextSalahWidget({
  data,
  theme = 'dark',
}: {
  data: WidgetData;
  theme?: WidgetTheme;
}) {
  const C = paletteFor(theme);

  // Inside a window the deadline is the useful fact; in the gaps between
  // windows there is nothing to end, so fall back to what is next.
  //
  // Resolved to plain values rather than branching in the tree: this library
  // renders its own element tree and does not understand React fragments, so
  // grouping siblings with <>…</> silently fails to render.
  const inWindow = data.activeName !== '';
  const topLabel = inWindow ? data.activeName.toUpperCase() : 'NEXT PRAYER';
  const midLabel = inWindow ? 'ends' : data.nextName;
  const timeText = inWindow ? data.activeEnds12 : data.nextTime12;

  return (
    <WidgetCard C={C} padding={10}>
      {data.hasData ? (
        <FlexWidget style={{ flexDirection: 'column', width: 'match_parent', height: 'match_parent' }}>
          {/* Location sits top-right so the centre stays clear for the countdown */}
          <FlexWidget style={{ flexDirection: 'row', width: 'match_parent', justifyContent: 'flex-end' }}>
            <TextWidget
              text={data.locationLabel}
              style={{ fontSize: 11, color: C.muted, fontWeight: 'bold' }}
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
              paddingBottom: 18,
            }}
          >
            <TextWidget
              text={topLabel}
              style={{ fontSize: 10, color: C.muted, fontWeight: 'bold', paddingBottom: 2 }}
            />
            <TextWidget
              text={midLabel}
              style={{ fontSize: 12, color: C.muted, paddingBottom: 2 }}
            />
            {/* Absolute, so it stays true however long the widget goes without
                a refresh — Android caps that at roughly 30 minutes. */}
            <TextWidget
              text={timeText}
              style={{ fontSize: 26, color: C.text, fontWeight: 'bold', paddingBottom: 3 }}
            />
            {data.makruhLabel !== '' && (
              <TextWidget
                text={data.makruhLabel}
                style={{
                  fontSize: 10,
                  color: data.makruhIsNow ? C.warn : C.muted,
                  fontWeight: 'bold',
                  marginTop: 4,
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
          <TextWidget text="DeenQuest" style={{ fontSize: 17, color: C.text, fontWeight: 'bold' }} />
          <TextWidget text="Tap to set your location" style={{ fontSize: 12, color: C.muted, marginTop: 4 }} />
        </FlexWidget>
      )}
    </WidgetCard>
  );
}
