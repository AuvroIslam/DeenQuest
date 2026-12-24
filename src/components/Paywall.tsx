// The Premium paywall, in three variants:
//   story      — a reader tapped "Read full story" (the story's picture on top)
//   onboarding — the last step of first-run setup, with a Skip button
//   lifetime   — the once-a-day offer when the app opens, Lifetime first
//
// When the buyer can still get the free trial, the trial is the whole offer:
// one card ("Try 3 days free, then BDT 100 a week") and one button, with the
// other plans one tap away. Prices come from the store, so each country sees
// its own currency. Closing is always one tap — no delayed X, no fake timers.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo, ActivityIndicator, Animated, Easing, Image, Linking, Modal, Platform, Pressable, ScrollView,
  StyleSheet, Text, useWindowDimensions, View, type ImageSourcePropType,
} from 'react-native';
import type { PurchasesPackage } from 'react-native-purchases';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { usePremium } from '../context/PremiumContext';
import { useTheme } from '../context/ThemeContext';
import { FEED_IMAGES } from '../data/feed/images';
import starterStories from '../data/feed/stories.json';
import { imageFor, textFor, type FeedStory } from '../lib/feed';
import { APPLE_EULA_URL, PRIVACY_POLICY_URL } from '../lib/legal';
import { FALLBACK_PRICES } from '../lib/premium-config';
import { scheduleTrialReminder } from '../lib/trial-reminder';
import { type AppColors, fontsFor, RADIUS, fitLines } from '../theme';

type Plan = 'weekly' | 'monthly' | 'lifetime';
export type PaywallVariant = 'story' | 'onboarding' | 'lifetime';

/**
 * The renewing price and free-trial length of a plan. Play only returns offers
 * the buyer is still eligible for, so `trialDays` is 0 for anyone who already
 * had a trial — the paywall never promises a trial they can't get.
 */
export function planPricing(pkg: PurchasesPackage | null, fallback: string) {
  const opt = pkg?.product.defaultOption ?? null;
  const price = opt?.fullPricePhase?.price.formatted ?? pkg?.product.priceString ?? fallback;
  const amount = opt?.fullPricePhase?.price.amountMicros != null
    ? opt.fullPricePhase.price.amountMicros / 1e6
    : pkg?.product.price ?? null;
  const currency = opt?.fullPricePhase?.price.currencyCode ?? pkg?.product.currencyCode ?? null;
  const free = opt?.freePhase?.billingPeriod;
  const trialDays = !free ? 0 : free.unit === 'DAY' ? free.value : free.unit === 'WEEK' ? free.value * 7 : 0;
  return { price, amount, currency, trialDays };
}

/** "BDT 14.29" for a weekly price, in the store's currency; null if unknown. */
function perDay(amount: number | null, currency: string | null): string | null {
  if (amount == null || !currency) return null;
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 2 }).format(amount / 7);
  } catch {
    return null;
  }
}

const COLLAGE = Object.values(FEED_IMAGES).slice(0, 5);

// The bundled starter stories, shown as cards on the onboarding/lifetime
// paywalls — the stories Premium opens, not stock art.
const STARTER = (starterStories as unknown as FeedStory[]).filter((s) => FEED_IMAGES[s.id]);
// Cards keep the pictures' own 3:2 shape so the whole illustration shows,
// with the title on the card below it rather than over the picture.
const CARD_W = 186;
const CARD_IMG_H = 124;
const CARD_H = CARD_IMG_H + 58;
const CARD_GAP = 10;

export function Paywall({
  visible,
  image,
  onClose,
  onUnlocked,
  variant = 'story',
}: {
  visible: boolean;
  /** The story picture the reader was about to open (story variant). */
  image?: ImageSourcePropType;
  onClose: () => void;
  /** Called once Premium is active, so the caller can carry on. */
  onUnlocked: () => void;
  variant?: PaywallVariant;
}) {
  const { colors, lang, t } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: winW } = useWindowDimensions();
  const heroW = winW - 44;
  const styles = useMemo(() => makeStyles(colors, lang), [colors, lang]);
  const { available, ready, weekly, monthly, lifetime, purchase, restore, isPremium } = usePremium();

  const week = planPricing(weekly, FALLBACK_PRICES.weekly);
  const month = planPricing(monthly, FALLBACK_PRICES.monthly);
  const lifetimePrice = lifetime?.product.priceString ?? FALLBACK_PRICES.lifetime;
  const trialOk = !!weekly && week.trialDays > 0;

  const [showPlans, setShowPlans] = useState(false);
  const [plan, setPlan] = useState<Plan>('lifetime');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // Every opening starts from the simple offer.
  useEffect(() => {
    if (!visible) return;
    setMessage(null);
    setShowPlans(false);
    setPlan(trialOk && variant !== 'lifetime' ? 'weekly' : 'lifetime');
  }, [visible, trialOk, variant]);

  // A purchase or restore that completes elsewhere (another device) also unlocks.
  useEffect(() => {
    if (visible && isPremium) onUnlocked();
  }, [visible, isPremium, onUnlocked]);

  // What the screen offers right now.
  const mode: 'trial' | 'lifetime' | 'list' =
    showPlans ? 'list' : variant === 'lifetime' ? 'lifetime' : trialOk ? 'trial' : 'list';
  const chosen: Plan = mode === 'trial' ? 'weekly' : mode === 'lifetime' ? 'lifetime' : plan;
  const selected = chosen === 'weekly' ? weekly : chosen === 'monthly' ? monthly : lifetime;
  const trialDays = chosen === 'weekly' ? week.trialDays : chosen === 'monthly' ? month.trialDays : 0;
  const canBuy = available && !!selected && !busy;

  const fine =
    chosen === 'lifetime'
      ? t('pw.fineLifetime')
      : trialDays > 0
        ? t(chosen === 'weekly' ? 'pw.fineTrialWeekly' : 'pw.fineTrialMonthly', {
            days: trialDays,
            price: chosen === 'weekly' ? week.price : month.price,
          })
        : t(chosen === 'weekly' ? 'pw.fineWeekly' : 'pw.fineMonthly');

  const ctaLabel = trialDays > 0 ? t('pw.startTrial') : mode === 'lifetime' ? t('pw.upgradeNow') : t('pw.continue');

  const buy = async () => {
    if (!selected) return;
    setBusy(true);
    setMessage(null);
    const result = await purchase(selected);
    setBusy(false);
    if (result === 'purchased') {
      // The onboarding promised a reminder the day before the first charge.
      if (trialDays > 0) scheduleTrialReminder(trialDays).catch(() => {});
      onUnlocked();
    } else if (result === 'failed') setMessage(t('pw.failed'));
  };

  const doRestore = async () => {
    setBusy(true);
    setMessage(null);
    const ok = await restore();
    setBusy(false);
    if (ok) onUnlocked();
    else setMessage(t('pw.nothingToRestore'));
  };

  const day = perDay(week.amount, week.currency);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.root, { paddingTop: insets.top + 8 }]}>
        <View style={styles.topBar}>
          {variant === 'onboarding' ? (
            <Pressable onPress={onClose} hitSlop={10} style={styles.skip} accessibilityRole="button">
              <Text style={styles.skipText}>{t('pw.skip')}</Text>
            </Pressable>
          ) : (
            <Pressable onPress={onClose} hitSlop={12} style={styles.close} accessibilityRole="button" accessibilityLabel={t('feed.close')}>
              <Svg width={18} height={18} viewBox="0 0 24 24">
                <Path d="M6 6l12 12M18 6 6 18" stroke={colors.text} strokeWidth={2.4} strokeLinecap="round" />
              </Svg>
            </Pressable>
          )}
        </View>

        <ScrollView contentContainerStyle={{ paddingHorizontal: 22, paddingBottom: 16 }} showsVerticalScrollIndicator={false}>
          {variant === 'story' && !!image ? (
            <Image source={image} style={[styles.hero, { width: heroW, height: Math.round(heroW / 3) }]} resizeMode="cover" />
          ) : STARTER.length >= 4 ? (
            <StoryCards styles={styles} lang={lang} />
          ) : (
            <Collage styles={styles} width={heroW} />
          )}

          <Text style={styles.title}>{t(mode === 'lifetime' ? 'pw.lifetimeTitle' : 'pw.title')}</Text>
          <Text style={styles.sub}>{t(mode === 'lifetime' ? 'pw.lifetimeSub' : 'pw.sub')}</Text>

          {(['pw.benefit1', 'pw.benefit2', 'pw.benefit3'] as const).map((k) => (
            <View key={k} style={styles.benefit}>
              <Svg width={20} height={20} viewBox="0 0 24 24">
                <Path d="M5 12.5 10 17l9-10" stroke={colors.primary} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" fill="none" />
              </Svg>
              <Text style={styles.benefitText}>{t(k)}</Text>
            </View>
          ))}

          {mode === 'trial' && (
            <View style={styles.offer}>
              <Text style={styles.offerBig}>{t('pw.tryFree', { n: week.trialDays })}</Text>
              <Text style={styles.offerThen}>
                {t('pw.thenWeekly', { price: week.price })}
                {day ? `  ·  ${t('pw.perDay', { price: day })}` : ''}
              </Text>
              <View style={styles.offerTag}>
                <Svg width={16} height={16} viewBox="0 0 24 24">
                  <Path d="M5 12.5 10 17l9-10" stroke={colors.primary} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" fill="none" />
                </Svg>
                <Text style={styles.offerTagText}>{t('pw.noPayment')}</Text>
              </View>
            </View>
          )}

          {mode === 'lifetime' && (
            <View style={styles.offer}>
              <Text style={styles.offerName}>{t('pw.lifetime')}</Text>
              <Text style={styles.offerBig}>{lifetimePrice}</Text>
              <Text style={styles.offerThen}>{t('pw.payOnce')}</Text>
            </View>
          )}

          {mode === 'list' && (
            <View style={styles.plans}>
              <PlanRow
                styles={styles}
                selected={plan === 'weekly'}
                onPress={() => setPlan('weekly')}
                name={t('pw.weekly')}
                price={week.price}
                note={t('pw.perWeek')}
                trial={week.trialDays > 0 ? t('pw.freeDays', { days: week.trialDays }) : undefined}
              />
              <PlanRow
                styles={styles}
                selected={plan === 'monthly'}
                onPress={() => setPlan('monthly')}
                name={t('pw.monthly')}
                price={month.price}
                note={t('pw.perMonth')}
                trial={month.trialDays > 0 ? t('pw.freeDays', { days: month.trialDays }) : undefined}
              />
              <PlanRow
                styles={styles}
                selected={plan === 'lifetime'}
                onPress={() => setPlan('lifetime')}
                name={t('pw.lifetime')}
                price={lifetimePrice}
                note={t('pw.payOnce')}
                badge={t('pw.bestValue')}
              />
            </View>
          )}

          {/* The other plans are always one tap away, and so is the way back. */}
          {(mode !== 'list' || trialOk || variant === 'lifetime') && (
            <Pressable
              onPress={() => setShowPlans((v) => !v)}
              hitSlop={8}
              style={styles.switch}
              accessibilityRole="button"
            >
              <Text style={styles.switchText}>
                {mode === 'list' ? (trialOk ? t('pw.trialPlans') : t('pw.lifetimeTitle')) : t('pw.otherPlans')}
              </Text>
            </Pressable>
          )}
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
              <Text style={styles.ctaText}>{ctaLabel}</Text>
            )}
          </Pressable>
          <Text style={styles.fine}>{fine}</Text>
          <View style={styles.links}>
            <Pressable onPress={doRestore} disabled={!available || busy} hitSlop={8}>
              <Text style={styles.link}>{t('pw.restore')}</Text>
            </Pressable>
            <Text style={styles.linkSep}>·</Text>
            <Pressable onPress={() => Linking.openURL(PRIVACY_POLICY_URL).catch(() => {})} hitSlop={8}>
              <Text style={styles.link}>{t('pr.privacy')}</Text>
            </Pressable>
            {/* App Store guideline 3.1.2: subscription screens link the terms. */}
            {Platform.OS === 'ios' && (
              <>
                <Text style={styles.linkSep}>·</Text>
                <Pressable onPress={() => Linking.openURL(APPLE_EULA_URL).catch(() => {})} hitSlop={8}>
                  <Text style={styles.link}>{t('pw.terms')}</Text>
                </Pressable>
              </>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

/**
 * Two rows of story cards drifting slowly in opposite directions, bleeding
 * off both edges of the screen — the stories Premium opens in full. Still for
 * anyone with reduce-motion on.
 */
function StoryCards({ styles, lang }: {
  styles: ReturnType<typeof makeStyles>;
  lang: string;
}) {
  const half = Math.ceil(STARTER.length / 2);
  const rows = [STARTER.slice(0, half), STARTER.slice(half)];
  return (
    <View style={styles.cardsWrap}>
      {rows.map((row, r) => (
        <DriftRow key={r} stories={row} reverse={r === 1} styles={styles} lang={lang} />
      ))}
    </View>
  );
}

function DriftRow({ stories, reverse, styles, lang }: {
  stories: FeedStory[];
  reverse: boolean;
  styles: ReturnType<typeof makeStyles>;
  lang: string;
}) {
  const span = stories.length * (CARD_W + CARD_GAP);
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let anim: Animated.CompositeAnimation | null = null;
    AccessibilityInfo.isReduceMotionEnabled().then((still) => {
      if (still) return;
      anim = Animated.loop(
        Animated.timing(x, { toValue: 1, duration: stories.length * 6000, easing: Easing.linear, useNativeDriver: true }),
      );
      anim.start();
    }).catch(() => {});
    return () => anim?.stop();
  }, [x, stories.length]);
  const translateX = x.interpolate({
    inputRange: [0, 1],
    outputRange: reverse ? [-span, 0] : [0, -span],
  });
  // Twice over, so the loop wraps without a gap.
  const items = [...stories, ...stories];
  return (
    <View style={styles.driftRow}>
      <Animated.View style={{ flexDirection: 'row', gap: CARD_GAP, transform: [{ translateX }], marginLeft: reverse ? -CARD_W / 2 : 0 }}>
        {items.map((s, i) => (
          <View key={`${s.id}-${i}`} style={styles.storyCard}>
            <Image source={imageFor(s)} style={styles.storyImage} resizeMode="cover" />
            <View style={styles.storyBody}>
              <Text style={styles.storyTitle} numberOfLines={2}>{textFor(s, lang).text.title}</Text>
            </View>
          </View>
        ))}
      </Animated.View>
    </View>
  );
}

/** A fan of story pictures, the middle one forward — what Premium opens. */
function Collage({ styles, width }: { styles: ReturnType<typeof makeStyles>; width: number }) {
  const mid = Math.round(width * 0.42);
  const side = Math.round(width * 0.3);
  const edge = Math.round(width * 0.22);
  const sizes = [edge, side, mid, side, edge];
  const h = (w: number) => Math.round(w * 0.62);
  return (
    <View style={[styles.collage, { height: h(mid) + 8 }]}>
      {COLLAGE.map((src, i) => {
        const w = sizes[i];
        // Neighbours tuck under each other; the centre sits on top.
        const z = i === 2 ? 3 : i === 1 || i === 3 ? 2 : 1;
        return (
          <Image
            key={i}
            source={src}
            resizeMode="cover"
            style={[
              styles.collageTile,
              { width: w, height: h(w), zIndex: z, marginLeft: i === 0 ? 0 : -Math.round(w * 0.28) },
            ]}
          />
        );
      })}
    </View>
  );
}

function PlanRow({
  styles,
  selected,
  onPress,
  name,
  price,
  note,
  badge,
  trial,
}: {
  styles: ReturnType<typeof makeStyles>;
  selected: boolean;
  onPress: () => void;
  name: string;
  price: string;
  note: string;
  badge?: string;
  /** e.g. "3 days free" — only when this buyer can still get the trial. */
  trial?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.plan, selected && styles.planOn]}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
    >
      {!!badge && <Text style={styles.badge}>{badge}</Text>}
      <View style={[styles.radio, selected && styles.radioOn]}>{selected && <View style={styles.radioDot} />}</View>
      <View style={styles.planLeft}>
        <Text style={styles.planName}>{name}</Text>
        {!!trial && <Text style={styles.trial}>{trial}</Text>}
      </View>
      <View style={styles.planRight}>
        <Text style={styles.planPrice}>{price}</Text>
        <Text style={styles.planNote}>{note}</Text>
      </View>
    </Pressable>
  );
}

function makeStyles(colors: AppColors, lang: string) {
  const f = fontsFor(lang);
  return StyleSheet.create(fitLines({
    root: { flex: 1, backgroundColor: colors.bg },
    topBar: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 22, marginBottom: 6 },
    close: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
    skip: { height: 40, paddingHorizontal: 18, borderRadius: RADIUS.full, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
    skipText: { fontFamily: f.bold, fontSize: 15, color: colors.text },
    hero: { borderRadius: RADIUS.xl, marginBottom: 16, backgroundColor: colors.raised },
    collage: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginBottom: 18 },
    // Full-bleed: cancel the scroll view's side padding so cards run off both edges.
    cardsWrap: { marginHorizontal: -22, gap: CARD_GAP, marginBottom: 20 },
    driftRow: { height: CARD_H, overflow: 'hidden' },
    storyCard: {
      width: CARD_W, height: CARD_H, borderRadius: RADIUS.lg, overflow: 'hidden',
      backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line,
    },
    storyImage: { width: CARD_W, height: CARD_IMG_H, backgroundColor: colors.raised },
    storyBody: { flex: 1, justifyContent: 'center', paddingHorizontal: 11 },
    storyTitle: { fontFamily: f.bold, fontSize: 14, lineHeight: 18, color: colors.text },
    collageTile: { borderRadius: RADIUS.lg, backgroundColor: colors.raised, borderWidth: 2, borderColor: colors.bg },
    title: { fontFamily: f.display, fontSize: 28, lineHeight: 34, color: colors.text, marginBottom: 8 },
    sub: { fontFamily: f.body, fontSize: 16, lineHeight: 23, color: colors.textSub, marginBottom: 18 },
    benefit: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 },
    benefitText: { flex: 1, fontFamily: f.semi, fontSize: 16, lineHeight: 22, color: colors.text },

    offer: {
      marginTop: 14, borderRadius: RADIUS.xl, borderWidth: 2, borderColor: colors.primary,
      backgroundColor: colors.primaryBg, paddingVertical: 20, paddingHorizontal: 20, alignItems: 'center', gap: 4,
    },
    offerName: { fontFamily: f.semi, fontSize: 15, color: colors.textSub },
    offerBig: { fontFamily: f.display, fontSize: 30, lineHeight: 36, color: colors.text, textAlign: 'center' },
    offerThen: { fontFamily: f.semi, fontSize: 15, color: colors.textSub, textAlign: 'center' },
    offerTag: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
    offerTagText: { fontFamily: f.bold, fontSize: 14, color: colors.primary },

    switch: { alignSelf: 'center', marginTop: 16, paddingVertical: 6 },
    switchText: { fontFamily: f.bold, fontSize: 15, color: colors.textSub, textDecorationLine: 'underline' },

    plans: { gap: 10, marginTop: 12 },
    plan: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: RADIUS.lg, borderWidth: 2, borderColor: colors.line, backgroundColor: colors.surface, paddingVertical: 11, paddingHorizontal: 16 },
    planOn: { borderColor: colors.primary, backgroundColor: colors.primaryBg },
    badge: { position: 'absolute', top: -11, end: 14, overflow: 'hidden', backgroundColor: colors.gold, color: '#FFFFFF', fontFamily: f.bold, fontSize: 11, paddingHorizontal: 10, paddingVertical: 3, borderRadius: RADIUS.full },
    radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
    radioOn: { borderColor: colors.primary },
    radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
    planLeft: { flex: 1, gap: 2 },
    planRight: { alignItems: 'flex-end' },
    planName: { fontFamily: f.bold, fontSize: 17, color: colors.text },
    trial: { fontFamily: f.semi, fontSize: 13, color: colors.primary },
    planPrice: { fontFamily: f.display, fontSize: 21, color: colors.text },
    planNote: { fontFamily: f.body, fontSize: 12, color: colors.textMuted },
    footer: { paddingHorizontal: 22, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line, backgroundColor: colors.bg },
    message: { fontFamily: f.semi, fontSize: 14, color: colors.danger, textAlign: 'center', marginBottom: 8 },
    cta: { height: 54, borderRadius: RADIUS.full, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
    ctaText: { fontFamily: f.bold, fontSize: 17, color: colors.onPrimary },
    fine: { fontFamily: f.body, fontSize: 12, lineHeight: 17, color: colors.textMuted, textAlign: 'center', marginTop: 10 },
    links: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10, marginTop: 8 },
    link: { fontFamily: f.semi, fontSize: 13, color: colors.textSub, textDecorationLine: 'underline' },
    linkSep: { color: colors.textMuted },
  }));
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
