import {
  Bookmark, Check, ChevronDown, ChevronRight, ChevronUp, Crown, Flame, Globe,
  Languages, LogOut, Medal, Moon, Shield, ShieldCheck, Star, Sun, Trash2,
  TrendingUp, Trophy, Vibrate, Zap,
} from 'lucide-react-native';
import React, { useCallback, useMemo, useState } from 'react';
import { SlideUp } from '../components/SlideUp';
import {
  ActivityIndicator, FlatList, Image, ImageBackground, Linking, Modal, Pressable,
  ScrollView, StyleSheet, Switch, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { GoogleSignin, statusCodes } from '@react-native-google-signin/google-signin';
import {
  deleteUser, EmailAuthProvider, GoogleAuthProvider,
  reauthenticateWithCredential, signOut,
} from 'firebase/auth';
import PrivacyPolicyModal from '../components/PrivacyPolicyModal';
import AuthScreen from './AuthScreen';
import { APPLE_CANCELLED, APPLE_PROVIDER_ID, getAppleCredential, revokeAppleToken } from '../lib/apple-auth';
import { PremiumCard } from '../components/PremiumCard';
import { ALL_FREE } from '../context/PremiumContext';
import { SavedStories } from '../components/SavedStories';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { auth } from '../lib/firebase';
import { LANGUAGES } from '../lib/i18n';
import { DELETE_ACCOUNT_URL } from '../lib/legal';
import { deleteAllUserData, getBookmarks, getUserProfile, updateUserPlan } from '../lib/firestore';
import { getSurahList } from '../services/quran-api';
import { TRANSLATION_OPTIONS } from '../lib/translations';
import { triggerHaptic } from '../lib/haptics';
import { DEPTH, fontsFor, RADIUS, type AppColors } from '../theme';
import { AYAHS_PER_SESSION, Bookmark as BookmarkType, normalizeTimePerDay, QuranProgress, TimePerDay } from '../types';

interface Profile {
  streak: number;
  xp: number;
  timePerDay?: TimePerDay | null;
  quranProgress?: QuranProgress | null;
}

function getLevel(xp: number) {
  if (xp < 100) return { level: 1, title: 'level.1' as const, next: 100 };
  if (xp < 300) return { level: 2, title: 'level.2' as const, next: 300 };
  if (xp < 600) return { level: 3, title: 'level.3' as const, next: 600 };
  if (xp < 1000) return { level: 4, title: 'level.4' as const, next: 1000 };
  if (xp < 1500) return { level: 5, title: 'level.5' as const, next: 1500 };
  return { level: 6, title: 'level.6' as const, next: Infinity };
}

/** The design is flat now; kept as a no-op until the Profile redesign removes it. */
const DANGER_DEPTH = { borderBottomWidth: 0 };

// Earthy, muted badge hues that sit with saffron instead of fighting it.
const BADGES = [
  { id: 'first', label: 'badge.first' as const, icon: Star, color: '#E3A33B', xpRequired: 10 },
  { id: 'streak_3', label: 'badge.streak3' as const, icon: TrendingUp, color: '#D9634C', streakRequired: 3 },
  { id: 'xp_100', label: 'badge.xp100' as const, icon: Trophy, color: '#C9A15A', xpRequired: 100 },
  { id: 'streak_7', label: 'badge.streak7' as const, icon: Shield, color: '#B8573F', streakRequired: 7 },
  { id: 'xp_500', label: 'badge.xp500' as const, icon: Crown, color: '#8FA6B8', xpRequired: 500 },
  { id: 'streak_30', label: 'badge.streak30' as const, icon: Medal, color: '#7FB08A', streakRequired: 30 },
];

export default function ProfileScreen() {
  const { uid, user, isGuest } = useAuth();
  const {
    isDark, colors, toggleTheme, translationId, setTranslationId,
    hapticsEnabled, toggleHaptics, lang, setLang, t,
  } = useTheme();
  const styles = useMemo(() => makeStyles(colors, lang), [colors, lang]);
  const insets = useSafeAreaInsets();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [bookmarks, setBookmarks] = useState<BookmarkType[]>([]);
  const [expandedBm, setExpandedBm] = useState<string | null>(null);
  const [showAllBookmarks, setShowAllBookmarks] = useState(false);
  const [showSignOutModal, setShowSignOutModal] = useState(false);
  const [showTranslationPicker, setShowTranslationPicker] = useState(false);
  const [showLanguagePicker, setShowLanguagePicker] = useState(false);
  const [surahList, setSurahList] = useState<any[]>([]);
  const [showPolicy, setShowPolicy] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [showUpgrade, setShowUpgrade] = useState(false);

  // Which credential a re-authentication would need. Firebase refuses to
  // delete an account on a session older than a few minutes, and the two
  // providers prove identity in completely different ways.
  const signedInWithPassword = user?.providerData?.some((p) => p.providerId === 'password') ?? false;
  const signedInWithApple = user?.providerData?.some((p) => p.providerId === APPLE_PROVIDER_ID) ?? false;

  const currentTranslation = TRANSLATION_OPTIONS.find((t) => t.id === translationId) ?? TRANSLATION_OPTIONS[0];

  useFocusEffect(useCallback(() => {
    if (!uid) return;
    // isGuest is a dependency so the card refreshes right after a guest
    // creates an account (same uid, new name).
    getUserProfile(uid)
      .then((data) => { if (data) setProfile(data as Profile); })
      .catch(() => {})
      .finally(() => setLoading(false));
    getBookmarks(uid).then(setBookmarks).catch(() => {});
    getSurahList().then(setSurahList).catch(() => {});
  }, [uid, isGuest]));

  const confirmSignOut = async () => {
    triggerHaptic(hapticsEnabled, 'heavy');
    setShowSignOutModal(false);
    await GoogleSignin.signOut().catch(() => {});
    signOut(auth);
  };

  const closeDeleteModal = () => {
    if (deleting) return;
    setShowDeleteModal(false);
    setDeletePassword('');
    setDeleteError('');
  };

  /**
   * Prove the session is fresh enough for Firebase to allow a deletion.
   * Password accounts re-enter their password; Google and Apple accounts go
   * back through their sheet, which is a tap for a signed-in user.
   *
   * Returns Apple's one-time authorization code for Apple accounts, so the
   * Apple token can be revoked as part of the deletion.
   */
  const reauthenticate = async (): Promise<string | null> => {
    const current = auth.currentUser;
    if (!current) throw new Error('no-user');

    if (signedInWithPassword) {
      if (!deletePassword) throw new Error('need-password');
      const credential = EmailAuthProvider.credential(current.email ?? '', deletePassword);
      await reauthenticateWithCredential(current, credential);
      return null;
    }

    if (signedInWithApple) {
      const apple = await getAppleCredential();
      await reauthenticateWithCredential(current, apple.credential);
      return apple.authorizationCode;
    }

    await GoogleSignin.hasPlayServices();
    const info = await GoogleSignin.signIn();
    const idToken = info.data?.idToken;
    if (!idToken) throw new Error('no-token');
    await reauthenticateWithCredential(current, GoogleAuthProvider.credential(idToken));
    return null;
  };

  /**
   * Wipe the account for real.
   *
   * Re-authenticate first, always. Firestore's rules only let a user delete
   * their own documents while signed in, so the data has to go before the auth
   * user — and if the credential were only proven afterwards, a cancelled
   * prompt would leave an account whose data is already gone. Proving identity
   * up front makes the sequence all-or-nothing.
   */
  const confirmDelete = async () => {
    if (!uid || deleting) return;
    setDeleteError('');

    // A guest has nothing to re-authenticate with: wipe the data, then the
    // anonymous user. If Firebase wants a fresher session for that last step,
    // signing out is enough — the data is already gone and the anonymous
    // account can never be signed into again.
    if (isGuest) {
      setDeleting(true);
      triggerHaptic(hapticsEnabled, 'heavy');
      try {
        // Firestore deletes wait for the server, so offline they would spin
        // forever. A forced token refresh fails fast without a network.
        await auth.currentUser!.getIdToken(true);
        await deleteAllUserData(uid);
        await deleteUser(auth.currentUser!).catch(() => signOut(auth));
      } catch (e: any) {
        setDeleteError(e?.code === 'auth/network-request-failed' ? t('pr.deleteOffline') : t('pr.deleteFailed'));
      }
      setDeleting(false);
      return;
    }

    if (signedInWithPassword && !deletePassword) {
      setDeleteError(t('pr.deleteNeedPassword'));
      return;
    }

    setDeleting(true);
    triggerHaptic(hapticsEnabled, 'heavy');
    try {
      const appleCode = await reauthenticate();
      await deleteAllUserData(uid);
      // Revoke while still signed in: the call is authorised by the user's session.
      if (signedInWithApple) await revokeAppleToken(auth, appleCode);
      await deleteUser(auth.currentUser!);
      // Nothing to navigate: the auth listener drops the app back to sign-in.
      await GoogleSignin.signOut().catch(() => {});
    } catch (e: any) {
      const msg: Record<string, string> = {
        'auth/wrong-password': t('pr.deleteWrongPassword'),
        'auth/invalid-credential': t('pr.deleteWrongPassword'),
        'auth/too-many-requests': t('pr.deleteTooMany'),
        'auth/network-request-failed': t('pr.deleteOffline'),
        [statusCodes.SIGN_IN_CANCELLED]: t('pr.deleteCancelled'),
        [APPLE_CANCELLED]: t('pr.deleteCancelled'),
      };
      setDeleteError(
        msg[e?.code]
        ?? (e?.message === 'need-password'
          ? t('pr.deleteNeedPassword')
          : t('pr.deleteFailed')),
      );
      setDeleting(false);
      return;
    }
    setDeleting(false);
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
            <Text style={styles.title}>{t('pr.title')}</Text>
            <Text style={styles.subtitle}>{t('pr.subtitle')}</Text>
          </View>
        </View>

        {loading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 60 }} />
        ) : (
          <>
            {/* Profile card */}
            <View style={styles.profileCard}>
              <View style={styles.avatar}>
                <Text style={styles.avatarInitial}>
                  {(isGuest ? t('pr.guest') : user?.displayName ?? user?.email ?? '?').trim().charAt(0).toUpperCase()}
                </Text>
              </View>
              <View style={styles.profileInfo}>
                <Text style={styles.displayName}>
                  {isGuest ? t('pr.guest') : user?.displayName ?? user?.email?.split('@')[0] ?? t('pr.myAccount')}
                </Text>
                <View style={styles.levelRow}>
                  <View style={styles.levelBadge}>
                    <Star size={11} color={colors.white} fill={colors.white} />
                    <Text style={styles.levelBadgeText}>{t('pr.level', { n: level })}</Text>
                  </View>
                  <Text style={styles.levelTitle}>{t(title)}</Text>
                </View>
                <View style={styles.xpBarBg}>
                  <View style={[styles.xpBarFill, { width: `${Math.min(progress * 100, 100)}%` as any }]} />
                </View>
                <Text style={styles.xpLabel}>{xp.toLocaleString()} / {next === Infinity ? '∞' : next.toLocaleString()} XP</Text>
              </View>
            </View>

            {/* Guests: the one place that offers an account, and says why. */}
            {isGuest && (
              <View style={styles.saveCard}>
                <Text style={styles.saveTitle}>{t('pr.saveTitle')}</Text>
                <Text style={styles.saveBody}>{t('pr.saveBody')}</Text>
                <Pressable
                  onPress={() => setShowUpgrade(true)}
                  style={({ pressed }) => [styles.saveBtn, pressed && DEPTH.buttonPressed]}
                >
                  <Text style={styles.saveBtnText}>{t('auth.create')}</Text>
                </Pressable>
              </View>
            )}

            {/* Stats */}
            <View style={styles.statsRow}>
              <StatChip value={streak} label={t('home.streak')} icon={<Flame size={18} color={colors.primary} fill={colors.primary} />} styles={styles} />
              <StatChip value={xp} label={t('home.xp')} icon={<Zap size={18} color={colors.primary} fill={colors.primary} />} styles={styles} />
              <StatChip value={earnedBadges.length} label={t('pr.badges')} icon={<Medal size={18} color={colors.primary} />} styles={styles} />
            </View>

            {/* Your subscription — near the top, as in Upscroll's settings. */}
            {!ALL_FREE && <PremiumCard />}

            {/* Daily plan */}
            <View style={styles.planSection}>
              <View style={styles.planCard}>
                <View style={styles.planOverlay}>
                  <View>
                    <Text style={styles.planTitle}>{t('pr.planTitle')}</Text>
                    <Text style={styles.planSub}>{t('pr.planSub')}</Text>
                  </View>
                  <View style={styles.planGoals}>
                    {([5, 10, 15] as TimePerDay[]).map((mins, i) => {
                      const labels = [t('goal.light'), t('goal.regular'), t('goal.intensive')];
                      const active = profile?.timePerDay === mins;
                      return (
                        <Pressable key={mins} onPress={() => handlePlanSwitch(mins)} style={[styles.planGoalItem, active && styles.planGoalActive]}>
                          <Text style={styles.planGoalNumber}>{mins}</Text>
                          <Text style={styles.planGoalLabel}>{labels[i]}</Text>
                          <Text style={styles.planGoalSub}>{t('pr.perDay')}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              </View>
            </View>

            {timeRemaining && (
              <View style={styles.planSection}>
                <View style={styles.timeRemainingCard}>
                  <View style={styles.timeRemainingContent}>
                    <Text style={styles.timeRemainingLabel}>{t('pr.timeToFinish')}</Text>
                    <Text style={styles.timeRemainingValue}>{timeRemaining}</Text>
                    <Text style={styles.timeRemainingSub}>{t('pr.atPace')}</Text>
                  </View>
                </View>
              </View>
            )}

            {/* Settings */}
            <View style={styles.sectionWrap}>
              <Text style={styles.sectionTitle}>{t('pr.settings')}</Text>
              <View style={styles.settingGroup}>
              <View style={[styles.settingCard, styles.settingCardFirst]}>
                <View style={styles.settingRow}>
                  <View style={styles.settingLeft}>
                    {isDark ? <Moon size={18} color={colors.primary} /> : <Sun size={18} color={colors.primary} />}
                    <Text style={styles.settingLabel}>{t('pr.darkMode')}</Text>
                  </View>
                  <Switch value={isDark} onValueChange={toggleTheme} trackColor={{ false: colors.cardBorder, true: colors.primaryLight }} thumbColor={isDark ? colors.primary : colors.white} />
                </View>
              </View>
              <View style={styles.settingCard}>
                <View style={styles.settingRow}>
                  <View style={styles.settingLeft}>
                    <Vibrate size={18} color={colors.primary} />
                    <Text style={styles.settingLabel}>{t('pr.haptics')}</Text>
                  </View>
                  <Switch value={hapticsEnabled} onValueChange={toggleHaptics} trackColor={{ false: colors.cardBorder, true: colors.primaryLight }} thumbColor={hapticsEnabled ? colors.primary : colors.white} />
                </View>
              </View>
              <View style={styles.settingCard}>
                <Pressable style={styles.settingRow} onPress={() => setShowTranslationPicker(true)}>
                  <View style={styles.settingLeft}>
                    <Globe size={18} color={colors.primary} />
                    <Text style={styles.settingLabel}>{t('pr.translation')}</Text>
                  </View>
                  <View style={styles.settingRight}>
                    <Text style={styles.settingValue} numberOfLines={1}>{currentTranslation.name}</Text>
                    <ChevronRight size={16} color={colors.textMuted} />
                  </View>
                </Pressable>
              </View>
              {/* App language — distinct from Translation above, which picks
                  the Quran edition. Shows the language in its own script, the
                  way a language list always should. */}
              <View style={styles.settingCard}>
                <Pressable style={styles.settingRow} onPress={() => setShowLanguagePicker(true)}>
                  <View style={styles.settingLeft}>
                    <Languages size={18} color={colors.primary} />
                    <Text style={styles.settingLabel}>{t('pr.language')}</Text>
                  </View>
                  <View style={styles.settingRight}>
                    <Text style={styles.settingValue} numberOfLines={1}>
                      {LANGUAGES.find((l) => l.id === lang)?.native}
                    </Text>
                    <ChevronRight size={16} color={colors.textMuted} />
                  </View>
                </Pressable>
              </View>
              <View style={styles.settingCard}>
                <Pressable style={styles.settingRow} onPress={() => setShowPolicy(true)}>
                  <View style={styles.settingLeft}>
                    <ShieldCheck size={18} color={colors.primary} />
                    <Text style={styles.settingLabel}>{t('pr.privacy')}</Text>
                  </View>
                  <ChevronRight size={16} color={colors.textMuted} />
                </Pressable>
              </View>
              </View>
            </View>

            {/* Badges */}
            <View style={styles.sectionWrap}>
              <Text style={styles.sectionTitle}>{t('pr.yourBadges')}</Text>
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
                        <Text style={[styles.badgeLabel, !earned && styles.badgeLabelLocked]}>{t(b.label)}</Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>

            {/* Saved Feed stories */}
            <SavedStories
              wrapStyle={styles.sectionWrap}
              headerStyle={styles.sectionHeader}
              titleStyle={styles.sectionTitle}
              emptyStyle={styles.bmEmpty}
              linkStyle={styles.viewAll}
            />

            {/* Bookmarks */}
            <View style={styles.sectionWrap}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>{t('pr.bookmarks')}</Text>
                {bookmarks.length > 8 && (
                  <Pressable hitSlop={8} onPress={() => setShowAllBookmarks((v) => !v)}>
                    <Text style={styles.viewAll}>{showAllBookmarks ? t('pr.showLess') : t('pr.viewAll')}</Text>
                  </Pressable>
                )}
              </View>
              {bookmarks.length === 0 ? (
                <Text style={styles.bmEmpty}>{t('pr.noBookmarks')}</Text>
              ) : (() => {
                const displayed = showAllBookmarks ? bookmarks : bookmarks.slice(0, 8);
                const groups: Record<string, typeof bookmarks> = {};
                displayed.forEach((b) => {
                  const key = b.collectionName ?? t('bm.default');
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
                            <Text style={styles.bmTitle}>{bm.surahName ? `${bm.surahName}, ${bm.verseKey}` : bm.verseKey}</Text>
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

            {/* Account */}
            <View style={{ paddingHorizontal: 16, marginBottom: 32, gap: 10 }}>
              {/* Signing a guest out would strand their progress for good. */}
              {!isGuest && (
                <Pressable onPress={() => setShowSignOutModal(true)} style={({ pressed }) => [styles.signOutBtn, pressed && DEPTH.buttonPressed]}>
                  <LogOut size={18} color={colors.primary} />
                  <Text style={styles.signOutText}>{t('pr.signOut')}</Text>
                </Pressable>
              )}
              <Pressable
                onPress={() => setShowDeleteModal(true)}
                style={({ pressed }) => [styles.deleteBtn, pressed && DEPTH.buttonPressed]}
              >
                <Trash2 size={17} color={colors.error} />
                <Text style={styles.deleteText}>{t('pr.delete')}</Text>
              </Pressable>
            </View>
          </>
        )}

        {/* Translation picker */}
        <Modal visible={showTranslationPicker} transparent animationType="none" onRequestClose={() => setShowTranslationPicker(false)}>
          <Pressable style={styles.translationModalOverlay} onPress={() => setShowTranslationPicker(false)}>
            {/* Inset keeps the last row clear of the gesture bar / nav buttons. */}
            <SlideUp style={[styles.modalSheet, { paddingBottom: Math.max(24, insets.bottom + 12) }]}>
              <Text style={styles.modalSheetTitle}>{t('pr.translationPicker')}</Text>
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
            </SlideUp>
          </Pressable>
        </Modal>

        {/* Sign out confirmation */}
        <Modal visible={showSignOutModal} transparent animationType="fade" onRequestClose={() => setShowSignOutModal(false)}>
          <Pressable style={styles.modalOverlay} onPress={() => setShowSignOutModal(false)}>
            <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
              <View style={styles.modalIconWrap}><LogOut size={28} color={colors.primary} /></View>
              <Text style={styles.modalTitle}>{t('pr.signOutQ')}</Text>
              <Text style={styles.modalBody}>{t('pr.signOutBody')}</Text>
              <Pressable onPress={confirmSignOut} style={({ pressed }) => [styles.modalConfirmBtn, pressed && DEPTH.buttonPressed]}>
                <Text style={styles.modalConfirmText}>{t('pr.signOutYes')}</Text>
              </Pressable>
              <Pressable onPress={() => setShowSignOutModal(false)} style={({ pressed }) => [styles.modalCancelBtn, pressed && DEPTH.buttonPressed]}>
                <Text style={styles.modalCancelText}>{t('common.cancel')}</Text>
              </Pressable>
            </Pressable>
          </Pressable>
        </Modal>

        {/* App language */}
        <Modal visible={showLanguagePicker} transparent animationType="none" onRequestClose={() => setShowLanguagePicker(false)}>
          <Pressable style={styles.translationModalOverlay} onPress={() => setShowLanguagePicker(false)}>
            <SlideUp style={[styles.modalSheet, { paddingBottom: Math.max(24, insets.bottom + 12) }]}>
              <Text style={styles.modalSheetTitle}>{t('pr.languagePicker')}</Text>
              {LANGUAGES.map((l) => (
                <Pressable
                  key={l.id}
                  style={[styles.translationOption, l.id === lang && styles.translationOptionActive]}
                  onPress={() => { setLang(l.id); setShowLanguagePicker(false); }}
                >
                  <Text style={[styles.translationOptionText, l.id === lang && styles.translationOptionTextActive]}>
                    {l.native}
                  </Text>
                  {l.id === lang && <Check size={16} color={colors.primary} />}
                </Pressable>
              ))}
            </SlideUp>
          </Pressable>
        </Modal>

        {/* Delete account — permanent, so it says exactly what goes and asks
            for the credential Firebase will demand anyway. */}
        <Modal visible={showDeleteModal} transparent animationType="fade" onRequestClose={closeDeleteModal}>
          <Pressable style={styles.modalOverlay} onPress={closeDeleteModal}>
            <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
              <View style={[styles.modalIconWrap, styles.modalIconWrapDanger]}>
                <Trash2 size={26} color={colors.error} />
              </View>
              <Text style={styles.modalTitle}>{t('pr.deleteQ')}</Text>
              <Text style={styles.modalBody}>{t(isGuest ? 'pr.deleteGuestBody' : 'pr.deleteBody')}</Text>

              {isGuest ? null : signedInWithPassword ? (
                <TextInput
                  style={styles.deleteInput}
                  placeholder={t('pr.deletePassword')}
                  placeholderTextColor={colors.textMuted}
                  value={deletePassword}
                  onChangeText={(t) => { setDeletePassword(t); setDeleteError(''); }}
                  secureTextEntry
                  autoCapitalize="none"
                  editable={!deleting}
                />
              ) : (
                <Text style={styles.deleteHint}>
                  {t(signedInWithApple ? 'pr.deleteAppleHint' : 'pr.deleteGoogleHint')}
                </Text>
              )}

              {!!deleteError && <Text style={styles.deleteError}>{deleteError}</Text>}

              <Pressable
                onPress={confirmDelete}
                disabled={deleting}
                style={({ pressed }) => [
                  styles.deleteConfirmBtn,
                  deleting && { opacity: 0.6 },
                  pressed && DEPTH.buttonPressed,
                ]}
              >
                {deleting
                  ? <ActivityIndicator color={colors.white} />
                  : <Text style={styles.deleteConfirmText}>{t('pr.deleteConfirm')}</Text>}
              </Pressable>
              <Pressable
                onPress={closeDeleteModal}
                disabled={deleting}
                style={({ pressed }) => [styles.modalCancelBtn, pressed && DEPTH.buttonPressed]}
              >
                <Text style={styles.modalCancelText}>{t('common.cancel')}</Text>
              </Pressable>

              {!isGuest && (
                <Pressable onPress={() => Linking.openURL(DELETE_ACCOUNT_URL).catch(() => {})} hitSlop={8}>
                  <Text style={styles.deleteWebLink}>{t('pr.deleteWeb')}</Text>
                </Pressable>
              )}
            </Pressable>
          </Pressable>
        </Modal>
      </ScrollView>

      {showPolicy && <PrivacyPolicyModal onClose={() => setShowPolicy(false)} />}

      {/* Guest → account. Every path links to this uid, so nothing is lost. */}
      <Modal visible={showUpgrade} animationType="slide" onRequestClose={() => setShowUpgrade(false)}>
        <AuthScreen onClose={() => setShowUpgrade(false)} />
      </Modal>
    </SafeAreaView>
  );
}

function StatChip({ value, label, icon, styles }: {
  value: number; label: string; icon: React.ReactNode; styles: ReturnType<typeof makeStyles>;
}) {
  return (
    <View style={styles.statChip}>
      <View style={styles.statIconWrap}>{icon}</View>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function makeStyles(colors: AppColors, lang: string) {
  const f = fontsFor(lang);
  const flatBtn = { width: '100%' as const, height: 54, borderRadius: RADIUS.full, alignItems: 'center' as const, justifyContent: 'center' as const };
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.bg },
    scroll: { paddingBottom: 32 },
    header: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 14 },
    title: { fontFamily: f.display, fontSize: 40, lineHeight: 46, color: colors.text, letterSpacing: -0.8 },
    subtitle: { fontFamily: f.body, fontSize: 15, color: colors.textMuted, marginTop: 2 },

    profileCard: {
      flexDirection: 'row', alignItems: 'center', gap: 16,
      marginHorizontal: 20, marginBottom: 12,
      backgroundColor: colors.surface, borderRadius: RADIUS.lg, padding: 18,
    },
    avatar: {
      width: 64, height: 64, borderRadius: 32, backgroundColor: colors.primary,
      alignItems: 'center', justifyContent: 'center',
    },
    avatarInitial: { color: colors.onPrimary, fontFamily: f.display, fontSize: 28 },
    profileInfo: { flex: 1, gap: 6 },
    displayName: { fontFamily: f.displayBold, fontSize: 22, color: colors.text },
    levelRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    levelBadge: {
      flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.primary,
      paddingHorizontal: 10, paddingVertical: 3, borderRadius: RADIUS.full,
    },
    levelBadgeText: { fontFamily: f.bold, fontSize: 12, color: colors.onPrimary },
    levelTitle: { fontFamily: f.semi, fontSize: 14, color: colors.textSub },
    xpBarBg: { height: 6, backgroundColor: colors.raised, borderRadius: RADIUS.full, overflow: 'hidden', marginTop: 2 },
    xpBarFill: { height: '100%', backgroundColor: colors.primary, borderRadius: RADIUS.full },
    xpLabel: { fontFamily: f.semi, fontSize: 12, color: colors.textMuted },

    saveCard: {
      marginHorizontal: 20, marginBottom: 12, gap: 6,
      backgroundColor: colors.surface, borderRadius: RADIUS.lg, padding: 18,
    },
    saveTitle: { fontFamily: f.displayBold, fontSize: 18, color: colors.text },
    saveBody: { fontFamily: f.body, fontSize: 14, lineHeight: 20, color: colors.textSub },
    saveBtn: { ...flatBtn, marginTop: 8, backgroundColor: colors.primary },
    saveBtnText: { fontFamily: f.bold, fontSize: 16, color: colors.onPrimary },

    statsRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 20, marginBottom: 24 },
    statChip: { flex: 1, alignItems: 'center', gap: 2, borderRadius: RADIUS.lg, paddingVertical: 16, backgroundColor: colors.surface },
    statIconWrap: { height: 26, alignItems: 'center', justifyContent: 'center' },
    statValue: { fontFamily: f.display, fontSize: 24, color: colors.text },
    statLabel: { fontFamily: f.body, fontSize: 13, color: colors.textMuted, textAlign: 'center' },

    planSection: { paddingHorizontal: 20, marginBottom: 12 },
    planCard: { borderRadius: RADIUS.lg, overflow: 'hidden', backgroundColor: colors.surface },
    planOverlay: { padding: 20, gap: 16 },
    planTitle: { fontFamily: f.displayBold, fontSize: 20, color: colors.text },
    planSub: { fontFamily: f.body, fontSize: 14, color: colors.textMuted, marginTop: 2 },
    planGoals: { flexDirection: 'row', gap: 10 },
    planGoalItem: {
      flex: 1, alignItems: 'center', gap: 2, paddingVertical: 12, borderRadius: RADIUS.md,
      backgroundColor: colors.raised, borderWidth: 1.5, borderColor: 'transparent',
    },
    planGoalActive: { backgroundColor: colors.primaryBg, borderColor: colors.primary },
    planGoalNumber: { fontFamily: f.display, fontSize: 24, color: colors.text, textAlign: 'center' },
    planGoalLabel: { fontFamily: f.semi, fontSize: 13, color: colors.textSub, textAlign: 'center' },
    planGoalSub: { fontFamily: f.body, fontSize: 12, color: colors.textMuted, textAlign: 'center' },

    timeRemainingCard: { alignItems: 'center', backgroundColor: colors.surface, borderRadius: RADIUS.lg, padding: 22 },
    timeRemainingContent: { alignItems: 'center', gap: 2 },
    timeRemainingLabel: { fontFamily: f.semi, fontSize: 14, color: colors.textMuted },
    timeRemainingValue: { fontFamily: f.display, fontSize: 32, color: colors.primary },
    timeRemainingSub: { fontFamily: f.body, fontSize: 13, color: colors.textSub },

    sectionWrap: { paddingHorizontal: 20, marginTop: 16, marginBottom: 8, gap: 10 },
    sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    sectionTitle: { fontFamily: f.display, fontSize: 24, color: colors.text, letterSpacing: -0.3 },
    viewAll: { fontFamily: f.bold, fontSize: 14, color: colors.primary },

    // One grouped list, rows split by hairlines.
    settingGroup: { backgroundColor: colors.surface, borderRadius: RADIUS.lg, overflow: 'hidden' },
    settingCard: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
    settingCardFirst: { borderTopWidth: 0 },
    settingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, minHeight: 56 },
    settingLeft: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
    settingRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    settingLabel: { fontFamily: f.semi, fontSize: 16, color: colors.text },
    settingValue: { fontFamily: f.body, fontSize: 14, color: colors.textMuted, maxWidth: 160 },

    badgesGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    badgeCell: { width: '30%', flexGrow: 1 },
    badgeCard: { alignItems: 'center', gap: 8, backgroundColor: colors.surface, borderRadius: RADIUS.lg, paddingVertical: 16, paddingHorizontal: 8 },
    badgeCardLocked: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.line, borderStyle: 'dashed' },
    badgeIconWrap: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
    badgeLabel: { fontFamily: f.semi, fontSize: 12, color: colors.text, textAlign: 'center' },
    badgeLabelLocked: { color: colors.textMuted },

    bmEmpty: { fontFamily: f.body, fontSize: 15, color: colors.textMuted, paddingVertical: 8 },
    bmCollectionLabel: { fontFamily: f.semi, fontSize: 14, color: colors.textMuted, marginTop: 8, marginBottom: 6 },
    bmRow: {
      flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.surface,
      borderRadius: RADIUS.md, padding: 14, marginBottom: 8,
    },
    bmIconWrap: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
    bmTitle: { fontFamily: f.semi, fontSize: 15, color: colors.text },
    bmArabic: { color: colors.text, fontSize: 20, textAlign: 'right', lineHeight: 36, writingDirection: 'rtl', marginTop: 8 },
    bmTranslation: { fontFamily: f.light, fontSize: 14, color: colors.textSub, marginTop: 4, lineHeight: 20 },

    signOutBtn: { ...flatBtn, flexDirection: 'row', gap: 8, backgroundColor: colors.surface },
    signOutText: { fontFamily: f.bold, fontSize: 16, color: colors.text },
    deleteBtn: { ...flatBtn, flexDirection: 'row', gap: 8, backgroundColor: 'transparent', borderWidth: 1, borderColor: `${colors.danger}66` },
    deleteText: { fontFamily: f.bold, fontSize: 16, color: colors.danger },

    modalIconWrapDanger: { backgroundColor: `${colors.danger}22` },
    deleteInput: {
      width: '100%', borderRadius: RADIUS.md, backgroundColor: colors.raised, color: colors.text,
      fontFamily: f.body, paddingHorizontal: 16, height: 52, fontSize: 16, marginBottom: 12,
    },
    deleteHint: { fontFamily: f.body, fontSize: 14, color: colors.textMuted, textAlign: 'center', marginBottom: 16, lineHeight: 20 },
    deleteError: { fontFamily: f.semi, fontSize: 14, color: colors.danger, textAlign: 'center', marginBottom: 12 },
    deleteConfirmBtn: { ...flatBtn, backgroundColor: colors.danger, marginBottom: 10 },
    deleteConfirmText: { fontFamily: f.bold, fontSize: 16, color: '#FFFFFF' },
    deleteWebLink: { fontFamily: f.bold, fontSize: 14, color: colors.primary, marginTop: 16 },

    modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 },
    modalCard: { width: '100%', backgroundColor: colors.surface, borderRadius: RADIUS.xl, padding: 24, alignItems: 'center' },
    modalIconWrap: {
      width: 56, height: 56, borderRadius: 28, backgroundColor: colors.raised,
      alignItems: 'center', justifyContent: 'center', marginBottom: 16,
    },
    modalTitle: { fontFamily: f.display, fontSize: 24, color: colors.text, marginBottom: 8, textAlign: 'center' },
    modalBody: { fontFamily: f.body, fontSize: 15, color: colors.textSub, textAlign: 'center', lineHeight: 22, marginBottom: 24 },
    modalConfirmBtn: { ...flatBtn, backgroundColor: colors.primary, marginBottom: 10 },
    modalConfirmText: { fontFamily: f.bold, fontSize: 16, color: colors.onPrimary },
    modalCancelBtn: { ...flatBtn, backgroundColor: colors.raised },
    modalCancelText: { fontFamily: f.bold, fontSize: 16, color: colors.text },

    translationModalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
    // paddingBottom is applied at the call site, from the safe-area inset.
    modalSheet: { backgroundColor: colors.surface, borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl, paddingTop: 20, maxHeight: '70%' },
    modalSheetTitle: { fontFamily: f.display, fontSize: 22, color: colors.text, marginBottom: 8, paddingHorizontal: 20 },
    translationOption: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: 20, minHeight: 54, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line,
    },
    translationOptionActive: { backgroundColor: colors.primaryBg },
    translationOptionText: { fontFamily: f.body, fontSize: 16, color: colors.text },
    translationOptionTextActive: { fontFamily: f.bold, color: colors.primary },
  });
}
