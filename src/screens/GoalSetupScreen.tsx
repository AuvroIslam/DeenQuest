import AsyncStorage from '@react-native-async-storage/async-storage';
import { ChevronRight } from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { saveUserPlan } from '../lib/firestore';
import { triggerHaptic } from '../lib/haptics';
import { DEPTH, RADIUS, SHADOW, type AppColors } from '../theme';
import { TimePerDay } from '../types';

export const GOAL_SET_KEY = '@deenquest_goal_set';

// The estimates used a "·" between the two halves, which floats mid-line and
// reads as a stray full stop. A plain clause carries the same information
// without the punctuation noise.
const TIME_OPTIONS: { minutes: TimePerDay; label: string; estimate: string }[] = [
  { minutes: 5, label: 'Light', estimate: '~16 ayahs a day, finish in ~1 year' },
  { minutes: 10, label: 'Regular', estimate: '~24 ayahs a day, finish in ~8½ months' },
  { minutes: 15, label: 'Intensive', estimate: '~30 ayahs a day, finish in ~7 months' },
];

export default function GoalSetupScreen({ uid, onDone }: { uid: string; onDone: () => void }) {
  const { uid: ctxUid } = useAuth();
  const { colors, hapticsEnabled } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const effectiveUid = uid || ctxUid;
  const [saving, setSaving] = useState<TimePerDay | null>(null);

  const handleSelect = async (time: TimePerDay) => {
    if (!effectiveUid || saving) return;
    triggerHaptic(hapticsEnabled, 'medium');
    setSaving(time);
    try {
      await saveUserPlan(effectiveUid, time);
    } catch {
      // proceed anyway — plan can be changed later in Profile
    }
    await AsyncStorage.setItem(`${GOAL_SET_KEY}_${effectiveUid}`, 'true').catch(() => {});
    onDone();
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.mascotRow}>
          <Image source={require('../../elementsApp/reading-removebg-preview.png')} style={styles.mascot} />
          <View style={styles.bubble}>
            <View style={styles.bubbleTail} />
            <Text style={styles.bubbleText}>Assalamu Alaykum! How much time can you give the Quran each day?</Text>
          </View>
        </View>

        <View style={styles.header}>
          <Text style={styles.stepLabel}>Your daily habit</Text>
          <Text style={styles.title}>How much time per day?</Text>
          <Text style={styles.subtitle}>Read or listen a little each day and finish the whole Quran, one session at a time.</Text>
        </View>

        <View style={{ gap: 14 }}>
          {TIME_OPTIONS.map(({ minutes, label, estimate }) => (
            <TimeCard
              key={minutes}
              minutes={minutes}
              label={label}
              estimate={estimate}
              loading={saving === minutes}
              onPress={() => handleSelect(minutes)}
              styles={styles}
              colors={colors}
            />
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function TimeCard({ minutes, label, estimate, loading, onPress, styles, colors }: {
  minutes: number; label: string; estimate: string; loading: boolean;
  onPress: () => void; styles: ReturnType<typeof makeStyles>; colors: AppColors;
}) {
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      onPress={onPress}
      disabled={loading}
      style={[styles.card, DEPTH.card, pressed && DEPTH.cardPressed]}
    >
      <View style={styles.timeCircle}>
        <Text style={styles.timeNum}>{minutes}</Text>
        <Text style={styles.timeUnit}>min</Text>
      </View>
      <View style={styles.cardText}>
        <Text style={styles.cardTitle}>{label}</Text>
        <Text style={styles.cardDesc}>{estimate}</Text>
      </View>
      {loading
        ? <ActivityIndicator color={colors.primary} size="small" />
        : <ChevronRight size={20} color={colors.textMuted} />}
    </Pressable>
  );
}

function makeStyles(colors: AppColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.bg },
    scroll: { padding: 24, gap: 20, flexGrow: 1, justifyContent: 'center' },
    mascotRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
    mascot: { width: 100, height: 110, resizeMode: 'contain', marginBottom: -18 },
    bubble: {
      flex: 1, backgroundColor: colors.card, borderRadius: RADIUS.lg, padding: 14,
      borderWidth: 1.5, borderColor: colors.cardBorder, position: 'relative', ...SHADOW.card, marginBottom: 12,
    },
    bubbleTail: {
      position: 'absolute', left: -10, bottom: 20, width: 0, height: 0,
      borderTopWidth: 8, borderTopColor: 'transparent',
      borderBottomWidth: 8, borderBottomColor: 'transparent',
      borderRightWidth: 11, borderRightColor: colors.card,
    },
    bubbleText: { color: colors.text, fontSize: 14, fontWeight: '600', lineHeight: 20 },
    header: { gap: 4 },
    stepLabel: { color: colors.primary, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1 },
    title: { color: colors.text, fontSize: 24, fontWeight: '800', letterSpacing: -0.4 },
    subtitle: { color: colors.textSub, fontSize: 14, lineHeight: 20, marginTop: 2 },
    card: {
      backgroundColor: colors.card, borderRadius: RADIUS.xl,
      borderWidth: 1.5, borderColor: colors.cardBorder,
      borderLeftWidth: 5, borderLeftColor: colors.primary,
      padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14, ...SHADOW.card,
    },
    cardText: { flex: 1, gap: 2 },
    cardTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
    cardDesc: { color: colors.textSub, fontSize: 12, lineHeight: 17 },
    timeCircle: {
      width: 60, height: 60, borderRadius: 16, backgroundColor: colors.primaryBg,
      alignItems: 'center', justifyContent: 'center',
    },
    timeNum: { color: colors.primary, fontSize: 22, fontWeight: '900', lineHeight: 26 },
    timeUnit: { color: colors.primary, fontSize: 11, fontWeight: '600', opacity: 0.7 },
  });
}
