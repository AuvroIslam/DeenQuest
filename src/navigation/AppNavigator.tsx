import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { BookOpen, Home, Sunrise, User } from 'lucide-react-native';
import React, { useMemo } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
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
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const tabIcon = (Icon: typeof Home) => ({ focused }: { focused: boolean }) => (
    <View style={[styles.iconWrap, focused && styles.iconWrapActive]}>
      <Icon size={22} color={focused ? colors.primary : colors.textMuted} />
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
      <Tab.Screen name="Salah" component={SalahScreen} options={{ tabBarLabel: 'Salah', tabBarIcon: tabIcon(Sunrise) }} />
      <Tab.Screen name="Profile" component={ProfileScreen} options={{ tabBarLabel: 'Profile', tabBarIcon: tabIcon(User) }} />
    </Tab.Navigator>
  );
}

function makeStyles(colors: AppColors) {
  return StyleSheet.create({
    tabBar: {
      backgroundColor: colors.card,
      borderTopWidth: 0,
      height: Platform.OS === 'ios' ? 84 : 64,
      paddingTop: 6,
      paddingBottom: Platform.OS === 'ios' ? 24 : 8,
      ...SHADOW.strong,
    },
    tabLabel: { fontSize: 11, fontWeight: '600', marginTop: 2 },
    iconWrap: {
      width: 38, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: RADIUS.md,
    },
    iconWrapActive: { backgroundColor: colors.primaryBg },
  });
}
