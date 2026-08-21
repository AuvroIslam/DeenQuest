import {
  Bookmark, Check, ChevronDown, ChevronRight, ChevronUp, Crown, Flame, Globe,
  LogOut, Medal, Moon, Shield, Star, Sun, TrendingUp, Trophy, Vibrate, Zap,
} from 'lucide-react-native';
import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator, FlatList, Image, ImageBackground, Modal, Pressable, ScrollView,
  StyleSheet, Switch, Text, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { signOut } from 'firebase/auth';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { auth } from '../lib/firebase';
import { getBookmarks, getUserProfile, updateUserPlan } from '../lib/firestore';
import { getSurahList } from '../services/quran-api';
import { TRANSLATION_OPTIONS } from '../lib/translations';
import { triggerHaptic } from '../lib/haptics';
import { DEPTH, RADIUS, SHADOW, type AppColors } from '../theme';
import { AYAHS_PER_SESSION, Bookmark as BookmarkType, normalizeTimePerDay, QuranProgress, TimePerDay } from '../types';

interface Profile {
  streak: number;
  xp: number;
  timePerDay?: TimePerDay | null;
  quranProgress?: QuranProgress | null;
}

function getLevel(xp: number) {
  if (xp < 100) return { level: 1, title: 'Seeker', next: 100 };
  if (xp < 300) return { level: 2, title: 'Student', next: 300 };
  if (xp < 600) return { level: 3, title: 'Reader', next: 600 };
  if (xp < 1000) return { level: 4, title: 'Reciter', next: 1000 };
  if (xp < 1500) return { level: 5, title: 'Devoted', next: 1500 };
  return { level: 6, title: 'Hafidh', next: Infinity };
}

const BADGES = [
  { id: 'first', label: 'First Session', icon: Star, color: '#7C3AED', xpRequired: 10 },
  { id: 'streak_3', label: '3-Day Streak', icon: TrendingUp, color: '#FF6B35', streakRequired: 3 },
  { id: 'xp_100', label: '100 XP', icon: Trophy, color: '#F59E0B', xpRequired: 100 },
  { id: 'streak_7', label: 'Week Warrior', icon: Shield, color: '#DC2626', streakRequired: 7 },
  { id: 'xp_500', label: '500 XP', icon: Crown, color: '#6D28D9', xpRequired: 500 },
  { id: 'streak_30', label: 'Month Strong', icon: Medal, color: '#059669', streakRequired: 30 },
];

export default function ProfileScreen() {
  const { uid, user } = useAuth();
  const { isDark, colors, toggleTheme, translationId, setTranslationId, hapticsEnabled, toggleHaptics } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [bookmarks, setBookmarks] = useState<BookmarkType[]>([]);
  const [expandedBm, setExpandedBm] = useState<string | null>(null);
  const [showAllBookmarks, setShowAllBookmarks] = useState(false);
  const [showSignOutModal, setShowSignOutModal] = useState(false);
  const [showTranslationPicker, setShowTranslationPicker] = useState(false);
  const [surahList, setSurahList] = useState<any[]>([]);

  const currentTranslation = TRANSLATION_OPTIONS.find((t) => t.id === translationId) ?? TRANSLATION_OPTIONS[0];

  useFocusEffect(useCallback(() => {
    if (!uid) return;
    getUserProfile(uid)
      .then((data) => { if (data) setProfile(data as Profile); })
      .catch(() => {})
      .finally(() => setLoading(false));
    getBookmarks(uid).then(setBookmarks).catch(() => {});
    getSurahList().then(setSurahList).catch(() => {});
  }, [uid]));

  const confirmSignOut = async () => {
    triggerHaptic(hapticsEnabled, 'heavy');
    setShowSignOutModal(false);
    await GoogleSignin.signOut().catch(() => {});
    signOut(auth);
  };

  const handlePlanSwitch = async (newTime: TimePerDay) => {
    if (!uid || newTime === profile?.timePerDay) return;
    const prev = profile?.timePerDay;
    setProfile((p) => (p ? { ...p, timePerDay: newTime } : p));
    try {
      await updateUserPlan(uid, newTime);
    } catch {
      setProfile((p) => (p ? { ...p, timePerDay: prev } : p));
    }
  };

  const streak = profile?.streak ?? 0;
  const xp = profile?.xp ?? 0;
  const { level, title, next } = getLevel(xp);
  const progress = next === Infinity ? 1 : xp / next;
  const earnedBadges = BADGES.filter((b) =>
    (b.xpRequired && xp >= b.xpRequired) || (b.streakRequired && streak >= b.streakRequired));

  const timeRemaining = useMemo(() => {
    if (!profile?.quranProgress || !profile?.timePerDay || surahList.length === 0) return null;
    
    const { surahNumber, ayahNumber } = profile.quranProgress;
    const ayahsPerDay = AYAHS_PER_SESSION[normalizeTimePerDay(profile.timePerDay)];
    
    let completedAyahs = 0;
    for (let i = 0; i < surahNumber - 1; i++) {
      completedAyahs += surahList[i]?.numberOfAyahs ?? 0;
    }
    completedAyahs += ayahNumber - 1;
    
    const totalAyahs = 6236;
    const remainingAyahs = totalAyahs - completedAyahs;
    const remainingDays = Math.ceil(remainingAyahs / ayahsPerDay);
    
    const years = Math.floor(remainingDays / 365);
    const months = Math.floor((remainingDays - years * 365) / 30);
    const days = remainingDays - (years * 365) - (months * 30);
    
    if (years > 0) {
      return `${years}y ${months}m ${days}d`;
    } else if (months > 0) {
      return `${months}m ${days}d`;
    } else {
      return `${days}d`;
    }
  }, [profile?.quranProgress, profile?.timePerDay, surahList]);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>Profile</Text>
            <Text style={styles.subtitle}>Keep going, keep growing</Text>
          </View>
        </View>

        {loading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 60 }} />
        ) : (
          <>
            {/* Profile card */}
            <View style={styles.profileCard}>
              <Image source={require('../../elementsApp/achievement-removebg-preview.png')} style={styles.avatar} />
              <View style={styles.profileInfo}>
                <Text style={styles.displayName}>{user?.displayName ?? user?.email?.split('@')[0] ?? 'My Account'}</Text>
                <View style={styles.levelRow}>
                  <View style={styles.levelBadge}>
                    <Star size={11} color={colors.white} fill={colors.white} />
                    <Text style={styles.levelBadgeText}>Level {level}</Text>
                  </View>
                  <Text style={styles.levelTitle}>{title}</Text>
                </View>
                <View style={styles.xpBarBg}>
                  <View style={[styles.xpBarFill, { width: `${Math.min(progress * 100, 100)}%` as any }]} />
                </View>
                <Text style={styles.xpLabel}>{xp.toLocaleString()} / {next === Infinity ? '∞' : next.toLocaleString()} XP</Text>
              </View>
            </View>

            {/* Stats */}
            <View style={styles.statsRow}>
              <StatChip value={streak} label="STREAK" accent="#FF6B35" icon={<Flame size={18} color="#FF6B35" fill="#FF6B35" />} styles={styles} />
              <StatChip value={xp} label="XP" accent={colors.primary} icon={<Zap size={18} color={colors.primary} fill={colors.primary} />} styles={styles} />
              <StatChip value={earnedBadges.length} label="BADGES" accent="#6366F1" icon={<Medal size={18} color="#6366F1" />} styles={styles} />
            </View>

            {/* Daily plan */}
            <View style={styles.planSection}>
              <ImageBackground source={require('../../elementsApp/ayahbg3.jpeg')} style={styles.planCard} imageStyle={styles.planCardImage}>
                <View style={styles.planOverlay}>
                  <View>
                    <Text style={styles.planTitle}>Daily Plan</Text>
                    <Text style={styles.planSub}>Small steps, big rewards</Text>
                  </View>
                  <View style={styles.planGoals}>
                    {([5, 10, 15] as TimePerDay[]).map((mins, i) => {
                      const labels = ['Light', 'Regular', 'Intensive'];
                      const active = profile?.timePerDay === mins;
                      return (
                        <Pressable key={mins} onPress={() => handlePlanSwitch(mins)} style={[styles.planGoalItem, active && styles.planGoalActive]}>
                          <Text style={styles.planGoalNumber}>{mins}</Text>
                          <Text style={styles.planGoalLabel}>{labels[i]}</Text>
                          <Text style={styles.planGoalSub}>min/day</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              </ImageBackground>
            </View>

            {timeRemaining && (
              <View style={styles.planSection}>
                <View style={styles.timeRemainingCard}>
                  <View style={styles.timeRemainingContent}>
                    <Text style={styles.timeRemainingLabel}>Time to finish Quran</Text>
                    <Text style={styles.timeRemainingValue}>{timeRemaining}</Text>
                    <Text style={styles.timeRemainingSub}>at your current pace</Text>
                  </View>
                </View>
              </View>
            )}

            {/* Settings */}
            <View style={styles.sectionWrap}>
              <Text style={styles.sectionTitle}>Settings</Text>
              <View style={styles.settingCard}>
                <View style={styles.settingRow}>
                  <View style={styles.settingLeft}>
                    {isDark ? <Moon size={18} color={colors.primary} /> : <Sun size={18} color={colors.primary} />}
                    <Text style={styles.settingLabel}>Dark Mode</Text>
                  </View>
                  <Switch value={isDark} onValueChange={toggleTheme} trackColor={{ false: colors.cardBorder, true: colors.primaryLight }} thumbColor={isDark ? colors.primary : colors.white} />
                </View>
              </View>
              <View style={styles.settingCard}>
                <View style={styles.settingRow}>
                  <View style={styles.settingLeft}>
                    <Vibrate size={18} color={colors.primary} />
                    <Text style={styles.settingLabel}>Haptic Feedback</Text>
                  </View>
                  <Switch value={hapticsEnabled} onValueChange={toggleHaptics} trackColor={{ false: colors.cardBorder, true: colors.primaryLight }} thumbColor={hapticsEnabled ? colors.primary : colors.white} />
                </View>
              </View>
              <View style={styles.settingCard}>
                <Pressable style={styles.settingRow} onPress={() => setShowTranslationPicker(true)}>
                  <View style={styles.settingLeft}>
                    <Globe size={18} color={colors.primary} />
                    <Text style={styles.settingLabel}>Translation</Text>
                  </View>
                  <View style={styles.settingRight}>
                    <Text style={styles.settingValue} numberOfLines={1}>{currentTranslation.name}</Text>
                    <ChevronRight size={16} color={colors.textMuted} />
                  </View>
                </Pressable>
              </View>
            </View>

            {/* Badges */}
            <View style={styles.sectionWrap}>
              <Text style={styles.sectionTitle}>Your Badges</Text>
              <View style={styles.badgesGrid}>
                {BADGES.map((b) => {
                  const earned = earnedBadges.some((e) => e.id === b.id);
                  const Icon = b.icon;
                  return (
                    <View key={b.id} style={styles.badgeCell}>
                      <View style={[styles.badgeCard, !earned && styles.badgeCardLocked]}>
                        <View style={[styles.badgeIconWrap, { backgroundColor: earned ? `${b.color}20` : colors.surfaceDark }]}>
                          <Icon size={24} color={earned ? b.color : colors.textMuted} strokeWidth={1.5} />
                        </View>
                        <Text style={[styles.badgeLabel, !earned && styles.badgeLabelLocked]}>{b.label}</Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>

            {/* Bookmarks */}
            <View style={styles.sectionWrap}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Bookmarks</Text>
                {bookmarks.length > 8 && (
                  <Pressable hitSlop={8} onPress={() => setShowAllBookmarks((v) => !v)}>
                    <Text style={styles.viewAll}>{showAllBookmarks ? 'Show less' : 'View all  ›'}</Text>
                  </Pressable>
                )}
              </View>
              {bookmarks.length === 0 ? (
                <Text style={styles.bmEmpty}>No bookmarks yet — save an ayah while reading.</Text>
              ) : (() => {
                const displayed = showAllBookmarks ? bookmarks : bookmarks.slice(0, 8);
                const groups: Record<string, typeof bookmarks> = {};
                displayed.forEach((b) => {
                  const key = b.collectionName ?? 'Default';
                  (groups[key] = groups[key] ?? []).push(b);
                });
                return Object.entries(groups).map(([col, bms]) => (
                  <View key={col}>
                    <Text style={styles.bmCollectionLabel}>{col}</Text>
                    {bms.map((bm) => {
                      const open = expandedBm === bm.id;
                      return (
                        <Pressable key={bm.id} onPress={() => setExpandedBm(open ? null : bm.id)} style={styles.bmRow}>
                          <View style={styles.bmIconWrap}>
                            <Bookmark size={18} color={colors.primary} fill={`${colors.primary}20`} />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.bmTitle}>{bm.surahName ? `${bm.surahName} · ${bm.verseKey}` : bm.verseKey}</Text>
                            {open && !!bm.arabic && <Text style={styles.bmArabic}>{bm.arabic}</Text>}
                            {open && !!bm.translation && <Text style={styles.bmTranslation} numberOfLines={4}>"{bm.translation}"</Text>}
                          </View>
                          {open ? <ChevronUp size={16} color={colors.primary} /> : <ChevronDown size={16} color={colors.textMuted} />}
                        </Pressable>
                      );
                    })}
                  </View>
                ));
              })()}
            </View>

            {/* Sign out */}
            <View style={{ paddingHorizontal: 16, marginBottom: 32 }}>
              <Pressable onPress={() => setShowSignOutModal(true)} style={({ pressed }) => [styles.signOutBtn, pressed && DEPTH.buttonPressed]}>
                <LogOut size={18} color={colors.primary} />
                <Text style={styles.signOutText}>Sign Out</Text>
              </Pressable>
            </View>
          </>
        )}

        {/* Translation picker */}
        <Modal visible={showTranslationPicker} transparent animationType="slide" onRequestClose={() => setShowTranslationPicker(false)}>
          <Pressable style={styles.translationModalOverlay} onPress={() => setShowTranslationPicker(false)}>
            <View style={styles.modalSheet}>
              <Text style={styles.modalSheetTitle}>Translation Language</Text>
              <FlatList
                data={TRANSLATION_OPTIONS}
                keyExtractor={(item) => item.id}
                renderItem={({ item }) => (
                  <Pressable
                    style={[styles.translationOption, item.id === translationId && styles.translationOptionActive]}
                    onPress={() => { setTranslationId(item.id); setShowTranslationPicker(false); }}
                  >
                    <Text style={[styles.translationOptionText, item.id === translationId && styles.translationOptionTextActive]}>{item.name}</Text>
                    {item.id === translationId && <Check size={16} color={colors.primary} />}
                  </Pressable>
                )}
              />
            </View>
          </Pressable>
        </Modal>

        {/* Sign out confirmation */}
        <Modal visible={showSignOutModal} transparent animationType="fade" onRequestClose={() => setShowSignOutModal(false)}>
          <Pressable style={styles.modalOverlay} onPress={() => setShowSignOutModal(false)}>
            <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
              <View style={styles.modalIconWrap}><LogOut size={28} color={colors.primary} /></View>
              <Text style={styles.modalTitle}>Sign Out?</Text>
              <Text style={styles.modalBody}>You'll need to sign in again to access your progress and streak.</Text>
              <Pressable onPress={confirmSignOut} style={({ pressed }) => [styles.modalConfirmBtn, pressed && DEPTH.buttonPressed]}>
                <Text style={styles.modalConfirmText}>Yes, Sign Out</Text>
              </Pressable>
              <Pressable onPress={() => setShowSignOutModal(false)} style={({ pressed }) => [styles.modalCancelBtn, pressed && DEPTH.buttonPressed]}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </Pressable>
            </Pressable>
          </Pressable>
        </Modal>
      </ScrollView>
    </SafeAreaView>
  );
}

function StatChip({ value, label, accent, icon, styles }: {
  value: number; label: string; accent: string; icon: React.ReactNode; styles: ReturnType<typeof makeStyles>;
}) {
  return (
    <View style={styles.statChip}>
      <View style={[styles.statAccentBar, { backgroundColor: accent }]} />
      <View style={[styles.statIconWrap, { backgroundColor: `${accent}18` }]}>{icon}</View>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function makeStyles(colors: AppColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.bg },
    scroll: { paddingBottom: 100 },
    header: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 16 },
    title: { color: colors.text, fontSize: 28, fontWeight: '800', letterSpacing: -0.5 },
    subtitle: { color: colors.textSub, fontSize: 13, marginTop: 2 },

    profileCard: {
      flexDirection: 'row', alignItems: 'center', gap: 14,
      marginHorizontal: 16, marginBottom: 16,
      backgroundColor: colors.card, borderRadius: RADIUS.xl, padding: 16,
      borderWidth: 1.5, borderColor: colors.cardBorder, ...SHADOW.card,
    },
    avatar: { width: 80, height: 80, resizeMode: 'contain' },
    profileInfo: { flex: 1, gap: 5 },
    displayName: { color: colors.text, fontSize: 18, fontWeight: '800' },
    levelRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    levelBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.primary, paddingHorizontal: 10, paddingVertical: 4, borderRadius: RADIUS.full },
    levelBadgeText: { color: colors.white, fontSize: 11, fontWeight: '700' },
    levelTitle: { color: colors.textSub, fontSize: 13, fontWeight: '600' },
    xpBarBg: { height: 8, backgroundColor: colors.primaryBg, borderRadius: RADIUS.full, overflow: 'hidden', marginTop: 2 },
    xpBarFill: { height: '100%', backgroundColor: colors.primary, borderRadius: RADIUS.full },
    xpLabel: { color: colors.primary, fontSize: 11, fontWeight: '600' },

    statsRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, marginBottom: 16 },
    statChip: {
      flex: 1, alignItems: 'center', gap: 4, borderRadius: RADIUS.lg, paddingVertical: 14, paddingBottom: 12,
      backgroundColor: colors.card, borderWidth: 1.5, borderColor: colors.cardBorder, overflow: 'hidden', ...SHADOW.card,
    },
    statAccentBar: { position: 'absolute', top: 0, left: 0, right: 0, height: 3 },
    statIconWrap: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
    statValue: { color: colors.text, fontSize: 18, fontWeight: '800' },
    statLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '600', textAlign: 'center', letterSpacing: 0.8 },

    planSection: { paddingHorizontal: 16, marginBottom: 24 },
    planCard: { borderRadius: RADIUS.xl, overflow: 'hidden', minHeight: 150 },
    planCardImage: { borderRadius: RADIUS.xl, opacity: 0.7 },
    planOverlay: { flex: 1, backgroundColor: 'rgba(80,30,140,0.72)', borderRadius: RADIUS.xl, padding: 18, gap: 16 },
    planTitle: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
    planSub: { color: 'rgba(255,255,255,0.75)', fontSize: 12, marginTop: 1 },
    planGoals: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
    planGoalItem: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: 10, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: 'transparent' },
    planGoalActive: { backgroundColor: 'rgba(255,255,255,0.15)', borderColor: 'rgba(255,255,255,0.3)' },
    planGoalNumber: { color: '#FFFFFF', fontSize: 18, fontWeight: '800', textAlign: 'center' },
    planGoalLabel: { color: 'rgba(255,255,255,0.9)', fontSize: 11, fontWeight: '700', textAlign: 'center' },
    planGoalSub: { color: 'rgba(255,255,255,0.65)', fontSize: 10, textAlign: 'center' },

    timeRemainingCard: {
      alignItems: 'center',
      backgroundColor: colors.card,
      borderRadius: RADIUS.xl,
      padding: 24,
      borderWidth: 1.5,
      borderColor: colors.cardBorder,
      ...SHADOW.card,
    },
    timeRemainingContent: { alignItems: 'center', gap: 4 },
    timeRemainingLabel: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
    timeRemainingValue: { color: colors.text, fontSize: 24, fontWeight: '800' },
    timeRemainingSub: { color: colors.textSub, fontSize: 11, marginTop: 2 },

    sectionWrap: { paddingHorizontal: 16, marginBottom: 24, gap: 12 },
    sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    sectionTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
    viewAll: { color: colors.primary, fontSize: 13, fontWeight: '700' },

    settingCard: { backgroundColor: colors.card, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: colors.cardBorder, overflow: 'hidden' },
    settingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14 },
    settingLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
    settingRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    settingLabel: { fontSize: 15, fontWeight: '600', color: colors.text },
    settingValue: { fontSize: 13, color: colors.textMuted, maxWidth: 160 },

    badgesGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    badgeCell: { width: '30%', flexGrow: 1 },
    badgeCard: {
      alignItems: 'center', gap: 8, backgroundColor: colors.card, borderRadius: RADIUS.xl,
      paddingVertical: 14, paddingHorizontal: 8, borderWidth: 1.5, borderColor: colors.cardBorder, ...SHADOW.card,
    },
    badgeCardLocked: { backgroundColor: colors.surface, borderColor: colors.cardBorder, borderStyle: 'dashed' },
    badgeIconWrap: { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    badgeLabel: { color: colors.text, fontSize: 10, fontWeight: '700', textAlign: 'center' },
    badgeLabelLocked: { color: colors.textMuted },

    bmEmpty: { color: colors.textMuted, fontSize: 13, fontStyle: 'italic', textAlign: 'center', paddingVertical: 12 },
    bmCollectionLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8, marginTop: 8, marginBottom: 6, paddingHorizontal: 4 },
    bmRow: {
      flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.card, borderRadius: RADIUS.lg,
      padding: 14, marginBottom: 8, borderWidth: 1.5, borderColor: colors.cardBorder, ...SHADOW.card,
    },
    bmIconWrap: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primaryBg, alignItems: 'center', justifyContent: 'center' },
    bmTitle: { color: colors.text, fontSize: 13, fontWeight: '600' },
    bmArabic: { color: colors.text, fontSize: 18, textAlign: 'right', lineHeight: 32, writingDirection: 'rtl', marginTop: 8 },
    bmTranslation: { color: colors.textSub, fontSize: 12, fontStyle: 'italic', marginTop: 4, lineHeight: 18 },

    signOutBtn: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
      borderRadius: RADIUS.xl, paddingVertical: 16, borderWidth: 1.5, borderColor: colors.cardBorder,
      backgroundColor: colors.primaryBg, ...DEPTH.button,
    },
    signOutText: { color: colors.primary, fontSize: 16, fontWeight: '700' },

    modalOverlay: { flex: 1, backgroundColor: 'rgba(30,27,75,0.45)', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 },
    modalCard: { width: '100%', backgroundColor: colors.card, borderRadius: RADIUS.xxl, padding: 28, alignItems: 'center', borderWidth: 1.5, borderColor: colors.cardBorder, ...DEPTH.card },
    modalIconWrap: { width: 60, height: 60, borderRadius: RADIUS.full, backgroundColor: colors.primaryBg, alignItems: 'center', justifyContent: 'center', marginBottom: 16, borderWidth: 1.5, borderColor: colors.cardBorder },
    modalTitle: { fontSize: 20, fontWeight: '800', color: colors.text, marginBottom: 8 },
    modalBody: { fontSize: 14, color: colors.textSub, textAlign: 'center', lineHeight: 20, marginBottom: 24 },
    modalConfirmBtn: { width: '100%', backgroundColor: colors.primary, borderRadius: RADIUS.xl, paddingVertical: 15, alignItems: 'center', marginBottom: 10, ...DEPTH.button },
    modalConfirmText: { color: colors.white, fontSize: 16, fontWeight: '700' },
    modalCancelBtn: { width: '100%', backgroundColor: colors.primaryBg, borderRadius: RADIUS.xl, paddingVertical: 15, alignItems: 'center', borderWidth: 1.5, borderColor: colors.cardBorder, ...DEPTH.button },
    modalCancelText: { color: colors.primary, fontSize: 16, fontWeight: '700' },

    translationModalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
    modalSheet: { backgroundColor: colors.card, borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl, paddingTop: 20, paddingBottom: 40, maxHeight: '70%' },
    modalSheetTitle: { fontSize: 17, fontWeight: '700', color: colors.text, textAlign: 'center', marginBottom: 12, paddingHorizontal: 20 },
    translationOption: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 0.5, borderBottomColor: colors.cardBorder },
    translationOptionActive: { backgroundColor: colors.primaryBg },
    translationOptionText: { fontSize: 15, color: colors.text },
    translationOptionTextActive: { color: colors.primary, fontWeight: '600' },
  });
}
