import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithEmailAndPassword,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { GoogleSignin, statusCodes } from '@react-native-google-signin/google-signin';
import * as AppleAuthentication from 'expo-apple-authentication';
import { Check, Eye, EyeOff, Lock, Mail, User } from 'lucide-react-native';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView,
  Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import PrivacyPolicyModal from '../components/PrivacyPolicyModal';
import { APPLE_CANCELLED, appleSignInAvailable, getAppleCredential } from '../lib/apple-auth';
import { auth, db } from '../lib/firebase';
import { newUserDoc } from '../lib/firestore';
import { useTheme } from '../context/ThemeContext';
import { fontsFor, RADIUS } from '../theme';
import { ArchCard } from '../components/ArchCard';
import { Icon } from '../components/Icon';

/**
 * Create the Firestore profile on first sign-in through a provider (Google,
 * Apple), or refresh the identity fields for a returning user.
 */
async function saveProviderUser(user: FirebaseUser, fallbackName?: string | null): Promise<void> {
  const userRef = doc(db, 'users', user.uid);
  const snap = await getDoc(userRef);
  if (!snap.exists()) {
    await setDoc(userRef, newUserDoc(user.displayName ?? fallbackName ?? '', user.email ?? ''));
  } else {
    await updateDoc(userRef, {
      name: user.displayName ?? fallbackName ?? snap.data().name ?? '',
      email: user.email ?? snap.data().email ?? '',
      lastActive: new Date().toISOString(),
    });
  }
}

export default function AuthScreen() {
  const { colors, t, lang, isDark } = useTheme();
  const [appleAvailable, setAppleAvailable] = useState(false);
  useEffect(() => { appleSignInAvailable().then(setAppleAvailable); }, []);
  // Most people arrive here straight from onboarding, so creating the account
  // comes first; signing in is one tap away.
  const [mode, setMode] = useState<'signin' | 'signup'>('signup');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [submitPressed, setSubmitPressed] = useState(false);
  const [googlePressed, setGooglePressed] = useState(false);
  // Consent is only meaningful where an account is created, so the tick is
  // asked for on sign-up and on Google (which signs up and signs in through
  // the same button).
  const [accepted, setAccepted] = useState(false);
  const [showPolicy, setShowPolicy] = useState(false);

  const needsConsent = mode === 'signup' && !accepted;

  const handleSubmit = async () => {
    setError('');
    if (needsConsent) { setError(t('auth.errAccept')); return; }
    if (!email.trim() || !password.trim()) { setError(t('auth.errFields')); return; }
    if (mode === 'signup' && !name.trim()) { setError(t('auth.errName')); return; }
    if (password.length < 6) { setError(t('auth.errPassword')); return; }

    setLoading(true);
    try {
      if (mode === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await updateProfile(cred.user, { displayName: name.trim() });
        await setDoc(doc(db, 'users', cred.user.uid), newUserDoc(name.trim(), email.trim()));
      } else {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      }
    } catch (e: any) {
      const msg: Record<string, string> = {
        'auth/email-already-in-use': t('auth.errEmailInUse'),
        'auth/user-not-found': t('auth.errUserNotFound'),
        'auth/wrong-password': t('auth.errWrongPassword'),
        'auth/invalid-email': t('auth.errInvalidEmail'),
        'auth/invalid-credential': t('auth.errInvalidCredential'),
        'auth/too-many-requests': t('auth.errTooMany'),
      };
      setError(msg[e.code] ?? t('auth.errGeneric'));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    if (needsConsent) { setError(t('auth.errAccept')); return; }
    setLoading(true);
    try {
      await GoogleSignin.hasPlayServices();
      const userInfo = await GoogleSignin.signIn();
      const idToken = userInfo.data?.idToken;
      if (!idToken) throw new Error('No ID token');
      const credential = GoogleAuthProvider.credential(idToken);
      const cred = await signInWithCredential(auth, credential);
      await saveProviderUser(cred.user);
    } catch (e: any) {
      if (e.code === statusCodes.SIGN_IN_CANCELLED) {
        // user cancelled — do nothing
      } else if (e.code === statusCodes.IN_PROGRESS) {
        setError(t('auth.errGoogleProgress'));
      } else if (e.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        setError(t('auth.errGooglePlay'));
      } else {
        setError(t('auth.errGoogleFailed'));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleAppleSignIn = async () => {
    setError('');
    if (needsConsent) { setError(t('auth.errAccept')); return; }
    setLoading(true);
    try {
      const { credential, fullName } = await getAppleCredential();
      const cred = await signInWithCredential(auth, credential);
      // Apple sends the name only on the very first authorisation.
      if (fullName && !cred.user.displayName) {
        await updateProfile(cred.user, { displayName: fullName }).catch(() => {});
      }
      await saveProviderUser(cred.user, fullName);
    } catch (e: any) {
      if (e?.code !== APPLE_CANCELLED) setError(t('auth.errGeneric'));
    } finally {
      setLoading(false);
    }
  };

  const switchMode = () => {
    setMode((m) => (m === 'signin' ? 'signup' : 'signin'));
    setError('');
    setName(''); setEmail(''); setPassword('');
    setAccepted(false);
  };

  const f = fontsFor(lang);
  const styles = useMemo(() => StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.bg },
    bg: { flex: 1 },
    flex: { flex: 1 },
    scroll: { flexGrow: 1, justifyContent: 'center', padding: 20, gap: 22 },

    header: { alignItems: 'center', gap: 6 },
    char: { width: 130, marginBottom: 8 },
    appName: { fontFamily: f.display, color: colors.text, fontSize: 34, letterSpacing: -0.6 },
    tagline: { fontFamily: f.body, color: colors.textSub, fontSize: 17 },

    card: { backgroundColor: colors.surface, borderRadius: RADIUS.xl, padding: 18, gap: 12 },
    field: {
      flexDirection: 'row', alignItems: 'center', gap: 10,
      backgroundColor: colors.raised, borderRadius: RADIUS.md, paddingHorizontal: 16, height: 54,
    },
    fieldInput: { flex: 1, fontFamily: f.body, color: colors.text, fontSize: 16 },

    error: { fontFamily: f.semi, color: colors.danger, fontSize: 14, textAlign: 'center' },

    consentRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 2 },
    checkbox: {
      width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: colors.line,
      alignItems: 'center', justifyContent: 'center',
    },
    checkboxOn: { borderColor: colors.primary, backgroundColor: colors.primary },
    consentText: { flex: 1, fontFamily: f.body, color: colors.textSub, fontSize: 14, lineHeight: 19 },
    consentNotice: { fontFamily: f.body, color: colors.textMuted, fontSize: 13, lineHeight: 18, textAlign: 'center' },
    consentLink: { fontFamily: f.bold, color: colors.primary },

    submitBtn: { backgroundColor: colors.primary, borderRadius: RADIUS.full, height: 56, alignItems: 'center', justifyContent: 'center' },
    submitBtnDisabled: { opacity: 0.6 },
    submitText: { fontFamily: f.bold, color: colors.onPrimary, fontSize: 17 },

    switchRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6 },
    switchLabel: { fontFamily: f.body, color: colors.textMuted, fontSize: 15 },
    switchLink: { fontFamily: f.bold, color: colors.primary, fontSize: 15 },

    dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    dividerLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.line },
    dividerText: { fontFamily: f.semi, color: colors.textMuted, fontSize: 13 },

    appleBtn: { height: 56, width: '100%' },
    googleBtn: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12,
      backgroundColor: colors.raised, borderRadius: RADIUS.full, height: 56,
    },
    googleG: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
    googleGText: { fontFamily: f.bold, color: colors.text, fontSize: 14 },
    googleBtnText: { fontFamily: f.bold, color: colors.text, fontSize: 16 },
  }), [colors, f]);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.bg}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <ScrollView
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Header */}
            <View style={styles.header}>
              <ArchCard style={styles.char}>
                <Icon name="quran" size={56} color={colors.primary} shade={colors.primaryDark} />
              </ArchCard>
              <Text style={styles.appName}>DeenQuest</Text>
              <Text style={styles.tagline}>
                {mode === 'signin' ? t('auth.welcomeBack') : t('auth.createTagline')}
              </Text>
            </View>

            {/* Card */}
            <View style={styles.card}>
              {mode === 'signup' && (
                <Field
                  icon={<User size={16} color={colors.textMuted} />}
                  placeholder={t('auth.name')}
                  value={name}
                  onChangeText={setName}
                  colors={colors}
                  styles={styles}
                />
              )}
              <Field
                icon={<Mail size={16} color={colors.textMuted} />}
                placeholder={t('auth.email')}
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                colors={colors}
                styles={styles}
              />
              <View style={styles.field}>
                <Lock size={16} color={colors.textMuted} />
                <TextInput
                  style={styles.fieldInput}
                  placeholder={t('auth.password')}
                  placeholderTextColor={colors.textMuted}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPw}
                  autoCapitalize="none"
                />
                <Pressable onPress={() => setShowPw((v) => !v)} hitSlop={8}>
                  {showPw
                    ? <EyeOff size={16} color={colors.textMuted} />
                    : <Eye size={16} color={colors.textMuted} />}
                </Pressable>
              </View>

              {/* Explicit consent on sign-up; a plain notice when signing back
                  in, where no new account and no new consent is created. */}
              {mode === 'signup' ? (
                <Pressable
                  style={styles.consentRow}
                  onPress={() => { setAccepted((v) => !v); setError(''); }}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: accepted }}
                >
                  <View style={[styles.checkbox, accepted && styles.checkboxOn]}>
                    {accepted && <Check size={13} color="#fff" strokeWidth={3.5} />}
                  </View>
                  <Text style={styles.consentText}>
                    {t('auth.agreeBefore')}
                    <Text
                      style={styles.consentLink}
                      onPress={() => setShowPolicy(true)}
                      suppressHighlighting
                    >
                      {t('policy.title')}
                    </Text>
                    {t('auth.agreeAfter')}
                  </Text>
                </Pressable>
              ) : (
                <Text style={styles.consentNotice}>
                  {t('auth.noticeBefore')}
                  <Text
                    style={styles.consentLink}
                    onPress={() => setShowPolicy(true)}
                    suppressHighlighting
                  >
                    {t('policy.title')}
                  </Text>
                  {t('auth.noticeAfter')}
                </Text>
              )}

              {error !== '' && <Text style={styles.error}>{error}</Text>}

              <Pressable
                style={[styles.submitBtn, loading && styles.submitBtnDisabled, submitPressed && { opacity: 0.85 }]}
                onPress={handleSubmit}
                onPressIn={() => setSubmitPressed(true)}
                onPressOut={() => setSubmitPressed(false)}
                disabled={loading}
              >
                {loading
                  ? <ActivityIndicator color={colors.white} />
                  : <Text style={styles.submitText}>
                      {mode === 'signin' ? t('auth.signIn') : t('auth.create')}
                    </Text>}
              </Pressable>

              {/* Divider */}
              <View style={styles.dividerRow}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerText}>{t('auth.or')}</Text>
                <View style={styles.dividerLine} />
              </View>

              {/* Sign in with Apple: Apple's own button, as its guidelines ask. */}
              {appleAvailable && (
                <AppleAuthentication.AppleAuthenticationButton
                  buttonType={mode === 'signin'
                    ? AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN
                    : AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
                  buttonStyle={isDark
                    ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
                    : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
                  cornerRadius={28}
                  style={[styles.appleBtn, loading && styles.submitBtnDisabled]}
                  onPress={loading ? () => {} : handleAppleSignIn}
                />
              )}

              {/* Google Sign-In */}
              <Pressable
                style={[styles.googleBtn, loading && styles.submitBtnDisabled, googlePressed && { opacity: 0.85 }]}
                onPress={handleGoogleSignIn}
                onPressIn={() => setGooglePressed(true)}
                onPressOut={() => setGooglePressed(false)}
                disabled={loading}
              >
                <View style={styles.googleG}>
                  <Text style={styles.googleGText}>G</Text>
                </View>
                <Text style={styles.googleBtnText}>{t('auth.google')}</Text>
              </Pressable>

              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>
                  {mode === 'signin' ? t('auth.noAccount') : t('auth.haveAccount')}
                </Text>
                <Pressable onPress={switchMode} hitSlop={8}>
                  <Text style={styles.switchLink}>
                    {mode === 'signin' ? t('auth.signUp') : t('auth.signIn')}
                  </Text>
                </Pressable>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </View>

      {showPolicy && <PrivacyPolicyModal onClose={() => setShowPolicy(false)} />}
    </SafeAreaView>
  );
}

function Field({
  icon, placeholder, value, onChangeText, keyboardType, autoCapitalize, colors, styles,
}: {
  icon: React.ReactNode;
  placeholder: string;
  value: string;
  onChangeText: (t: string) => void;
  keyboardType?: any;
  autoCapitalize?: any;
  colors: any;
  styles: any;
}) {
  return (
    <View style={styles.field}>
      {icon}
      <TextInput
        style={styles.fieldInput}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        value={value}
        onChangeText={onChangeText}
        keyboardType={keyboardType}
        autoCapitalize={autoCapitalize ?? 'words'}
      />
    </View>
  );
}
