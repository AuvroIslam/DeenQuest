// The Premium paywall. Shown when a reader taps "Read full story" without
// Premium. Two plans: monthly (renews until cancelled in Google Play) and a
// one-time lifetime unlock. Prices come from the store, so each country sees
// its own currency.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type ImageSourcePropType } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { usePremium } from '../context/PremiumContext';
import { useTheme } from '../context/ThemeContext';
import { imageFor, type FeedStory } from '../lib/feed';
import { PRIVACY_POLICY_URL } from '../lib/legal';
import { FALLBACK_PRICES } from '../lib/premium-config';
import { type AppColors, fontsFor, RADIUS } from '../theme';

type Plan = 'monthly' | 'lifetime';

export function Paywall({
  visible,
  image,
  onClose,
  onUnlocked,
}: {
  visible: boolean;
  /** The story picture the reader was about to open. */
  image?: ImageSourcePropType;
  onClose: () => void;
  /** Called once Premium is active, so the caller can open the story. */
  onUnlocked: () => void;
}) {
  const { colors, lang, t } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: winW } = useWindowDimensions();
  const heroW = winW - 44;
  const styles = useMemo(() => makeStyles(colors, lang), [colors, lang]);
  const { available, ready, monthly, lifetime, purchase, restore, isPremium } = usePremium();
  const [plan, setPlan] = useState<Plan>('lifetime');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (visible) setMessage(null);
  }, [visible]);
  // A purchase or restore that completes elsewhere (another device) also unlocks.
  useEffect(() => {
    if (visible && isPremium) onUnlocked();
  }, [visible, isPremium, onUnlocked]);

  const monthlyPrice = monthly?.product.priceString ?? FALLBACK_PRICES.monthly;
  const lifetimePrice = lifetime?.product.priceString ?? FALLBACK_PRICES.lifetime;
  const selected = plan === 'monthly' ? monthly : lifetime;
  const canBuy = available && !!selected && !busy;

  const buy = async () => {
    if (!selected) return;
    setBusy(true);
    setMessage(null);
    const result = await purchase(selected);
    setBusy(false);
    if (result === 'purchased') onUnlocked();
    else if (result === 'failed') setMessage(t('pw.failed'));
  };

  const doRestore = async () => {
    setBusy(true);
    setMessage(null);
    const ok = await restore();
    setBusy(false);
    if (ok) onUnlocked();
    else setMessage(t('pw.nothingToRestore'));
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.root, { paddingTop: insets.top + 8 }]}>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 22, paddingBottom: 16 }} showsVerticalScrollIndicator={false}>
          <Pressable onPress={onClose} hitSlop={12} style={styles.close} accessibilityRole="button" accessibilityLabel={t('feed.close')}>
            <Svg width={18} height={18} viewBox="0 0 24 24">
              <Path d="M6 6l12 12M18 6 6 18" stroke={colors.text} strokeWidth={2.4} strokeLinecap="round" />
            </Svg>
          </Pressable>

          {!!image && <Image source={image} style={[styles.hero, { width: heroW, height: Math.round(heroW / 2) }]} resizeMode="cover" />}

          <Text style={styles.title}>{t('pw.title')}</Text>
          <Text style={styles.sub}>{t('pw.sub')}</Text>

          {(['pw.benefit1', 'pw.benefit2', 'pw.benefit3'] as const).map((k) => (
            <View key={k} style={styles.benefit}>
              <Svg width={20} height={20} viewBox="0 0 24 24">
                <Path d="M5 12.5 10 17l9-10" stroke={colors.primary} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" fill="none" />
              </Svg>
              <Text style={styles.benefitText}>{t(k)}</Text>
            </View>
          ))}

          <View style={styles.plans}>
            <PlanCard
              styles={styles}
              selected={plan === 'monthly'}
              onPress={() => setPlan('monthly')}
              name={t('pw.monthly')}
              price={monthlyPrice}
              note={t('pw.perMonth')}
            />
            <PlanCard
              styles={styles}
              selected={plan === 'lifetime'}
              onPress={() => setPlan('lifetime')}
              name={t('pw.lifetime')}
              price={lifetimePrice}
              note={t('pw.payOnce')}
              badge={t('pw.bestValue')}
            />
          </View>
        </ScrollView>

        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) + 4 }]}>
          {!!message && <Text style={styles.message}>{message}</Text>}
          {!available && <Text style={styles.message}>{t('pw.notReady')}</Text>}
          <Pressable
            onPress={buy}
            disabled={!canBuy}
            style={({ pressed }) => [styles.cta, (!canBuy || pressed) && { opacity: canBuy ? 0.85 : 0.5 }]}
            accessibilityRole="button"
          >
            {busy || (available && !ready) ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <Text style={styles.ctaText}>{t('pw.continue')}</Text>
            )}
          </Pressable>
          <Text style={styles.fine}>{plan === 'monthly' ? t('pw.fineMonthly') : t('pw.fineLifetime')}</Text>
          <View style={styles.links}>
            <Pressable onPress={doRestore} disabled={!available || busy} hitSlop={8}>
              <Text style={styles.link}>{t('pw.restore')}</Text>
            </Pressable>
            <Text style={styles.linkSep}>·</Text>
            <Pressable onPress={() => Linking.openURL(PRIVACY_POLICY_URL).catch(() => {})} hitSlop={8}>
              <Text style={styles.link}>{t('pr.privacy')}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function PlanCard({
  styles,
  selected,
  onPress,
  name,
  price,
  note,
  badge,
}: {
  styles: ReturnType<typeof makeStyles>;
  selected: boolean;
  onPress: () => void;
  name: string;
  price: string;
  note: string;
  badge?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.plan, selected && styles.planOn]}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
    >
      {!!badge && <Text style={styles.badge}>{badge}</Text>}
      <Text style={styles.planName}>{name}</Text>
      <Text style={styles.planPrice}>{price}</Text>
      <Text style={styles.planNote}>{note}</Text>
    </Pressable>
  );
}

function makeStyles(colors: AppColors, lang: string) {
  const f = fontsFor(lang);
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    close: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
    hero: { borderRadius: RADIUS.xl, marginBottom: 20, backgroundColor: colors.raised },
    title: { fontFamily: f.display, fontSize: 28, lineHeight: 34, color: colors.text, marginBottom: 8 },
    sub: { fontFamily: f.body, fontSize: 16, lineHeight: 23, color: colors.textSub, marginBottom: 18 },
    benefit: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
    benefitText: { flex: 1, fontFamily: f.semi, fontSize: 16, lineHeight: 22, color: colors.text },
    plans: { flexDirection: 'row', gap: 12, marginTop: 14 },
    plan: { flex: 1, borderRadius: RADIUS.lg, borderWidth: 2, borderColor: colors.line, backgroundColor: colors.surface, paddingVertical: 18, paddingHorizontal: 14, alignItems: 'center', gap: 4 },
    planOn: { borderColor: colors.primary, backgroundColor: colors.primaryBg },
    badge: { position: 'absolute', top: -12, overflow: 'hidden', backgroundColor: colors.gold, color: '#FFFFFF', fontFamily: f.bold, fontSize: 11, paddingHorizontal: 10, paddingVertical: 3, borderRadius: RADIUS.full },
    planName: { fontFamily: f.semi, fontSize: 15, color: colors.textSub },
    planPrice: { fontFamily: f.display, fontSize: 24, color: colors.text },
    planNote: { fontFamily: f.body, fontSize: 13, color: colors.textMuted },
    footer: { paddingHorizontal: 22, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line, backgroundColor: colors.bg },
    message: { fontFamily: f.semi, fontSize: 14, color: colors.danger, textAlign: 'center', marginBottom: 8 },
    cta: { height: 54, borderRadius: RADIUS.full, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
    ctaText: { fontFamily: f.bold, fontSize: 17, color: colors.onPrimary },
    fine: { fontFamily: f.body, fontSize: 12, lineHeight: 17, color: colors.textMuted, textAlign: 'center', marginTop: 10 },
    links: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10, marginTop: 8 },
    link: { fontFamily: f.semi, fontSize: 13, color: colors.textSub, textDecorationLine: 'underline' },
    linkSep: { color: colors.textMuted },
  });
}

/**
 * Wraps "open this story" so it asks for Premium first. `request(story)`
 * opens it straight away for Premium readers; otherwise it shows the paywall
 * and opens the story once a purchase or restore succeeds. Render `paywall`
 * once in the screen. `onOpen` must be stable (a state setter is).
 */
export function usePremiumGate(onOpen: (s: FeedStory) => void) {
  const { isPremium } = usePremium();
  const [pending, setPending] = useState<FeedStory | null>(null);
  const pendingRef = useRef<FeedStory | null>(null);
  pendingRef.current = pending;
  const request = useCallback(
    (s: FeedStory) => {
      if (isPremium) onOpen(s);
      else setPending(s);
    },
    [isPremium, onOpen],
  );
  const unlocked = useCallback(() => {
    const s = pendingRef.current;
    setPending(null);
    if (s) onOpen(s);
  }, [onOpen]);
  const close = useCallback(() => setPending(null), []);
  const paywall = (
    <Paywall visible={!!pending} image={pending ? imageFor(pending) : undefined} onClose={close} onUnlocked={unlocked} />
  );
  return { request, paywall };
}
