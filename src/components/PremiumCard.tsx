// Profile "Your subscription" card, laid out like Upscroll's settings: the
// plan you own (with its renewal or trial-end date), an "Upgrade to Lifetime"
// row for subscribers and free readers alike, then Premium membership,
// Restore purchase and Manage subscription as plain rows.

import { ChevronRight, Crown, CreditCard, RotateCcw } from 'lucide-react-native';
import React, { useCallback, useMemo, useState } from 'react';
import { Image, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { usePremium } from '../context/PremiumContext';
import { useTheme } from '../context/ThemeContext';
import { FALLBACK_PRICES } from '../lib/premium-config';
import { type AppColors, fontsFor, RADIUS, fitLines } from '../theme';
import { Paywall, planPricing, type PaywallVariant } from './Paywall';

const APP_ICON = require('../../assets/icon.png');
const MANAGE_URL = Platform.OS === 'ios'
  ? 'https://apps.apple.com/account/subscriptions'
  : 'https://play.google.com/store/account/subscriptions?sku=premium&package=com.deenquest.mobile';

const fmtDate = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function PremiumCard() {
  const { colors, lang, t } = useTheme();
  const styles = useMemo(() => makeStyles(colors, lang), [colors, lang]);
  const { isPremium, available, restore, owned, weekly, lifetime } = usePremium();
  const [paywall, setPaywall] = useState<PaywallVariant | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const close = useCallback(() => setPaywall(null), []);

  const trialDays = planPricing(weekly, '').trialDays;
  const lifetimePrice = lifetime?.product.priceString ?? FALLBACK_PRICES.lifetime;
  const planName = owned && owned.plan !== 'lifetime' ? t(owned.plan === 'weekly' ? 'pw.weekly' : 'pw.monthly') : '';

  let headline: string;
  let detail: string;
  if (owned?.plan === 'lifetime') {
    headline = t('pr.lifetimeOwned');
    detail = t('pr.lifetimeForever');
  } else if (owned) {
    headline = t('pr.subscribedTo', { plan: planName });
    const date = owned.expiresAt ? fmtDate(owned.expiresAt) : '';
    detail = owned.inTrial ? t('pr.trialEnds', { date }) : owned.willRenew ? t('pr.renewsOn', { date }) : t('pr.endsOn', { date });
  } else {
    headline = t('pr.premium');
    detail = t('pr.notSubscribed');
  }

  const doRestore = async () => {
    setNote(null);
    setNote((await restore()) ? t('pr.restoreDone') : t('pw.nothingToRestore'));
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.card}>
        <Text style={styles.label}>{t('pr.subTitle')}</Text>
        <View style={styles.planRow}>
          <Image source={APP_ICON} style={styles.icon} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.headline, isPremium && styles.headlineOn]}>{headline}</Text>
            <Text style={styles.detail}>{detail}</Text>
          </View>
        </View>

        {!isPremium && (
          <Pressable
            onPress={() => setPaywall('story')}
            style={({ pressed }) => [styles.btn, pressed && { opacity: 0.85 }]}
            accessibilityRole="button"
          >
            <Text style={styles.btnText}>{trialDays > 0 ? t('pw.tryFree', { n: trialDays }) : t('pr.getPremium')}</Text>
          </Pressable>
        )}

        {owned?.plan !== 'lifetime' && (
          <>
            <View style={styles.divider} />
            <View style={styles.upRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.upSmall}>{t('pr.upLifetime')}</Text>
                <Text style={styles.upBig}>{t('pr.oneTime')} · {lifetimePrice}</Text>
              </View>
              <Pressable
                onPress={() => setPaywall('lifetime')}
                style={({ pressed }) => [styles.upBtn, pressed && { opacity: 0.85 }]}
                accessibilityRole="button"
              >
                <Text style={styles.upBtnText}>{t('pr.upgrade')} →</Text>
              </Pressable>
            </View>
          </>
        )}
      </View>

      <View style={[styles.card, styles.list]}>
        {!isPremium && (
          <Row styles={styles} colors={colors} icon={Crown} label={t('pr.membership')} onPress={() => setPaywall('story')} />
        )}
        <Row styles={styles} colors={colors} icon={RotateCcw} label={t('pw.restore')} onPress={doRestore} disabled={!available} />
        {owned && owned.plan !== 'lifetime' && (
          <Row
            styles={styles}
            colors={colors}
            icon={CreditCard}
            label={t('pr.manageSub')}
            onPress={() => Linking.openURL(MANAGE_URL).catch(() => {})}
          />
        )}
      </View>
      {!!note && <Text style={styles.note}>{note}</Text>}

      <Paywall visible={paywall !== null} variant={paywall ?? 'story'} onClose={close} onUnlocked={close} />
    </View>
  );
}

function Row({ styles, colors, icon: IconCmp, label, onPress, disabled }: {
  styles: ReturnType<typeof makeStyles>;
  colors: AppColors;
  icon: React.ComponentType<{ size?: number; color?: string }>;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.row, (pressed || disabled) && { opacity: disabled ? 0.5 : 0.7 }]}
      accessibilityRole="button"
    >
      <IconCmp size={20} color={colors.textSub} />
      <Text style={styles.rowText}>{label}</Text>
      <ChevronRight size={20} color={colors.textMuted} />
    </Pressable>
  );
}

function makeStyles(colors: AppColors, lang: string) {
  const f = fontsFor(lang);
  return StyleSheet.create(fitLines({
    wrap: { marginHorizontal: 20, marginBottom: 24, gap: 12 },
    card: { padding: 18, borderRadius: RADIUS.xl, backgroundColor: colors.surface },
    label: { fontFamily: f.bold, fontSize: 15, color: colors.text, marginBottom: 12 },
    planRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
    icon: { width: 52, height: 52, borderRadius: 14 },
    headline: { fontFamily: f.bold, fontSize: 17, lineHeight: 22, color: colors.text },
    headlineOn: { color: colors.primary },
    detail: { fontFamily: f.body, fontSize: 13.5, lineHeight: 19, color: colors.textMuted, marginTop: 2 },
    btn: { marginTop: 16, height: 48, borderRadius: RADIUS.full, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
    btnText: { fontFamily: f.bold, fontSize: 16, color: colors.onPrimary },
    divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.line, marginVertical: 16 },
    upRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    upSmall: { fontFamily: f.semi, fontSize: 13, color: colors.textMuted },
    upBig: { fontFamily: f.bold, fontSize: 16, color: colors.text, marginTop: 2 },
    upBtn: { height: 40, paddingHorizontal: 18, borderRadius: RADIUS.full, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
    upBtnText: { fontFamily: f.bold, fontSize: 14.5, color: colors.onPrimary },
    list: { paddingVertical: 4 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 },
    rowText: { flex: 1, fontFamily: f.semi, fontSize: 16, color: colors.text },
    note: { fontFamily: f.body, fontSize: 13, color: colors.textMuted, textAlign: 'center' },
  }));
}
