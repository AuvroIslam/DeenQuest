import React from 'react';
import { FlexWidget, TextWidget } from 'react-native-android-widget';
import { WidgetData, WidgetPrayer } from './widgetData';

const C = {
  bg: '#1A1240',
  next: '#7C3AED',
  active: '#2D1F6E',
  transparent: '#00000000',
  primary: '#A78BFA',
  text: '#F0EEFF',
  textDim: '#EDE9FE',
  muted: '#9D99CC',
  divider: '#2D1F6E',
} as const;

function PrayerCol({ p }: { p: WidgetPrayer }) {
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
        paddingVertical: 8,
        marginHorizontal: 2,
        borderRadius: 12,
        backgroundColor: bg,
      }}
    >
      <TextWidget text={p.name} style={{ fontSize: 12, color: nameColor, fontWeight: 'bold' }} />
      <TextWidget text={p.time12} style={{ fontSize: 11, color: timeColor, marginTop: 3 }} />
    </FlexWidget>
  );
}

export function AllSalahWidget({ data }: { data: WidgetData }) {
  return (
    <FlexWidget
      clickAction="OPEN_APP"
      style={{
        height: 'match_parent',
        width: 'match_parent',
        backgroundColor: C.bg,
        borderRadius: 20,
        padding: 14,
        flexDirection: 'column',
      }}
    >
      {data.hasData ? (
        <FlexWidget style={{ flexDirection: 'column', width: 'match_parent' }}>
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

          {/* Next prayer banner */}
          <FlexWidget
            style={{
              flexDirection: 'row',
              width: 'match_parent',
              alignItems: 'center',
              marginTop: 8,
              marginBottom: 10,
            }}
          >
            <TextWidget text={data.nextName} style={{ fontSize: 20, color: C.text, fontWeight: 'bold' }} />
            <TextWidget
              text={`  ${data.nextTime12}`}
              style={{ fontSize: 14, color: C.primary, fontWeight: 'bold' }}
            />
            <TextWidget
              text={data.remaining === 'now' ? '  · now' : `  · in ${data.remaining}`}
              style={{ fontSize: 13, color: C.muted }}
            />
          </FlexWidget>

          {/* 5 prayers */}
          <FlexWidget style={{ flexDirection: 'row', width: 'match_parent' }}>
            {data.prayers.map((p) => (
              <PrayerCol key={p.name} p={p} />
            ))}
          </FlexWidget>
        </FlexWidget>
      ) : (
        <FlexWidget style={{ flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: 'match_parent' }}>
          <TextWidget text="DeenQuest — Prayer Times" style={{ fontSize: 16, color: C.text, fontWeight: 'bold' }} />
          <TextWidget text="Tap to set your location" style={{ fontSize: 12, color: C.muted, marginTop: 6 }} />
        </FlexWidget>
      )}
    </FlexWidget>
  );
}
