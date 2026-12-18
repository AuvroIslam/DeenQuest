import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import React from 'react';
import { FloatingTabBar } from '../components/FloatingTabBar';
import FeedScreen from '../screens/FeedScreen';
import HomeScreen from '../screens/HomeScreen';
import ProfileScreen from '../screens/ProfileScreen';
import QuranScreen from '../screens/QuranScreen';
import ReadingSessionScreen from '../screens/ReadingSessionScreen';
import SalahScreen from '../screens/SalahScreen';

const Tab = createBottomTabNavigator();

export default function AppNavigator() {
  return (
    <Tab.Navigator
      initialRouteName="Home"
      sceneContainerStyle={{ backgroundColor: 'transparent' }}
      screenOptions={{ headerShown: false }}
      // Which routes appear, their icons and labels live in FloatingTabBar.
      tabBar={(props) => <FloatingTabBar {...props} />}
    >
      <Tab.Screen name="Home" component={HomeScreen} />
      {/* Reading session — reached from Today, not shown in the tab bar */}
      <Tab.Screen name="Reading" component={ReadingSessionScreen} />
      <Tab.Screen name="Feed" component={FeedScreen} />
      <Tab.Screen name="Quran" component={QuranScreen} />
      <Tab.Screen name="Salah" component={SalahScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
}
