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
  // Which prayer's window we're currently inside.
  const active = data.prayers.find((p) => p.isActive);
  const activeLabel = active ? `${active.name} now` : '';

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
              justifyContent: 'center',
            }}
          >
            <TextWidget text="NEXT PRAYER" style={{ fontSize: 10, color: C.muted, fontWeight: 'bold' }} />
            <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2 }}>
              <TextWidget text={data.nextName} style={{ fontSize: 17, color: C.text, fontWeight: 'bold' }} />
              <TextWidget
                text={`  ${data.nextTime12}`}
                style={{ fontSize: 13, color: C.primary, fontWeight: 'bold' }}
              />
            </FlexWidget>
            <TextWidget
              text={data.remaining === 'now' ? "It's time" : data.remaining}
              style={{ fontSize: 30, color: C.text, fontWeight: 'bold', marginTop: 2 }}
            />
            {activeLabel !== '' && (
              <TextWidget text={activeLabel} style={{ fontSize: 11, color: C.muted, marginTop: 4 }} />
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
