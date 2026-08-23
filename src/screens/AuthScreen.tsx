import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithEmailAndPassword,
  updateProfile,
} from 'firebase/auth';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { GoogleSignin, statusCodes } from '@react-native-google-signin/google-signin';
import { Check, Eye, EyeOff, Lock, Mail, User } from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator, Image, ImageBackground, KeyboardAvoidingView,
  Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import PrivacyPolicyModal from '../components/PrivacyPolicyModal';
import { auth, db } from '../lib/firebase';
import { newUserDoc } from '../lib/firestore';
import { useTheme } from '../context/ThemeContext';
import { DEPTH, RADIUS, SHADOW } from '../theme';

export default function AuthScreen() {
  const { colors } = useTheme();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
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
    if (needsConsent) { setError('Please accept the Privacy Policy to continue.'); return; }
    if (!email.trim() || !password.trim()) { setError('Please fill in all fields.'); return; }
    if (mode === 'signup' && !name.trim()) { setError('Please enter your name.'); return; }
    if (password.length < 6) { setError('Password must be at least 6 characters.'); return; }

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
        'auth/email-already-in-use': 'This email is already registered.',
        'auth/user-not-found': 'No account found with this email.',
        'auth/wrong-password': 'Incorrect password.',
        'auth/invalid-email': 'Please enter a valid email address.',
        'auth/invalid-credential': 'Incorrect email or password.',
        'auth/too-many-requests': 'Too many attempts. Please try again later.',
      };
      setError(msg[e.code] ?? 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    if (needsConsent) { setError('Please accept the Privacy Policy to continue.'); return; }
    setLoading(true);
    try {
      await GoogleSignin.hasPlayServices();
      const userInfo = await GoogleSignin.signIn();
      const idToken = userInfo.data?.idToken;
      if (!idToken) throw new Error('No ID token');
      const credential = GoogleAuthProvider.credential(idToken);
      const cred = await signInWithCredential(auth, credential);
      const userRef = doc(db, 'users', cred.user.uid);
      const snap = await getDoc(userRef);
      if (!snap.exists()) {
        // New user — create profile with initial values
        await setDoc(userRef, newUserDoc(cred.user.displayName ?? '', cred.user.email ?? ''));
      } else {
        // Returning user — only update mutable identity fields
        await updateDoc(userRef, {
          name: cred.user.displayName ?? snap.data().name ?? '',
          email: cred.user.email ?? snap.data().email ?? '',
          lastActive: new Date().toISOString(),
        });
      }
    } catch (e: any) {
      if (e.code === statusCodes.SIGN_IN_CANCELLED) {
        // user cancelled — do nothing
      } else if (e.code === statusCodes.IN_PROGRESS) {
        setError('Sign-in already in progress.');
      } else if (e.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        setError('Google Play Services not available.');
      } else {
        setError('Google sign-in failed. Please try again.');
      }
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

  const styles = useMemo(() => StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.bg },
    bg: { flex: 1 },
    flex: { flex: 1 },
    scroll: { flexGrow: 1, justifyContent: 'center', padding: 24, gap: 24 },

    header: { alignItems: 'center', gap: 8 },
    char: { width: 130, height: 130, resizeMode: 'contain' },
    appName: { color: colors.primaryDark, fontSize: 28, fontWeight: '800', letterSpacing: -0.5 },
    tagline: { color: colors.textSub, fontSize: 16 },

    card: {
      backgroundColor: colors.card,
      borderRadius: RADIUS.xl,
      borderWidth: 1.5,
      borderColor: colors.cardBorder,
      padding: 20,
      gap: 14,
      ...SHADOW.strong,
    },
    field: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: colors.bg,
      borderRadius: RADIUS.lg,
      borderWidth: 1.5,
      borderColor: colors.cardBorder,
      paddingHorizontal: 14,
      paddingVertical: 13,
    },
    fieldInput: { flex: 1, color: colors.text, fontSize: 15 },

    error: {
      color: colors.error,
      fontSize: 13,
      textAlign: 'center',
      fontWeight: '500',
    },

    consentRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 2 },
    checkbox: {
      width: 22, height: 22, borderRadius: RADIUS.sm,
      borderWidth: 1.5, borderColor: colors.cardBorder,
      alignItems: 'center', justifyContent: 'center',
    },
    checkboxOn: { borderColor: colors.primary, backgroundColor: colors.primary },
    consentText: { flex: 1, color: colors.textSub, fontSize: 13, lineHeight: 18 },
    consentNotice: {
      color: colors.textMuted, fontSize: 12, lineHeight: 17, textAlign: 'center',
    },
    consentLink: { color: colors.primary, fontWeight: '700' },

    submitBtn: {
      backgroundColor: colors.primary,
      borderRadius: RADIUS.xl,
      paddingVertical: 16,
      alignItems: 'center',
      ...SHADOW.glow(colors.primary),
      ...DEPTH.button,
    },
    submitBtnDisabled: { opacity: 0.6 },
    submitText: { color: colors.white, fontSize: 16, fontWeight: '700' },

    switchRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6 },
    switchLabel: { color: colors.textMuted, fontSize: 14 },
    switchLink: { color: colors.primary, fontSize: 14, fontWeight: '700' },

    dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    dividerLine: { flex: 1, height: 1, backgroundColor: colors.cardBorder },
    dividerText: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },

    googleBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 12,
      backgroundColor: '#fff',
      borderRadius: RADIUS.xl,
      paddingVertical: 14,
      borderWidth: 1.5,
      borderColor: colors.cardBorder,
      borderBottomWidth: 4,
      borderBottomColor: '#9B8CC8',
    },
    googleG: {
      width: 22,
      height: 22,
      borderRadius: 11,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    googleGText: { color: '#fff', fontSize: 13, fontWeight: '800' },
    googleBtnText: { color: '#1a1a2e', fontSize: 15, fontWeight: '700' },
  }), [colors]);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <ImageBackground
        source={require('../../elementsApp/mainBg.png')}
        style={styles.bg}
        imageStyle={{ opacity: 0.07 }}
      >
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
              <Image
                source={require('../../elementsApp/waving_onboarding-removebg-preview.png')}
                style={styles.char}
              />
              <Text style={styles.appName}>DeenQuest</Text>
              <Text style={styles.tagline}>
                {mode === 'signin' ? 'Welcome back' : 'Create your account'}
              </Text>
            </View>

            {/* Card */}
            <View style={styles.card}>
              {mode === 'signup' && (
                <Field
                  icon={<User size={16} color={colors.textMuted} />}
                  placeholder="Full name"
                  value={name}
                  onChangeText={setName}
                  colors={colors}
                  styles={styles}
                />
              )}
              <Field
                icon={<Mail size={16} color={colors.textMuted} />}
                placeholder="Email address"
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
                  placeholder="Password"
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
                    I agree to the{' '}
                    <Text
                      style={styles.consentLink}
                      onPress={() => setShowPolicy(true)}
                      suppressHighlighting
                    >
                      Privacy Policy
                    </Text>
                  </Text>
                </Pressable>
              ) : (
                <Text style={styles.consentNotice}>
                  By continuing you agree to the{' '}
                  <Text
                    style={styles.consentLink}
                    onPress={() => setShowPolicy(true)}
                    suppressHighlighting
                  >
                    Privacy Policy
                  </Text>
                </Text>
              )}

              {error !== '' && <Text style={styles.error}>{error}</Text>}

              <Pressable
                style={[styles.submitBtn, loading && styles.submitBtnDisabled, submitPressed && DEPTH.buttonPressed]}
                onPress={handleSubmit}
                onPressIn={() => setSubmitPressed(true)}
                onPressOut={() => setSubmitPressed(false)}
                disabled={loading}
              >
                {loading
                  ? <ActivityIndicator color={colors.white} />
                  : <Text style={styles.submitText}>
                      {mode === 'signin' ? 'Sign In' : 'Create Account'}
                    </Text>}
              </Pressable>

              {/* Divider */}
              <View style={styles.dividerRow}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerText}>or</Text>
                <View style={styles.dividerLine} />
              </View>

              {/* Google Sign-In */}
              <Pressable
                style={[styles.googleBtn, loading && styles.submitBtnDisabled, googlePressed && DEPTH.buttonPressed]}
                onPress={handleGoogleSignIn}
                onPressIn={() => setGooglePressed(true)}
                onPressOut={() => setGooglePressed(false)}
                disabled={loading}
              >
                <View style={styles.googleG}>
                  <Text style={styles.googleGText}>G</Text>
                </View>
                <Text style={styles.googleBtnText}>Continue with Google</Text>
              </Pressable>

              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>
                  {mode === 'signin' ? "Don't have an account?" : 'Already have an account?'}
                </Text>
                <Pressable onPress={switchMode} hitSlop={8}>
                  <Text style={styles.switchLink}>
                    {mode === 'signin' ? 'Sign Up' : 'Sign In'}
                  </Text>
                </Pressable>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </ImageBackground>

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
