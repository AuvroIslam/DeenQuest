// A bottom sheet that slides up when it mounts. Pair it with a Modal using
// animationType="none" so the dim backdrop simply appears and only the sheet
// moves. (animationType="slide" drags the backdrop up with the sheet.)
//
// It is a Pressable so taps inside the sheet never reach the backdrop's
// close handler; give it the sheet's own style.

import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Pressable, type StyleProp, type ViewStyle } from 'react-native';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function SlideUp({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const y = useRef(new Animated.Value(700)).current;

  useEffect(() => {
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduce) => {
        if (cancelled) return;
        if (reduce) y.setValue(0);
        else Animated.spring(y, { toValue: 0, useNativeDriver: true, damping: 24, stiffness: 260, mass: 0.8 }).start();
      });
    return () => {
      cancelled = true;
    };
  }, [y]);

  return (
    <AnimatedPressable onPress={() => {}} style={[style, { transform: [{ translateY: y }] }]}>
      {children}
    </AnimatedPressable>
  );
}
