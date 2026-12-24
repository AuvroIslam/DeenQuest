// First-run onboarding, Upscroll-style: a short auto-playing intro, then one
// question per screen with a thin progress bar, crossfading between steps.
// Answers are kept on the phone until the user has an account; GoalSetupScreen
// applies the stored plan right after sign-in, so nobody is asked twice.

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { ArrowLeft, Bell, Check, MapPin, Search } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo, ActivityIndicator, Animated, Easing, Image, Platform, Pressable,
  ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArchCard } from '../components/ArchCard';
import { Icon, type IconName } from '../components/Icon';
import { Paywall, planPricing } from '../components/Paywall';
import { usePremium } from '../context/PremiumContext';
import { useTheme } from '../context/ThemeContext';
import { triggerHaptic } from '../lib/haptics';
import { LANGUAGES, type StringKey } from '../lib/i18n';
import { geocodeCity, getDeviceLocation } from '../lib/location';
import { getPrayerSettings, setPrayerLocation, setPrayerSettings } from '../lib/prayer-storage';
import { syncPrayerData } from '../lib/prayer-sync';
import { fontsFor, RADIUS, type AppColors, fitLines, FONTS } from '../theme';
import type { TimePerDay } from '../types';
import { applyDirection, restartApp } from '../lib/layout-direction';

export const ONBOARDING_KEY = '@deenquest_onboarded';
/** The daily-minutes answer, applied to the account by GoalSetupScreen. */
export const PENDING_PLAN_KEY = '@deenquest/pending_plan';
const GOALS_KEY = '@deenquest/goals';

const PRAY_ICON = require('../../assets/salah.png');
const APP_ICON = require('../../assets/icon.png');

const INTRO: { title: StringKey; sub: StringKey; icon: IconName | 'pray' }[] = [
  { title: 'ob.s1Title', sub: 'ob.s1Sub', icon: 'quran' },
  { title: 'ob.s2Title', sub: 'ob.s2Sub', icon: 'pray' },
  { title: 'ob.s3Title', sub: 'ob.s3Sub', icon: 'lamp' },
];
const INTRO_MS = 4200;

const GOALS: { id: string; label: StringKey; icon: IconName | 'pray' }[] = [
  { id: 'quran', label: 'ob.goalQuran', icon: 'quran' },
  { id: 'salah', label: 'ob.goalSalah', icon: 'pray' },
  { id: 'meaning', label: 'ob.goalMeaning', icon: 'lamp' },
  { id: 'habit', label: 'ob.goalHabit', icon: 'today' },
];

const PLANS: { minutes: TimePerDay; ayahs: number; time: StringKey }[] = [
  { minutes: 5, ayahs: 16, time: 'ob.time5' },
  { minutes: 10, ayahs: 24, time: 'ob.time10' },
  { minutes: 15, ayahs: 30, time: 'ob.time15' },
];

type Step =
  | 'intro' | 'setup' | 'lang' | 'goals' | 'minutes' | 'phone' | 'location' | 'notif'
  | 'news' | 'bad' | 'good' | 'preparing' | 'plan' | 'trial' | 'remind' | 'paywall';
// The steps that count towards the progress bar.
const QUESTIONS: Step[] = ['lang', 'goals', 'minutes', 'phone', 'location', 'notif'];

/** Hours a day on the phone, by answer. The middle of each range. */
const PHONE: { hours: number; label: StringKey }[] = [
  { hours: 1.5, label: 'ob.phone1' },
  { hours: 3, label: 'ob.phone2' },
  { hours: 5, label: 'ob.phone3' },
  { hours: 7, label: 'ob.phone4' },
];
/** Ayahs in the Quran — the plan's ayahs a day turn this into months. */
const QURAN_AYAHS = 6236;

export default function OnboardingScreen({ onDone }: { onDone: () => void }) {
  const { colors, hapticsEnabled, t, lang, setLang } = useTheme();
  const styles = useMemo(() => makeStyles(colors, lang), [colors, lang]);

  const [step, setStep] = useState<Step>('intro');
  const [history, setHistory] = useState<Step[]>([]);
  const [goals, setGoals] = useState<string[]>([]);
  const [plan, setPlan] = useState<TimePerDay>(10);
  const [phoneHours, setPhoneHours] = useState<number | null>(null);
  const [placeSet, setPlaceSet] = useState<string | null>(null);

  // Premium is offered at the end of setup only when it can actually be bought,
  // and the trial screens only when Play says this person can still get one.
  const { available, isPremium, weekly } = usePremium();
  const offerPremium = available && !isPremium;
  const trialDays = planPricing(weekly, '').trialDays;
  const ayahsPerDay = PLANS.find((p) => p.minutes === plan)!.ayahs;
  const yearDays = Math.round(((phoneHours ?? 3) * 365) / 24);
  const quranMonths = Math.max(1, Math.round(QURAN_AYAHS / ayahsPerDay / 30));
  const [reduceMotion, setReduceMotion] = useState(false);

  // One crossfade per step change: fade out, swap, fade and lift in.
  const fade = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {});
  }, []);

  const go = useCallback((next: Step, push = true) => {
    triggerHaptic(hapticsEnabled, 'light');
    Animated.timing(fade, { toValue: 0, duration: reduceMotion ? 0 : 140, useNativeDriver: true }).start(() => {
      if (push) setHistory((h) => [...h, step]);
      setStep(next);
      Animated.timing(fade, {
        toValue: 1, duration: reduceMotion ? 0 : 220, easing: Easing.out(Easing.cubic), useNativeDriver: true,
      }).start();
    });
  }, [fade, hapticsEnabled, reduceMotion, step]);

  const back = () => {
    const prev = history[history.length - 1];
    if (!prev || prev === 'intro' || prev === 'setup') return;
    setHistory((h) => h.slice(0, -1));
    go(prev, false);
  };

  const finish = async () => {
    await AsyncStorage.multiSet([
      [PENDING_PLAN_KEY, String(plan)],
      [GOALS_KEY, JSON.stringify(goals)],
      [ONBOARDING_KEY, 'true'],
    ]).catch(() => {});
    // A right-to-left language picked above only mirrors the layout after a
    // restart, which was held back until onboarding is stored as done.
    if (applyDirection(lang)) { restartApp(); return; }
    onDone();
  };

  const lift = fade.interpolate({ inputRange: [0, 1], outputRange: [reduceMotion ? 0 : 12, 0] });
  const qIndex = QUESTIONS.indexOf(step);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      {qIndex >= 0 && (
        <View style={styles.topBar}>
          <Pressable
            onPress={back}
            hitSlop={10}
            style={[styles.backBtn, qIndex === 0 && styles.hidden]}
            accessibilityRole="button"
            accessibilityLabel={t('ob.back')}
            disabled={qIndex === 0}
          >
            <ArrowLeft size={22} color={colors.text} />
          </Pressable>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${((qIndex + 1) / QUESTIONS.length) * 100}%` }]} />
          </View>
          <View style={styles.backBtnSpacer} />
        </View>
      )}

      <Animated.View style={[styles.body, { opacity: fade, transform: [{ translateY: lift }] }]}>
        {step === 'intro' && <Intro styles={styles} colors={colors} onDone={() => go('setup')} reduceMotion={reduceMotion} />}
        {step === 'setup' && <Interstitial styles={styles} text={t('ob.setup')} onDone={() => go('lang')} />}

        {step === 'lang' && (
          <Question styles={styles} title={t('ob.langQ')}>
            {LANGUAGES.map((l) => (
              <OptionPill
                key={l.id}
                styles={styles}
                colors={colors}
                label={l.native}
                selected={lang === l.id}
                onPress={() => setLang(l.id, { deferRestart: true })}
              />
            ))}
          </Question>
        )}

        {step === 'goals' && (
          <Question styles={styles} title={t('ob.goalsQ')} sub={t('ob.goalsSub')}>
            {GOALS.map((g) => (
              <OptionPill
                key={g.id}
                styles={styles}
                colors={colors}
                icon={g.icon}
                label={t(g.label)}
                selected={goals.includes(g.id)}
                onPress={() => setGoals((s) => (s.includes(g.id) ? s.filter((x) => x !== g.id) : [...s, g.id]))}
              />
            ))}
          </Question>
        )}

        {step === 'minutes' && (
          <MinutesStep styles={styles} plan={plan} setPlan={setPlan} hapticsEnabled={hapticsEnabled} />
        )}

        {step === 'phone' && (
          <Question styles={styles} title={t('ob.phoneQ')} sub={t('ob.phoneSub')}>
            {PHONE.map((p) => (
              <OptionPill
                key={p.hours}
                styles={styles}
                colors={colors}
                label={t(p.label)}
                selected={phoneHours === p.hours}
                onPress={() => setPhoneHours(p.hours)}
              />
            ))}
          </Question>
        )}

        {step === 'news' && (
          <View style={styles.center}>
            <Text style={styles.newsTitle}>{t('ob.newsTitle')}</Text>
          </View>
        )}

        {/* The two numbers are worked out from the answers, nothing invented. */}
        {step === 'bad' && (
          <View style={styles.center}>
            <Text style={styles.lead}>{t('ob.badLead')}</Text>
            <Text style={[styles.bigNumber, { color: colors.textSub }]}>{t('ob.days', { n: yearDays })}</Text>
            <Text style={styles.lead}>{t('ob.badTail')}</Text>
            <Text style={styles.footnote}>{t('ob.badNote')}</Text>
          </View>
        )}

        {step === 'good' && (
          <View style={styles.center}>
            <Text style={styles.lead}>{t('ob.goodLead', { n: plan })}</Text>
            <Text style={[styles.bigNumber, { color: colors.primary }]}>{t('ob.goodBig')}</Text>
            <Text style={styles.lead}>{t('ob.goodTail', { m: quranMonths })}</Text>
            <Text style={styles.footnote}>{t('ob.goodNote', { a: ayahsPerDay })}</Text>
          </View>
        )}

        {step === 'trial' && (
          <View style={styles.center}>
            <Text style={styles.newsTitle}>
              {t('ob.trialA')}{'\n'}
              <Text style={{ color: colors.primary }}>{t('ob.trialB', { n: trialDays })}</Text>{'\n'}
              {t('ob.trialC')}
            </Text>
          </View>
        )}

        {step === 'remind' && (
          <View style={styles.center}>
            <View style={styles.bell}>
              <Bell size={44} color={colors.gold} fill={colors.gold} />
            </View>
            <Text style={styles.newsTitle}>
              {t('ob.remindA')}{'\n'}
              <Text style={{ color: colors.primary }}>{t('ob.remindB')}</Text>{'\n'}
              {t('ob.remindC')}
            </Text>
          </View>
        )}

        {step === 'location' && (
          <LocationStep
            styles={styles}
            colors={colors}
            onDone={(place) => { setPlaceSet(place); go('notif'); }}
          />
        )}

        {step === 'notif' && <NotifStep styles={styles} colors={colors} onDone={() => go('news')} />}

        {step === 'preparing' && <Preparing styles={styles} onDone={() => go('plan')} reduceMotion={reduceMotion} />}

        {step === 'plan' && (
          <View style={styles.center}>
            <ArchCard style={styles.planArch}>
              <Icon name="quran" size={72} color={colors.primary} shade={colors.primaryDark} />
            </ArchCard>
            <Text style={styles.bigTitle}>{t('ob.planTitle')}</Text>
            <Text style={styles.lead}>
              {t('ob.planBody', { n: plan, time: t(PLANS.find((p) => p.minutes === plan)!.time) })}
            </Text>
            <Text style={styles.note}>{placeSet ? t('ob.planPrayer') : t('ob.planNoPrayer')}</Text>
          </View>
        )}
      </Animated.View>

      {/* Skip and a purchase both finish setup; the paywall never traps anyone. */}
      <Paywall visible={step === 'paywall'} variant="onboarding" onClose={finish} onUnlocked={finish} />

      {/* One primary action per step, always in the same place. */}
      <View style={styles.footer}>
        {step === 'intro' && <PrimaryButton styles={styles} label={t('ob.start')} onPress={() => go('setup')} />}
        {step === 'lang' && <PrimaryButton styles={styles} label={t('ob.continue')} onPress={() => go('goals')} />}
        {step === 'goals' && (
          <PrimaryButton styles={styles} label={t('ob.continue')} disabled={goals.length === 0} onPress={() => go('minutes')} />
        )}
        {step === 'minutes' && <PrimaryButton styles={styles} label={t('ob.continue')} onPress={() => go('phone')} />}
        {step === 'phone' && (
          <PrimaryButton styles={styles} label={t('ob.continue')} disabled={phoneHours === null} onPress={() => go('location')} />
        )}
        {step === 'news' && <PrimaryButton styles={styles} label={t('ob.continue')} onPress={() => go('bad')} />}
        {step === 'bad' && <PrimaryButton styles={styles} label={t('ob.continue')} onPress={() => go('good')} />}
        {step === 'good' && <PrimaryButton styles={styles} label={t('ob.goodCta')} onPress={() => go('preparing')} />}
        {step === 'trial' && <PrimaryButton styles={styles} label={t('ob.continue')} onPress={() => go('remind')} />}
        {step === 'remind' && <PrimaryButton styles={styles} label={t('ob.continue')} onPress={() => go('paywall')} />}
        {step === 'plan' && (
          <PrimaryButton
            styles={styles}
            label={t('ob.savePlan')}
            onPress={() => (offerPremium ? go(trialDays > 0 ? 'trial' : 'paywall') : finish())}
          />
        )}
      </View>
    </SafeAreaView>
  );
}

// ── Steps ──────────────────────────────────────────────────────────────

type S = ReturnType<typeof makeStyles>;

function Intro({ styles, colors, onDone, reduceMotion }: {
  styles: S; colors: AppColors; onDone: () => void; reduceMotion: boolean;
}) {
  const { t } = useTheme();
  const [i, setI] = useState(0);
  const fill = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    fill.setValue(0);
    const anim = Animated.timing(fill, { toValue: 1, duration: INTRO_MS, easing: Easing.linear, useNativeDriver: false });
    anim.start(({ finished }) => {
      if (!finished) return;
      if (i < INTRO.length - 1) setI(i + 1);
    });
    return () => anim.stop();
  }, [i, fill]);

  const slide = INTRO[i];
  return (
    <View style={styles.introWrap}>
      <View style={styles.segments}>
        {INTRO.map((_, k) => (
          <View key={k} style={styles.segment}>
            <Animated.View
              style={[
                styles.segmentFill,
                {
                  width: k < i ? '100%' : k > i ? '0%'
                    : (reduceMotion ? '100%' : fill.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] })),
                },
              ]}
            />
          </View>
        ))}
      </View>

      <Pressable
        style={styles.introTap}
        onPress={() => (i < INTRO.length - 1 ? setI(i + 1) : onDone())}
        accessibilityRole="button"
        accessibilityLabel={t(slide.title)}
      >
        <ArchCard style={styles.introArch}>
          <Glyph name={slide.icon} size={96} colors={colors} />
        </ArchCard>
        <Text style={styles.bigTitle}>{t(slide.title)}</Text>
        <Text style={styles.lead}>{t(slide.sub)}</Text>
      </Pressable>
    </View>
  );
}

function Interstitial({ styles, text, onDone }: { styles: S; text: string; onDone: () => void }) {
  useEffect(() => {
    const id = setTimeout(onDone, 1700);
    return () => clearTimeout(id);
  }, [onDone]);
  return (
    <View style={styles.center}>
      <Text style={styles.bigTitle}>{text}</Text>
    </View>
  );
}

function Question({ styles, title, sub, children }: {
  styles: S; title: string; sub?: string; children: React.ReactNode;
}) {
  // Scrolls: 7 language pills under a two-line title do not fit a 667 pt
  // window (iPhone SE, or an iPhone app on an iPad), and the last options
  // would sit hidden under the Continue footer.
  return (
    <ScrollView style={styles.questionScroll} contentContainerStyle={styles.questionContent}>
      <Text style={styles.qTitle}>{title}</Text>
      {!!sub && <Text style={styles.qSub}>{sub}</Text>}
      <View style={styles.options}>{children}</View>
    </ScrollView>
  );
}

function MinutesStep({ styles, plan, setPlan, hapticsEnabled }: {
  styles: S; plan: TimePerDay; setPlan: (p: TimePerDay) => void; hapticsEnabled: boolean;
}) {
  const { t } = useTheme();
  const current = PLANS.find((p) => p.minutes === plan)!;
  return (
    <View style={styles.question}>
      <Text style={styles.qTitle}>{t('ob.minutesQ')}</Text>
      <View style={styles.minutesBlock}>
        <Text style={styles.minutesNum}>{plan}</Text>
        <Text style={styles.minutesUnit}>{t('ob.minutesUnit')}</Text>
      </View>
      <View style={styles.stepper} accessibilityRole="radiogroup">
        {PLANS.map((p) => {
          const on = p.minutes === plan;
          return (
            <Pressable
              key={p.minutes}
              onPress={() => { triggerHaptic(hapticsEnabled, 'light'); setPlan(p.minutes); }}
              style={[styles.stepperItem, on && styles.stepperItemOn]}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
            >
              <Text style={[styles.stepperText, on && styles.stepperTextOn]}>{p.minutes}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.estimate}>{t('ob.minutesEst', { ayahs: current.ayahs, time: t(current.time) })}</Text>
    </View>
  );
}

function LocationStep({ styles, colors, onDone }: {
  styles: S; colors: AppColors; onDone: (place: string | null) => void;
}) {
  const { t } = useTheme();
  const [busy, setBusy] = useState(false);
  const [typing, setTyping] = useState(false);
  const [city, setCity] = useState('');
  const [failed, setFailed] = useState<'gps' | 'city' | null>(null);

  const apply = async (
    resolve: () => Promise<{ latitude: number; longitude: number; label: string } | null>,
    source: 'gps' | 'city',
  ) => {
    setBusy(true);
    setFailed(null);
    const loc = await resolve().catch(() => null);
    if (!loc) { setBusy(false); setFailed(source); return; }
    await setPrayerLocation({ ...loc, source });
    // Prayer times, adhan notifications and widgets all come from this sync.
    // It runs in the background: onboarding never waits on the network or the
    // alarm scheduler, and the app syncs again after sign-in anyway.
    syncPrayerData(true).catch(() => null);
    setBusy(false);
    onDone(loc.label);
  };

  return (
    <ScrollView style={styles.questionScroll} contentContainerStyle={styles.questionContent}>
      <ArchCard style={styles.smallArch}>
        <Glyph name="pray" size={64} colors={colors} />
      </ArchCard>
      <Text style={styles.qTitle}>{t('ob.locQ')}</Text>
      <Text style={styles.qSub}>{t('ob.locSub')}</Text>

      <View style={styles.stack}>
        {busy ? (
          <ActivityIndicator color={colors.primary} style={{ marginVertical: 18 }} />
        ) : typing ? (
          <View style={styles.cityRow}>
            <Search size={18} color={colors.textMuted} />
            <TextInput
              style={styles.cityInput}
              placeholder={t('ob.locCityPh')}
              placeholderTextColor={colors.textMuted}
              value={city}
              onChangeText={(v) => { setCity(v); setFailed(null); }}
              autoFocus
              returnKeyType="search"
              onSubmitEditing={() => city.trim() && apply(() => geocodeCity(city.trim()), 'city')}
            />
            <Pressable onPress={() => city.trim() && apply(() => geocodeCity(city.trim()), 'city')} hitSlop={8}>
              <Text style={styles.cityFind}>{t('ob.locFind')}</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <PrimaryButton
              styles={styles}
              label={t('ob.locUse')}
              icon={<MapPin size={18} color={colors.onPrimary} />}
              onPress={() => apply(getDeviceLocation, 'gps')}
            />
            <SecondaryButton styles={styles} label={t('ob.locCity')} onPress={() => setTyping(true)} />
          </>
        )}
        {failed && <Text style={styles.error}>{t(failed === 'gps' ? 'ob.locGpsFailed' : 'ob.locFailed')}</Text>}
        {/* iOS (App Store 5.1.1(iv)): no way out before the system prompt
            has had its turn. Typing a city is the real alternative; "Not
            now" appears only after something failed, so nobody is stuck. */}
        {!busy && (Platform.OS !== 'ios' || failed) && (
          <TextButton styles={styles} label={t('ob.notNow')} onPress={() => onDone(null)} />
        )}
      </View>
    </ScrollView>
  );
}

/**
 * The person said no: record it, so no background sync or screen asks again
 * on its own. The Salah screen's switch shows "off" and is the way back.
 */
async function turnOffPrayerNotifications(): Promise<void> {
  const settings = await getPrayerSettings().catch(() => null);
  if (settings?.notificationsEnabled) {
    await setPrayerSettings({ ...settings, notificationsEnabled: false }).catch(() => {});
  }
}

function NotifStep({ styles, colors, onDone }: { styles: S; colors: AppColors; onDone: () => void }) {
  const { t, pn } = useTheme();
  const [busy, setBusy] = useState(false);
  const ask = async () => {
    setBusy(true);
    const res = await Notifications.requestPermissionsAsync().catch(() => null);
    if (res?.status !== 'granted') await turnOffPrayerNotifications();
    setBusy(false);
    onDone();
  };
  const notNow = async () => {
    await turnOffPrayerNotifications();
    onDone();
  };
  return (
    <ScrollView style={styles.questionScroll} contentContainerStyle={styles.questionContent}>
      {/* What the user is agreeing to, shown before Android asks. */}
      <View style={styles.mockNotif}>
        {/* The real app icon, as Android shows it on the notification. */}
        <Image source={APP_ICON} style={styles.mockIcon} resizeMode="cover" />
        <View style={{ flex: 1 }}>
          <Text style={styles.mockApp}>DeenQuest</Text>
          <Text style={styles.mockTitle}>{pn('Asr')}</Text>
          <Text style={styles.mockBody}>{t('ob.notifMockBody')}</Text>
        </View>
      </View>
      <Text style={styles.qTitle}>{t('ob.notifQ')}</Text>
      <Text style={styles.qSub}>{t('ob.notifSub')}</Text>
      <View style={styles.stack}>
        {busy
          ? <ActivityIndicator color={colors.primary} style={{ marginVertical: 18 }} />
          // iOS (App Store 5.1.1(iv)): a neutral "Continue" straight into the
          // system prompt, which has its own "Don't Allow".
          : <PrimaryButton styles={styles} label={t(Platform.OS === 'ios' ? 'ob.continue' : 'ob.notifOn')} onPress={ask} />}
        {!busy && Platform.OS !== 'ios' && <TextButton styles={styles} label={t('ob.notNow')} onPress={notNow} />}
      </View>
    </ScrollView>
  );
}

function Preparing({ styles, onDone, reduceMotion }: { styles: S; onDone: () => void; reduceMotion: boolean }) {
  const { t } = useTheme();
  const fill = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(fill, {
      toValue: 1, duration: reduceMotion ? 300 : 1800, easing: Easing.inOut(Easing.cubic), useNativeDriver: false,
    }).start(({ finished }) => finished && onDone());
  }, [fill, onDone, reduceMotion]);
  return (
    <View style={[styles.center, { alignItems: 'stretch' }]}>
      <Text style={styles.preparing}>{t('ob.preparing')}</Text>
      <View style={styles.prepTrack}>
        <Animated.View style={[styles.prepFill, { width: fill.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]} />
      </View>
    </View>
  );
}

// ── Pieces ─────────────────────────────────────────────────────────────

function Glyph({ name, size, colors }: { name: IconName | 'pray'; size: number; colors: AppColors }) {
  if (name === 'pray') {
    return <Image source={PRAY_ICON} style={{ width: size, height: size, tintColor: colors.primary }} resizeMode="contain" />;
  }
  return <Icon name={name} size={size} color={colors.primary} shade={colors.primaryDark} />;
}

function OptionPill({ styles, colors, label, icon, selected, onPress }: {
  styles: S; colors: AppColors; label: string; icon?: IconName | 'pray'; selected: boolean; onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.pill, selected && styles.pillOn, pressed && styles.pressed]}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
    >
      {icon && <Glyph name={icon} size={26} colors={colors} />}
      <Text style={styles.pillText}>{label}</Text>
      <View style={[styles.check, selected && styles.checkOn]}>
        {selected && <Check size={14} color={colors.onPrimary} strokeWidth={3} />}
      </View>
    </Pressable>
  );
}

function PrimaryButton({ styles, label, onPress, disabled, icon }: {
  styles: S; label: string; onPress: () => void; disabled?: boolean; icon?: React.ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.primary, disabled && styles.disabled, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
    >
      {icon}
      <Text style={styles.primaryText}>{label}</Text>
    </Pressable>
  );
}

function SecondaryButton({ styles, label, onPress }: { styles: S; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.secondary, pressed && styles.pressed]} accessibilityRole="button">
      <Text style={styles.secondaryText}>{label}</Text>
    </Pressable>
  );
}

function TextButton({ styles, label, onPress }: { styles: S; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.textBtn} hitSlop={6} accessibilityRole="button">
      <Text style={styles.textBtnText}>{label}</Text>
    </Pressable>
  );
}

function makeStyles(colors: AppColors, lang: string) {
  const f = fontsFor(lang);
  return StyleSheet.create(fitLines({
    safe: { flex: 1, backgroundColor: colors.bg },
    body: { flex: 1 },
    center: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 28, gap: 14 },
    hidden: { opacity: 0 },

    topBar: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingTop: 12 },
    backBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
    backBtnSpacer: { width: 44 },
    progressTrack: { flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.raised, overflow: 'hidden' },
    progressFill: { height: '100%', borderRadius: 3, backgroundColor: colors.primary },

    introWrap: { flex: 1, paddingTop: 12 },
    segments: { flexDirection: 'row', gap: 6, paddingHorizontal: 20 },
    segment: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.raised, overflow: 'hidden' },
    segmentFill: { height: '100%', backgroundColor: colors.primary },
    introTap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, gap: 14 },
    introArch: { width: 230, marginBottom: 18 },
    planArch: { width: 200, marginBottom: 10 },
    smallArch: { width: 150, alignSelf: 'center', marginBottom: 8 },

    bigTitle: {
      fontFamily: f.display, fontSize: 34, lineHeight: 40, color: colors.text,
      textAlign: 'center', letterSpacing: -0.2,
    },
    lead: { fontFamily: f.body, fontSize: 17, lineHeight: 25, color: colors.textSub, textAlign: 'center', maxWidth: 340 },
    note: { fontFamily: f.semi, fontSize: 15, color: colors.textMuted, textAlign: 'center' },

    question: { flex: 1, paddingHorizontal: 20, paddingTop: 28, gap: 8 },
    questionScroll: { flex: 1 },
    questionContent: { paddingHorizontal: 20, paddingTop: 28, paddingBottom: 16, gap: 8 },
    qTitle: { fontFamily: f.display, fontSize: 30, lineHeight: 36, color: colors.text, textAlign: 'center', letterSpacing: -0.5 },
    qSub: { fontFamily: f.body, fontSize: 16, lineHeight: 23, color: colors.textMuted, textAlign: 'center' },
    options: { gap: 10, marginTop: 22 },

    pill: {
      flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64,
      paddingHorizontal: 20, borderRadius: RADIUS.full, backgroundColor: colors.surface,
      borderWidth: 2, borderColor: 'transparent',
    },
    pillOn: { borderColor: colors.primary, backgroundColor: colors.primaryBg },
    pillText: { flex: 1, fontFamily: f.semi, fontSize: 17, color: colors.text },
    check: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
    checkOn: { backgroundColor: colors.primary, borderColor: colors.primary },

    minutesBlock: { alignItems: 'center', marginTop: 36 },
    // Digits stay Latin in every language, so big numbers keep the Latin face.
    minutesNum: { fontFamily: FONTS.display, fontSize: 112, lineHeight: 120, color: colors.text, fontVariant: ['tabular-nums'] },
    minutesUnit: { fontFamily: f.semi, fontSize: 17, color: colors.textMuted },
    stepper: {
      flexDirection: 'row', marginTop: 36, padding: 6, gap: 6,
      backgroundColor: colors.surface, borderRadius: RADIUS.full,
    },
    stepperItem: { flex: 1, height: 52, borderRadius: RADIUS.full, alignItems: 'center', justifyContent: 'center' },
    stepperItemOn: { backgroundColor: colors.primary },
    stepperText: { fontFamily: f.bold, fontSize: 18, color: colors.textSub },
    stepperTextOn: { color: colors.onPrimary },
    estimate: { fontFamily: f.body, fontSize: 16, lineHeight: 23, color: colors.textSub, textAlign: 'center', marginTop: 18 },

    stack: { gap: 10, marginTop: 24 },
    cityRow: {
      flexDirection: 'row', alignItems: 'center', gap: 10, height: 56,
      paddingHorizontal: 18, borderRadius: RADIUS.full, backgroundColor: colors.surface,
    },
    cityInput: { flex: 1, fontFamily: f.body, fontSize: 17, color: colors.text },
    cityFind: { fontFamily: f.bold, fontSize: 16, color: colors.primary },
    error: { fontFamily: f.semi, fontSize: 14, color: colors.danger, textAlign: 'center' },

    mockNotif: {
      flexDirection: 'row', gap: 12, padding: 16, borderRadius: RADIUS.lg,
      backgroundColor: colors.surface, marginBottom: 20, marginTop: 8,
    },
    mockIcon: { width: 40, height: 40, borderRadius: 12 },
    mockApp: { fontFamily: f.semi, fontSize: 12, color: colors.textMuted },
    mockTitle: { fontFamily: f.bold, fontSize: 16, color: colors.text },
    mockBody: { fontFamily: f.body, fontSize: 14, color: colors.textSub, marginTop: 1 },

    newsTitle: {
      fontFamily: f.display, fontSize: 32, lineHeight: 40, color: colors.text,
      textAlign: 'center', letterSpacing: -0.3,
    },
    bigNumber: { fontFamily: f.display, fontSize: 52, lineHeight: 60, textAlign: 'center', marginVertical: 4 },
    footnote: { fontFamily: f.body, fontSize: 13, lineHeight: 18, color: colors.textMuted, textAlign: 'center', marginTop: 28 },
    bell: { width: 88, height: 88, borderRadius: 44, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },

    preparing: { fontFamily: f.semi, fontSize: 17, color: colors.text, marginBottom: 14 },
    prepTrack: { height: 6, borderRadius: 3, backgroundColor: colors.raised, overflow: 'hidden' },
    prepFill: { height: '100%', backgroundColor: colors.primary },

    footer: { paddingHorizontal: 20, paddingBottom: 12, paddingTop: 8, minHeight: 72 },
    primary: {
      flexDirection: 'row', gap: 10, height: 56, borderRadius: RADIUS.full,
      backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center',
    },
    primaryText: { fontFamily: f.bold, fontSize: 17, color: colors.onPrimary },
    secondary: { height: 56, borderRadius: RADIUS.full, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
    secondaryText: { fontFamily: f.bold, fontSize: 17, color: colors.text },
    textBtn: { height: 44, alignItems: 'center', justifyContent: 'center' },
    textBtnText: { fontFamily: f.semi, fontSize: 16, color: colors.textMuted },
    disabled: { opacity: 0.4 },
    pressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },
  }));
}
