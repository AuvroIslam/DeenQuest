import AsyncStorage from '@react-native-async-storage/async-storage';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { createNavigationContainerRef, DefaultTheme, NavigationContainer } from '@react-navigation/native';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { PremiumProvider } from './src/context/PremiumContext';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { LaunchOffer } from './src/components/LaunchOffer';
import { ThemeProvider, useTheme } from './src/context/ThemeContext';
import { followDeviceLocation } from './src/lib/location';
import { syncPrayerData } from './src/lib/prayer-sync';
import { refreshReminders } from './src/lib/salah-reminders';
import AppNavigator from './src/navigation/AppNavigator';
import AuthScreen from './src/screens/AuthScreen';
import GoalSetupScreen, { GOAL_SET_KEY } from './src/screens/GoalSetupScreen';
import OnboardingScreen, { ONBOARDING_KEY } from './src/screens/OnboardingScreen';

// Configure Google Sign-In once at startup
GoogleSignin.configure({
  webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
});

const navigationRef = createNavigationContainerRef<any>();

const NAV_THEME = { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: 'transparent' } };

function RootNavigator() {
  const { user, uid, loading } = useAuth();
  const { colors } = useTheme();
  const [onboarded, setOnboarded] = useState<boolean | null>(null);
  const [goalSet, setGoalSet] = useState<boolean | null>(null);
  const notifSubRef = useRef<Notifications.EventSubscription | null>(null);

  // Handle notification taps — jump to the screen named in the payload
  useEffect(() => {
    const handleResponse = (response: Notifications.NotificationResponse) => {
      const screen = response.notification.request.content.data?.screen as string | undefined;
      if (screen && navigationRef.isReady()) navigationRef.navigate(screen as never);
    };
    notifSubRef.current = Notifications.addNotificationResponseReceivedListener(handleResponse);
    Notifications.getLastNotificationResponseAsync().then((response) => {
      const screen = response?.notification.request.content.data?.screen as string | undefined;
      if (screen) setTimeout(() => { if (navigationRef.isReady()) navigationRef.navigate(screen as never); }, 500);
    });
    return () => { notifSubRef.current?.remove(); };
  }, []);

  useEffect(() => {
    AsyncStorage.getItem(ONBOARDING_KEY).then((v) => setOnboarded(v === 'true')).catch(() => setOnboarded(false));
  }, []);

  useEffect(() => {
    if (!user) { setGoalSet(null); return; }
    AsyncStorage.getItem(`${GOAL_SET_KEY}_${user.uid}`).then((v) => setGoalSet(v === 'true')).catch(() => setGoalSet(false));
  }, [user]);

  // Once the user is in the app, refresh prayer data (reschedules adhan
  // notifications + updates widgets). No-op until a location has been set.
  useEffect(() => {
    if (user && goalSet) syncPrayerData(false).catch(() => {});
  }, [user, goalSet]);

  // Re-arm the salah reminder on every foreground, from any screen.
  //
  // Exact-alarm access can be granted or revoked in system settings while we
  // are backgrounded, and revoking it makes Android cancel the alarm outright.
  // Re-arming here is what upgrades an inexact alarm to an exact one — and
  // restores the chain after a revoke — without the user having to find their
  // way back to the Salah screen. Idempotent: native cancels before it arms.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      refreshReminders().catch(() => {});
      // Coming back after a trip: if the phone is now in another city, move
      // the prayer times, alarms and widgets there (no-op for a typed city).
      followDeviceLocation()
        .then((moved) => (moved ? syncPrayerData(true) : null))
        .catch(() => {});
    });
    return () => sub.remove();
  }, []);

  if (loading || onboarded === null) {
    return <View style={styles.loading}><ActivityIndicator size="large" color={colors.primary} /></View>;
  }
  if (!onboarded) return <OnboardingScreen onDone={() => setOnboarded(true)} />;
  if (!user) return <AuthScreen />;
  if (goalSet === null) {
    return <View style={styles.loading}><ActivityIndicator size="large" color={colors.primary} /></View>;
  }
  if (!goalSet) return <GoalSetupScreen uid={uid!} onDone={() => setGoalSet(true)} />;

  return (
    <NavigationContainer ref={navigationRef} theme={NAV_THEME}>
      <AppNavigator />
      <LaunchOffer />
    </NavigationContainer>
  );
}

function ThemedApp() {
  const { isDark, colors } = useTheme();
  // One flat page colour behind everything; screens stay transparent on top.
  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <ErrorBoundary>
          <RootNavigator />
        </ErrorBoundary>
      </View>
    </>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <ThemeProvider>
          <PremiumProvider>
            <ThemedApp />
          </PremiumProvider>
        </ThemeProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, backgroundColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
});
