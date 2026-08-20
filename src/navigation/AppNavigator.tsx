import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { BookOpen, Home, User } from 'lucide-react-native';
import React, { useMemo } from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import HomeScreen from '../screens/HomeScreen';
import ProfileScreen from '../screens/ProfileScreen';
import QuranScreen from '../screens/QuranScreen';
import ReadingSessionScreen from '../screens/ReadingSessionScreen';
import SalahScreen from '../screens/SalahScreen';
import { useTheme } from '../context/ThemeContext';
import { type AppColors, RADIUS, SHADOW } from '../theme';

const Tab = createBottomTabNavigator();

export default function AppNavigator() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => makeStyles(colors, insets.bottom), [colors, insets.bottom]);

  const tabIcon = (Icon: typeof Home) => ({ focused }: { focused: boolean }) => (
    <View style={[styles.iconWrap, focused && styles.iconWrapActive]}>
      <Icon size={22} color={focused ? colors.primary : colors.textMuted} />
    </View>
  );

  // Salah uses a custom line-art asset rather than a lucide glyph; it's black,
  // so tint it to match the focused/unfocused colours.
  const imageTabIcon = (source: number) => ({ focused }: { focused: boolean }) => (
    <View style={[styles.iconWrap, focused && styles.iconWrapActive]}>
      <Image
        source={source}
        style={[styles.tabImg, { tintColor: focused ? colors.primary : colors.textMuted }]}
        resizeMode="contain"
      />
    </View>
  );

  return (
    <Tab.Navigator
      initialRouteName="Home"
      sceneContainerStyle={{ backgroundColor: 'transparent' }}
      screenOptions={{
        headerShown: false,
        tabBarStyle: styles.tabBar,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: styles.tabLabel,
      }}
    >
      <Tab.Screen name="Home" component={HomeScreen} options={{ tabBarLabel: 'Home', tabBarIcon: tabIcon(Home) }} />

      {/* Reading session — reached from Home, hidden from the tab bar */}
      <Tab.Screen
        name="Reading"
        component={ReadingSessionScreen}
        options={{ tabBarButton: () => null, tabBarItemStyle: { display: 'none' } }}
      />

      <Tab.Screen name="Quran" component={QuranScreen} options={{ tabBarLabel: 'Quran', tabBarIcon: tabIcon(BookOpen) }} />
      <Tab.Screen name="Salah" component={SalahScreen} options={{ tabBarLabel: 'Salah', tabBarIcon: imageTabIcon(require('../../assets/salah.png')) }} />
      <Tab.Screen name="Profile" component={ProfileScreen} options={{ tabBarLabel: 'Profile', tabBarIcon: tabIcon(User) }} />
    </Tab.Navigator>
  );
}

function makeStyles(colors: AppColors, bottomInset: number) {
  // Gesture-nav devices report a bottom inset (≈63px on a Pixel); without it the
  // tab labels sit underneath the system home indicator.
  const basePadding = Platform.OS === 'ios' ? 24 : 8;
  const paddingBottom = bottomInset > 0 ? bottomInset : basePadding;
  return StyleSheet.create({
    tabBar: {
      backgroundColor: colors.card,
      borderTopWidth: 0,
      height: (Platform.OS === 'ios' ? 60 : 56) + paddingBottom,
      paddingTop: 6,
      paddingBottom,
      ...SHADOW.strong,
    },
    tabLabel: { fontSize: 11, fontWeight: '600', marginTop: 2 },
    tabImg: { width: 23, height: 23 },
    iconWrap: {
      width: 38, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: RADIUS.md,
    },
    iconWrapActive: { backgroundColor: colors.primaryBg },
  });
}
