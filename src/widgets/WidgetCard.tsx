import React from 'react';
import { FlexWidget, ImageWidget, OverlapWidget } from 'react-native-android-widget';
import { cardSurface, WidgetPalette } from './widgetTheme';

const FROST = require('../../assets/widget-frost.png');
const FROST_W = 480;
const FROST_H = 240;
const RADIUS = 20;

/**
 * Outer card for both widgets.
 *
 * The glass variants stack three layers: a translucent tinted base, a frost
 * texture (grain + specular sweep), then the content. RemoteViews cannot blur
 * what is behind a widget — there is no RenderEffect for widgets at any API
 * level — so the frost is a texture rather than a real backdrop blur.
 */
export function WidgetCard({
  C,
  padding,
  children,
}: {
  C: WidgetPalette;
  padding: number;
  children: any;
}) {
  const content = (
    <FlexWidget
      style={{
        height: 'match_parent',
        width: 'match_parent',
        padding,
        flexDirection: 'column',
      }}
    >
      {children}
    </FlexWidget>
  );

  if (!C.glass) {
    return (
      <FlexWidget
        clickAction="OPEN_APP"
        style={{
          height: 'match_parent',
          width: 'match_parent',
          ...cardSurface(C),
          borderRadius: RADIUS,
          flexDirection: 'column',
        }}
      >
        {content}
      </FlexWidget>
    );
  }

  return (
    <OverlapWidget
      clickAction="OPEN_APP"
      style={{ height: 'match_parent', width: 'match_parent', borderRadius: RADIUS, overflow: 'hidden' }}
    >
      <FlexWidget
        style={{
          height: 'match_parent',
          width: 'match_parent',
          ...cardSurface(C),
          borderRadius: RADIUS,
        }}
      />
      <ImageWidget
        image={FROST}
        imageWidth={FROST_W}
        imageHeight={FROST_H}
        resizeMode="cover"
        radius={RADIUS}
        style={{ height: 'match_parent', width: 'match_parent' }}
      />
      {content}
    </OverlapWidget>
  );
}
