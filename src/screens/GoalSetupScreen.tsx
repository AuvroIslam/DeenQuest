import AsyncStorage from '@react-native-async-storage/async-storage';
import { ChevronRight } from 'lucide-react-native';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { saveUserPlan } from '../lib/firestore';
import { triggerHaptic } from '../lib/haptics';
import { fontsFor, RADIUS, type AppColors, fitLines } from '../theme';
import { TimePerDay } from '../types';
import { PENDING_PLAN_KEY } from './OnboardingScreen';

export const GOAL_SET_KEY = '@deenquest_goal_set';

const TIME_OPTIONS = [
  { minutes: 5 as TimePerDay, label: 'goal.light', estimate: 'goal.est5' },
  { minutes: 10 as TimePerDay, label: 'goal.regular', estimate: 'goal.est10' },
  { minutes: 15 as TimePerDay, label: 'goal.intensive', estimate: 'goal.est15' },
] as const;

/**
 * Saves the daily plan to the new account. Onboarding already asked the
 * question, so normally this screen never shows: it applies the stored answer
 * and moves on. The picker below is only for installs that onboarded before
 * onboarding asked it.
 */
export default function GoalSetupScreen({ uid, onDone }: { uid: string; onDone: () => void }) {
  const { uid: ctxUid } = useAuth();
  const { colors, hapticsEnabled, t, lang } = useTheme();
  const styles = useMemo(() => makeStyles(colors, lang), [colors, lang]);
  const effectiveUid = uid || ctxUid;
  const [saving, setSaving] = useState<TimePerDay | null>(null);
  const [checkingPending, setCheckingPending] = useState(true);

  const save = async (time: TimePerDay) => {
    if (!effectiveUid) return;
    setSaving(time);
    try {
      await saveUserPlan(effectiveUid, time);
    } catch {
      // proceed anyway — plan can be changed later in Profile
    }
    await AsyncStorage.setItem(`${GOAL_SET_KEY}_${effectiveUid}`, 'true').catch(() => {});
    await AsyncStorage.removeItem(PENDING_PLAN_KEY).catch(() => {});
    onDone();
  };

  useEffect(() => {
    AsyncStorage.getItem(PENDING_PLAN_KEY)
      .then((v) => {
        const n = Number(v);
        if (n === 5 || n === 10 || n === 15) save(n as TimePerDay);
        else setCheckingPending(false);
      })
      .catch(() => setCheckingPending(false));
    // Runs once per mount: the stored answer either exists or it doesn't.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (checkingPending) {
    return (
      <SafeAreaView style={[styles.safe, styles.center]} edges={['top', 'bottom']}>
        <ActivityIndicator color={colors.primary} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Text style={styles.title}>{t('goal.title')}</Text>
          <Text style={styles.subtitle}>{t('goal.subtitle')}</Text>
        </View>
        <View style={{ gap: 10 }}>
          {TIME_OPTIONS.map(({ minutes, label, estimate }) => (
            <Pressable
              key={minutes}
              onPress={() => { triggerHaptic(hapticsEnabled, 'medium'); if (!saving) save(minutes); }}
              disabled={!!saving}
              style={({ pressed }) => [styles.card, pressed && styles.pressed]}
            >
              <View style={styles.timeCircle}>
                <Text style={styles.timeNum}>{minutes}</Text>
                <Text style={styles.timeUnit}>{t('common.min')}</Text>
              </View>
              <View style={styles.cardText}>
                <Text style={styles.cardTitle}>{t(label)}</Text>
                <Text style={styles.cardDesc}>{t(estimate)}</Text>
              </View>
              {saving === minutes
                ? <ActivityIndicator color={colors.primary} size="small" />
                : <ChevronRight size={20} color={colors.textMuted} />}
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function makeStyles(colors: AppColors, lang: string) {
  const f = fontsFor(lang);
  return StyleSheet.create(fitLines({
    safe: { flex: 1, backgroundColor: colors.bg },
    center: { alignItems: 'center', justifyContent: 'center' },
    scroll: { padding: 20, gap: 24, flexGrow: 1, justifyContent: 'center' },
    header: { gap: 6 },
    title: { fontFamily: f.display, fontSize: 32, lineHeight: 38, color: colors.text, letterSpacing: -0.5 },
    subtitle: { fontFamily: f.body, fontSize: 16, lineHeight: 23, color: colors.textSub },
    card: {
      backgroundColor: colors.surface, borderRadius: RADIUS.lg,
      padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14,
    },
    pressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },
    cardText: { flex: 1, gap: 2 },
    cardTitle: { fontFamily: f.displayBold, fontSize: 18, color: colors.text },
    cardDesc: { fontFamily: f.body, fontSize: 14, color: colors.textSub, lineHeight: 19 },
    timeCircle: { width: 60, height: 60, borderRadius: 30, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
    timeNum: { fontFamily: f.display, fontSize: 22, lineHeight: 26, color: colors.primary },
    timeUnit: { fontFamily: f.semi, fontSize: 11, color: colors.textMuted },
  }));
}
