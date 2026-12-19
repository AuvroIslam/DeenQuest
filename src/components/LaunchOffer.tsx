// The Lifetime offer when the app opens — Upscroll shows it on every launch;
// DeenQuest shows it at most once a day, never on the first day (the reader
// has just seen the onboarding paywall), and never to anyone with Premium.
// Closing is one tap, straight away.

import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useCallback, useEffect, useState } from 'react';
import { usePremium } from '../context/PremiumContext';
import { Paywall } from './Paywall';

const LAST_SHOWN_KEY = '@deenquest/launch_offer_day';
const today = () => new Date().toDateString();

export function LaunchOffer() {
  const { available, ready, isPremium } = usePremium();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!available || !ready || isPremium) return;
    let alive = true;
    (async () => {
      const last = await AsyncStorage.getItem(LAST_SHOWN_KEY).catch(() => null);
      if (last === today()) return;
      await AsyncStorage.setItem(LAST_SHOWN_KEY, today()).catch(() => {});
      // First ever launch with Premium on sale: just mark the day.
      if (last === null) return;
      // Let the first screen settle before sliding the offer up.
      setTimeout(() => alive && setOpen(true), 1200);
    })();
    return () => {
      alive = false;
    };
    // Once per cold start, after the store has answered.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [available, ready]);

  const close = useCallback(() => setOpen(false), []);
  if (isPremium) return null;
  return <Paywall visible={open} variant="lifetime" onClose={close} onUnlocked={close} />;
}
