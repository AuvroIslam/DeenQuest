// Floating pill tab bar (Upscroll-style). The active tab sits in a darker pill
// that springs between positions; icons and label turn saffron.

import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import * as Haptics from 'expo-haptics';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, I18nManager, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../context/ThemeContext';
import type { StringKey } from '../lib/i18n';
import { type AppColors, fontsFor, RADIUS, fitLines } from '../theme';
import { Icon, type IconName } from './Icon';

// The Salah tab keeps the app's original line drawing of a person in prayer
// (assets/salah.png), tinted like the other icons.
const PRAY_ICON = require('../../assets/salah.png');

/** Routes shown in the bar, in order. Anything else (e.g. Reading) is hidden. */
export const TAB_ROUTES: { name: string; icon: IconName | 'pray'; label: StringKey }[] = [
  { name: 'Home', icon: 'today', label: 'tab.today' },
  { name: 'Quran', icon: 'quran', label: 'tab.quran' },
  { name: 'Feed', icon: 'feed', label: 'tab.feed' },
  { name: 'Salah', icon: 'pray', label: 'tab.salah' },
  { name: 'Profile', icon: 'profile', label: 'tab.profile' },
];

const BAR_HEIGHT = 64;
const SIDE = 16;
const INNER = 6;

export function FloatingTabBar({ state, navigation }: BottomTabBarProps) {
  const { colors, t, lang, hapticsEnabled } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => makeStyles(colors, lang), [colors, lang]);
  const [width, setWidth] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(false);
  const x = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {});
  }, []);

  const focusedName = state.routes[state.index]?.name;
  const activeIndex = Math.max(0, TAB_ROUTES.findIndex((r) => r.name === focusedName));
  const itemWidth = width > 0 ? (width - INNER * 2) / TAB_ROUTES.length : 0;

  useEffect(() => {
    if (!itemWidth) return;
    // In RTL `left: 0` is laid out as the right edge, so the pill slides the other way.
    const to = (INNER + activeIndex * itemWidth) * (I18nManager.isRTL ? -1 : 1);
    if (reduceMotion) x.setValue(to);
    else Animated.spring(x, { toValue: to, useNativeDriver: true, damping: 18, stiffness: 220, mass: 0.7 }).start();
  }, [activeIndex, itemWidth, reduceMotion, x]);

  return (
    <View style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 12) }]}>
      <View style={styles.bar} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {itemWidth > 0 && (
          <Animated.View style={[styles.activePill, { width: itemWidth, transform: [{ translateX: x }] }]} />
        )}
        {TAB_ROUTES.map((tab) => {
          const route = state.routes.find((r) => r.name === tab.name);
          if (!route) return null;
          const focused = route.name === focusedName;
          const onPress = () => {
            const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !event.defaultPrevented) {
              if (hapticsEnabled) Haptics.selectionAsync().catch(() => {});
              navigation.navigate(route.name as never);
            }
          };
          return (
            <Pressable
              key={tab.name}
              onPress={onPress}
              style={styles.item}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={t(tab.label)}
            >
              {tab.icon === 'pray' ? (
                <Image
                  source={PRAY_ICON}
                  style={[styles.prayIcon, { tintColor: focused ? colors.primary : colors.textMuted }]}
                  resizeMode="contain"
                />
              ) : (
                <Icon
                  name={tab.icon}
                  size={24}
                  color={focused ? colors.primary : colors.textMuted}
                  shade={focused ? colors.primaryDark : undefined}
                />
              )}
              <Text style={[styles.label, focused && styles.labelOn]} numberOfLines={1}>
                {t(tab.label)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function makeStyles(colors: AppColors, lang: string) {
  const f = fontsFor(lang);
  return StyleSheet.create(fitLines({
    wrap: { paddingHorizontal: SIDE, paddingTop: 8, backgroundColor: 'transparent' },
    bar: {
      height: BAR_HEIGHT,
      borderRadius: RADIUS.full,
      backgroundColor: colors.raised,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.line,
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: INNER,
    },
    activePill: {
      position: 'absolute',
      left: 0,
      top: INNER,
      bottom: INNER,
      borderRadius: RADIUS.full,
      backgroundColor: colors.surface,
    },
    item: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, height: '100%' },
    prayIcon: { width: 25, height: 25 },
    label: { fontFamily: f.semi, fontSize: 11, color: colors.textMuted },
    labelOn: { color: colors.primary },
  }));
}
