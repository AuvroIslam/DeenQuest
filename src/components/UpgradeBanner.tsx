// The Lifetime card at the top of Today, for readers without Premium (the
// spot Upscroll uses after onboarding is skipped). Hide puts it away for a
// few days; it never comes back for anyone who already has Premium.

import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { usePremium } from '../context/PremiumContext';
import { useTheme } from '../context/ThemeContext';
import { FEED_IMAGES } from '../data/feed/images';
import { FALLBACK_PRICES } from '../lib/premium-config';
import { type AppColors, fontsFor, RADIUS, fitLines } from '../theme';
import { Paywall } from './Paywall';

const HIDDEN_UNTIL_KEY = '@deenquest/upgrade_banner_hidden_until';
const HIDE_FOR_MS = 3 * 24 * 60 * 60 * 1000;
const ART = Object.values(FEED_IMAGES)[1];

export function UpgradeBanner() {
  const { colors, lang, t } = useTheme();
  const styles = useMemo(() => makeStyles(colors, lang), [colors, lang]);
  const { available, isPremium, lifetime } = usePremium();
  const [hidden, setHidden] = useState(true);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(HIDDEN_UNTIL_KEY)
      .then((v) => setHidden(!!v && Number(v) > Date.now()))
      .catch(() => setHidden(false));
  }, []);

  const hide = useCallback(() => {
    setHidden(true);
    AsyncStorage.setItem(HIDDEN_UNTIL_KEY, String(Date.now() + HIDE_FOR_MS)).catch(() => {});
  }, []);
  const close = useCallback(() => setOpen(false), []);

  if (!available || isPremium || hidden) return null;
  const price = lifetime?.product.priceString ?? FALLBACK_PRICES.lifetime;

  return (
    <View style={styles.card}>
      <Pressable onPress={hide} hitSlop={10} style={styles.hide} accessibilityRole="button" accessibilityLabel={t('home.upDismiss')}>
        <Svg width={14} height={14} viewBox="0 0 24 24">
          <Path d="M6 6l12 12M18 6 6 18" stroke={colors.textSub} strokeWidth={2.6} strokeLinecap="round" />
        </Svg>
      </Pressable>
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{t('home.upTitle')}</Text>
          <Text style={styles.sub}>{t('home.upSub', { price })}</Text>
        </View>
        <Image source={ART} style={styles.art} resizeMode="cover" />
      </View>
      <Pressable
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.cta, pressed && { opacity: 0.85 }]}
        accessibilityRole="button"
      >
        <Text style={styles.ctaText}>{t('home.upCta')}</Text>
      </Pressable>
      <Paywall visible={open} variant="lifetime" onClose={close} onUnlocked={close} />
    </View>
  );
}

function makeStyles(colors: AppColors, lang: string) {
  const f = fontsFor(lang);
  return StyleSheet.create(fitLines({
    card: { backgroundColor: colors.surface, borderRadius: RADIUS.xl, padding: 20, marginBottom: 18 },
    hide: {
      position: 'absolute', top: 12, end: 12, zIndex: 2, width: 30, height: 30, borderRadius: 15,
      backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center',
    },
    row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingEnd: 26 },
    title: { fontFamily: f.display, fontSize: 22, lineHeight: 27, color: colors.text },
    sub: { fontFamily: f.body, fontSize: 14, lineHeight: 20, color: colors.textSub, marginTop: 4 },
    art: { width: 72, height: 72, borderRadius: RADIUS.lg },
    cta: {
      marginTop: 16, height: 48, borderRadius: RADIUS.full, backgroundColor: colors.primary,
      alignItems: 'center', justifyContent: 'center',
    },
    ctaText: { fontFamily: f.bold, fontSize: 16, color: colors.onPrimary },
  }));
}
