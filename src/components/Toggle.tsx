// On/off switch drawn by the app instead of the platform.
// iOS 26 redrew UISwitch at a larger size than React Native lays out, so the
// native one sat high and spilled out of its row, and a coloured thumb vanished
// into a same-coloured track in dark mode. This one is the same on both phones.

import React, { useEffect, useRef } from 'react';
import { Animated, I18nManager, Pressable, StyleSheet } from 'react-native';
import { useTheme } from '../context/ThemeContext';

const W = 50;
const H = 30;
const PAD = 3;
const KNOB = H - PAD * 2;
const TRAVEL = W - KNOB - PAD * 2;

type Props = {
  value: boolean;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
  accessibilityLabel?: string;
};

export function Toggle({ value, onValueChange, disabled, accessibilityLabel }: Props) {
  const { colors } = useTheme();
  const anim = useRef(new Animated.Value(value ? 1 : 0)).current;

  useEffect(() => {
    Animated.timing(anim, { toValue: value ? 1 : 0, duration: 160, useNativeDriver: false }).start();
  }, [value, anim]);

  const backgroundColor = anim.interpolate({ inputRange: [0, 1], outputRange: [colors.cardBorder, colors.primary] });
  // In RTL the knob starts on the right, so it travels the other way.
  const translateX = anim.interpolate({ inputRange: [0, 1], outputRange: [0, I18nManager.isRTL ? -TRAVEL : TRAVEL] });

  return (
    <Pressable
      onPress={() => !disabled && onValueChange(!value)}
      hitSlop={8}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled: !!disabled }}
      accessibilityLabel={accessibilityLabel}
      style={disabled ? styles.disabled : undefined}
    >
      <Animated.View style={[styles.track, { backgroundColor }]}>
        <Animated.View style={[styles.knob, { transform: [{ translateX }] }]} />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: { width: W, height: H, borderRadius: H / 2, padding: PAD, justifyContent: 'center' },
  knob: {
    width: KNOB,
    height: KNOB,
    borderRadius: KNOB / 2,
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  disabled: { opacity: 0.5 },
});
