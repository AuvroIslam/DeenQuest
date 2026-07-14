import React from 'react';
import { FlexWidget, TextWidget } from 'react-native-android-widget';
import { WidgetData } from './widgetData';

// Colors are hardcoded — widgets render outside React context / theme.
const C = {
  bg: '#1A1240',
  pill: '#2D1F6E',
  primary: '#A78BFA',
  text: '#F0EEFF',
  muted: '#9D99CC',
} as const;

export function NextSalahWidget({ data }: { data: WidgetData }) {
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
        justifyContent: 'center',
        alignItems: 'center',
      }}
    >
      {data.hasData ? (
        <FlexWidget style={{ flexDirection: 'column', alignItems: 'center' }}>
          <TextWidget text="NEXT PRAYER" style={{ fontSize: 10, color: C.muted, fontWeight: 'bold' }} />
          <TextWidget text={data.nextName} style={{ fontSize: 26, color: C.text, fontWeight: 'bold', marginTop: 4 }} />
          <TextWidget text={data.nextTime12} style={{ fontSize: 15, color: C.primary, marginTop: 2 }} />
          <FlexWidget
            style={{
              marginTop: 10,
              backgroundColor: C.pill,
              borderRadius: 999,
              paddingHorizontal: 14,
              paddingVertical: 6,
            }}
          >
            <TextWidget
              text={data.remaining === 'now' ? "It's time" : `in ${data.remaining}`}
              style={{ fontSize: 13, color: C.text, fontWeight: 'bold' }}
            />
          </FlexWidget>
        </FlexWidget>
      ) : (
        <FlexWidget style={{ flexDirection: 'column', alignItems: 'center' }}>
          <TextWidget text="DeenQuest" style={{ fontSize: 17, color: C.text, fontWeight: 'bold' }} />
          <TextWidget text="Tap to set your location" style={{ fontSize: 12, color: C.muted, marginTop: 4 }} />
        </FlexWidget>
      )}
    </FlexWidget>
  );
}
