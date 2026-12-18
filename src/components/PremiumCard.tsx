// Profile card for DeenQuest Premium: shows "Active" for subscribers, and a
// "Get Premium" button plus "Restore purchases" for everyone else.

import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { usePremium } from '../context/PremiumContext';
import { useTheme } from '../context/ThemeContext';
import { type AppColors, fontsFor, RADIUS } from '../theme';
import { Paywall } from './Paywall';

export function PremiumCard() {
  const { colors, lang, t } = useTheme();
  const styles = useMemo(() => makeStyles(colors, lang), [colors, lang]);
  const { isPremium, available, restore } = usePremium();
  const [showPaywall, setShowPaywall] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const close = useCallback(() => setShowPaywall(false), []);

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{t('pr.premium')}</Text>
      <Text style={styles.body}>{isPremium ? t('pr.premiumActive') : t('pr.premiumPitch')}</Text>
      {!isPremium && (
        <>
          <Pressable
            onPress={() => setShowPaywall(true)}
            style={({ pressed }) => [styles.btn, pressed && { opacity: 0.85 }]}
            accessibilityRole="button"
          >
            <Text style={styles.btnText}>{t('pr.getPremium')}</Text>
          </Pressable>
          <Pressable
            disabled={!available}
            onPress={async () => setNote((await restore()) ? null : t('pw.nothingToRestore'))}
            hitSlop={8}
          >
            <Text style={styles.link}>{t('pw.restore')}</Text>
          </Pressable>
          {!!note && <Text style={styles.note}>{note}</Text>}
        </>
      )}
      <Paywall visible={showPaywall} onClose={close} onUnlocked={close} />
    </View>
  );
}

function makeStyles(colors: AppColors, lang: string) {
  const f = fontsFor(lang);
  return StyleSheet.create({
    card: { marginHorizontal: 16, marginBottom: 24, padding: 20, borderRadius: RADIUS.xl, backgroundColor: colors.primaryBg, gap: 8 },
    title: { fontFamily: f.display, fontSize: 22, color: colors.text },
    body: { fontFamily: f.body, fontSize: 15, lineHeight: 22, color: colors.textSub },
    btn: { marginTop: 6, height: 48, borderRadius: RADIUS.full, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
    btnText: { fontFamily: f.bold, fontSize: 16, color: colors.onPrimary },
    link: { fontFamily: f.semi, fontSize: 14, color: colors.primary, textAlign: 'center', marginTop: 4, textDecorationLine: 'underline' },
    note: { fontFamily: f.body, fontSize: 13, color: colors.textMuted, textAlign: 'center' },
  });
}
