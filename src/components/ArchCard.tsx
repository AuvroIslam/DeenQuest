// A card shaped like a mihrab niche: a rounded arch on top, softly rounded
// shoulders at the bottom, and a thin gold frame inset along the same curve.
// Used for exactly one thing per screen — the next prayer — so it stays special.

import React, { useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../context/ThemeContext';

const INSET = 10;
const BOTTOM = 24;
const FRAME_BOTTOM = BOTTOM - INSET + 2;

export function ArchCard({
  children,
  style,
  tone = 'surface',
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** 'gold' fills the niche with the primary colour (the Salah hero). */
  tone?: 'surface' | 'gold';
}) {
  const { colors } = useTheme();
  const gold = tone === 'gold';
  // The arch radius must be exactly half the width. A bigger number looks the
  // same on top, but when radii overflow the box Android scales *all four*
  // down together, which flattened the 24dp bottom corners to about 4dp.
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const arch = width / 2;
  const innerArch = Math.max(0, (width - INSET * 2) / 2);

  return (
    <View
      onLayout={onLayout}
      style={[
        styles.outer,
        {
          backgroundColor: gold ? colors.primary : colors.surface,
          borderTopLeftRadius: arch,
          borderTopRightRadius: arch,
          // Hidden until measured, so the first frame never shows a wrong shape.
          opacity: width ? 1 : 0,
        },
        style,
      ]}
    >
      <View
        pointerEvents="none"
        style={[
          styles.frame,
          gold ? styles.frameOnGold : styles.frameOnSurface,
          { borderTopLeftRadius: innerArch, borderTopRightRadius: innerArch },
        ]}
      />
      <View style={styles.content}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    borderBottomLeftRadius: BOTTOM,
    borderBottomRightRadius: BOTTOM,
    overflow: 'hidden',
  },
  frame: {
    position: 'absolute',
    top: INSET,
    left: INSET,
    right: INSET,
    bottom: INSET,
    borderWidth: 1,
    borderBottomLeftRadius: FRAME_BOTTOM,
    borderBottomRightRadius: FRAME_BOTTOM,
  },
  frameOnSurface: { borderColor: 'rgba(201,162,77,0.45)' },
  frameOnGold: { borderColor: 'rgba(14,26,22,0.25)' },
  // The arch eats the top corners, so content starts lower and stays centred.
  content: { paddingTop: 72, paddingBottom: 28, paddingHorizontal: 28, alignItems: 'center' },
});
