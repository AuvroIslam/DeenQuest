import React from 'react';
import { FlexWidget, TextWidget } from 'react-native-android-widget';
import { WidgetCard } from './WidgetCard';
import { WidgetData, WidgetPrayer } from './widgetData';
import { paletteFor, WidgetPalette, WidgetTheme } from './widgetTheme';

function PrayerCol({ p, C }: { p: WidgetPrayer; C: WidgetPalette }) {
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
        paddingVertical: 10,
        marginHorizontal: 2,
        borderRadius: 12,
        backgroundColor: bg,
      }}
    >
      {/* paddingBottom keeps descenders in — without it the "j" in Fajr and
          the "g" in Maghrib are clipped and read as "Fair" and "Maqhrib". */}
      <TextWidget
        text={p.name}
        style={{ fontSize: 12, color: nameColor, fontWeight: 'bold', paddingBottom: 3 }}
      />
      <TextWidget
        text={p.time12}
        style={{ fontSize: 11, color: timeColor, marginTop: 1, paddingBottom: 2 }}
      />
    </FlexWidget>
  );
}

export function AllSalahWidget({ data, theme = 'dark' }: { data: WidgetData; theme?: WidgetTheme }) {
  const C = paletteFor(theme);
  return (
    <WidgetCard C={C} padding={14}>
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
            <TextWidget text={data.locationLabel} style={{ fontSize: 12, color: C.muted, fontWeight: 'bold' }} />
            <TextWidget text={data.hijri} style={{ fontSize: 11, color: C.muted }} />
          </FlexWidget>

          {/* Hero — the countdown is the thing you glance at, so it leads */}
          <FlexWidget
            style={{
              flexDirection: 'column',
              width: 'match_parent',
              alignItems: 'center',
              marginTop: 8,
              marginBottom: 10,
            }}
          >
            {/* Absolute times only. The widget refreshes at most every ~30
                minutes, so a countdown would be wrong most of the time. */}
            <TextWidget
              text={data.activeName !== '' ? `${data.activeName} ends` : `${data.nextName} at`}
              style={{ fontSize: 13, color: C.muted, fontWeight: 'bold', paddingBottom: 2 }}
            />
            <TextWidget
              text={data.activeName !== '' ? data.activeEnds12 : data.nextTime12}
              style={{ fontSize: 32, color: C.text, fontWeight: 'bold', paddingBottom: 4 }}
            />
            {/* Just the name: the current window's end time IS the next
                prayer's start, so repeating the number says nothing. */}
            {data.activeName !== '' && (
              <TextWidget
                text={`next · ${data.nextName}`}
                style={{ fontSize: 11, color: C.muted, paddingBottom: 2 }}
              />
            )}
          </FlexWidget>

          {/* Discouraged period — the one we are in, or the next one still to
              come today, so the user sees it before it arrives. */}
          {data.makruhLabel !== '' && (
            <TextWidget
              text={data.makruhLabel}
              style={{
                fontSize: 11,
                color: data.makruhIsNow ? C.warn : C.muted,
                fontWeight: 'bold',
                width: 'match_parent',
                textAlign: 'center',
                marginBottom: 8,
              }}
            />
          )}

          {/* 5 prayers — natural height; the column below spreads the sections */}
          <FlexWidget style={{ flexDirection: 'row', width: 'match_parent' }}>
            {data.prayers.map((p) => (
              <PrayerCol key={p.name} p={p} C={C} />
            ))}
          </FlexWidget>
        </FlexWidget>
      ) : (
        <FlexWidget style={{ flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: 'match_parent' }}>
          <TextWidget text="DeenQuest — Prayer Times" style={{ fontSize: 16, color: C.text, fontWeight: 'bold' }} />
          <TextWidget text="Tap to set your location" style={{ fontSize: 12, color: C.muted, marginTop: 6 }} />
        </FlexWidget>
      )}
    </WidgetCard>
  );
}
