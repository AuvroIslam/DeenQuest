// The policy, readable inside the app — reachable from the sign-up tick and
// from Profile. Offline on purpose: someone deciding whether to hand over an
// email should not have to open a browser to find out what happens to it.

import { ExternalLink, ShieldCheck, X } from 'lucide-react-native';
import React, { useMemo } from 'react';
import { Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../context/ThemeContext';
import { POLICY_UPDATED, PRIVACY_POLICY, PRIVACY_POLICY_URL } from '../lib/legal';
import { DEPTH, RADIUS, SHADOW, type AppColors } from '../theme';

export default function PrivacyPolicyModal({ onClose }: { onClose: () => void }) {
  const { colors, t } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const insets = useSafeAreaInsets();

  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.overlay} onPress={onClose}>
        <Pressable
          onPress={() => {}}
          style={[styles.sheet, { paddingBottom: Math.max(20, insets.bottom + 8) }]}
        >
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <ShieldCheck size={18} color={colors.primary} />
              <Text style={styles.title}>{t('policy.title')}</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={8}>
              <X size={20} color={colors.textMuted} />
            </Pressable>
          </View>
          <Text style={styles.updated}>{t('policy.updated', { date: POLICY_UPDATED })}</Text>

          <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>
            {PRIVACY_POLICY.map((section) => (
              <View key={section.heading} style={styles.section}>
                <Text style={styles.heading}>{section.heading}</Text>
                {section.body.map((line) => (
                  <Text
                    key={line}
                    style={[styles.body, line.startsWith('• ') && styles.bullet]}
                  >
                    {line}
                  </Text>
                ))}
              </View>
            ))}

            <Pressable
              style={styles.link}
              onPress={() => Linking.openURL(PRIVACY_POLICY_URL).catch(() => {})}
            >
              <ExternalLink size={14} color={colors.primary} />
              <Text style={styles.linkText}>{t('policy.web')}</Text>
            </Pressable>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function makeStyles(colors: AppColors) {
  return StyleSheet.create({
    // The same violet-tinted scrim the Profile modals use, since that is where
    // this is opened from.
    overlay: { flex: 1, backgroundColor: 'rgba(30,27,75,0.45)', justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: colors.card, maxHeight: '88%',
      borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl,
      paddingHorizontal: 20, paddingTop: 20, ...SHADOW.strong,
    },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    title: { color: colors.text, fontSize: 17, fontWeight: '800' },
    updated: { color: colors.textMuted, fontSize: 12, marginTop: 4 },
    scroll: { marginTop: 14 },
    section: { marginBottom: 18 },
    heading: {
      color: colors.primary, fontSize: 13, fontWeight: '800',
      letterSpacing: 0.3, textTransform: 'uppercase', marginBottom: 6,
    },
    body: { color: colors.textSub, fontSize: 13.5, lineHeight: 20, marginBottom: 6 },
    bullet: { paddingLeft: 4 },
    // The app's outlined-button language: tinted fill, 1.5 border, 3D edge.
    link: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
      paddingVertical: 14, marginBottom: 18,
      borderRadius: RADIUS.xl, borderWidth: 1.5, borderColor: colors.cardBorder,
      backgroundColor: colors.primaryBg, ...DEPTH.button,
    },
    linkText: { color: colors.primary, fontSize: 14, fontWeight: '700' },
  });
}
