// ── "Make sure your alarms ring" ─────────────────────────────────────
//
// The one place a user fixes everything that can silence an alarm on their
// particular phone. It opens by itself once, right after the first alarm is
// set — the moment the user cares — and is reachable afterwards from Prayer
// Settings and from the warning banner on the Salah screen.
//
// Each row is one setting with a live status and the button that opens the
// exact system screen to change it. Required rows (without them an alarm does
// not ring, or cannot be stopped) are red until fixed; recommended rows are
// amber. Brand-specific advice (Xiaomi autostart, Oppo background activity…)
// only appears on those brands.

import {
  BellRing, Check, CircleAlert, Lightbulb, ShieldCheck, TriangleAlert, X,
} from 'lucide-react-native';
import React, { useEffect, useMemo, useState } from 'react';
import { SlideUp } from './SlideUp';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../context/ThemeContext';
import {
  brandKillsFromRecents, brandLabel, Check as HealthCheck, useAlarmHealth,
} from '../lib/alarm-health';
import { triggerHaptic } from '../lib/haptics';
import { updateAlarmGuide } from '../lib/prayer-storage';
import {
  openAutostartSettings, openBatterySettings, openExactAlarmSettings,
  openFullScreenIntentSettings, testAlarm,
} from '../lib/salah-reminders';
import { DEPTH, RADIUS, SHADOW, type AppColors } from '../theme';

interface Props {
  visible: boolean;
  onClose: () => void;
}

export default function AlarmReliabilitySheet({ visible, onClose }: Props) {
  const { colors, isDark, hapticsEnabled, t } = useTheme();
  const styles = useMemo(() => makeStyles(colors, isDark), [colors, isDark]);
  const insets = useSafeAreaInsets();
  const { health, checks, loaded, refresh, requestNotifications } = useAlarmHealth();
  const [testArmed, setTestArmed] = useState(false);

  // Once seen, it never opens by itself again.
  useEffect(() => {
    if (visible) {
      updateAlarmGuide({ seen: true }).catch(() => {});
      refresh();
    }
  }, [visible, refresh]);

  const fix = (c: HealthCheck) => {
    triggerHaptic(hapticsEnabled, 'light');
    switch (c.id) {
      case 'exact': openExactAlarmSettings(); break;
      case 'notif': requestNotifications(); break;
      case 'fsi': openFullScreenIntentSettings(); break;
      case 'battery': openBatterySettings(); break;
      case 'autostart': openAutostartSettings(); break;
    }
  };

  const confirmAutostart = async () => {
    triggerHaptic(hapticsEnabled, 'medium');
    await updateAlarmGuide({ autostartDone: true });
    refresh();
  };

  const test = async () => {
    triggerHaptic(hapticsEnabled, 'light');
    const ok = await testAlarm('Fajr', 10);
    setTestArmed(ok);
    if (ok) setTimeout(() => setTestArmed(false), 15_000);
    else refresh();
  };

  const open = checks.filter((c) => !c.ok);
  const brand = health ? brandLabel(health.manufacturer) : '';
  const lockTip = !!health && brandKillsFromRecents(health.manufacturer);

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.overlay} onPress={onClose}>
        <SlideUp
          style={[styles.sheet, { paddingBottom: Math.max(20, insets.bottom + 12) }]}
        >
          <View style={styles.grabber} />
          <View style={styles.header}>
            <View style={styles.headIcon}><ShieldCheck size={18} color={colors.primary} /></View>
            <Text style={styles.title}>{t('rel.title')}</Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('rel.close')}>
              <X size={20} color={colors.textMuted} />
            </Pressable>
          </View>
          <Text style={styles.sub}>
            {brand ? t('rel.subBrand', { brand }) : t('rel.sub')}
          </Text>

          {loaded && (
            <View style={[styles.summary, open.length ? styles.summaryWarn : styles.summaryOk]}>
              {open.length
                ? <CircleAlert size={14} color={open.some((c) => c.required) ? colors.error : amberOf(colors, isDark)} />
                : <Check size={14} color={colors.success} strokeWidth={3} />}
              <Text
                style={[
                  styles.summaryText,
                  { color: open.length ? (open.some((c) => c.required) ? colors.error : amberOf(colors, isDark)) : colors.success },
                ]}
              >
                {open.length ? t('rel.issues', { n: open.length }) : t('rel.allSet')}
              </Text>
            </View>
          )}

          <ScrollView style={styles.body} bounces={false} showsVerticalScrollIndicator={false}>
            {checks.map((c) => (
              <CheckRow
                key={c.id}
                check={c}
                styles={styles}
                colors={colors}
                isDark={isDark}
                onFix={() => fix(c)}
                onConfirm={c.id === 'autostart' && !c.ok ? confirmAutostart : undefined}
              />
            ))}

            <View style={styles.tips}>
              {lockTip && <Tip styles={styles} colors={colors} text={t('rel.tipLock')} />}
              <Tip styles={styles} colors={colors} text={t('rel.tipRecents')} />
            </View>
          </ScrollView>

          <View style={styles.footer}>
            <Pressable style={styles.secondary} onPress={test} accessibilityRole="button">
              <BellRing size={15} color={colors.primary} />
              <Text style={styles.secondaryText} numberOfLines={1}>
                {testArmed ? t('rel.testArmed') : t('rel.test')}
              </Text>
            </Pressable>
            <Pressable style={styles.primary} onPress={onClose} accessibilityRole="button">
              <Text style={styles.primaryText}>{open.length ? t('rel.later') : t('rel.close')}</Text>
            </Pressable>
          </View>
        </SlideUp>
      </Pressable>
    </Modal>
  );
}

function amberOf(colors: AppColors, isDark: boolean) {
  return isDark ? colors.accent : colors.accentDark;
}

function CheckRow({ check, styles, colors, isDark, onFix, onConfirm }: {
  check: HealthCheck;
  styles: ReturnType<typeof makeStyles>;
  colors: AppColors;
  isDark: boolean;
  onFix: () => void;
  onConfirm?: () => void;
}) {
  const { t } = useTheme();
  const tone = check.ok ? colors.success : check.required ? colors.error : amberOf(colors, isDark);

  return (
    <View style={[styles.row, !check.ok && { borderColor: `${tone}66` }]}>
      <View style={[styles.status, { backgroundColor: `${tone}22` }]}>
        {check.ok
          ? <Check size={14} color={tone} strokeWidth={3} />
          : check.required
            ? <TriangleAlert size={14} color={tone} />
            : <CircleAlert size={14} color={tone} />}
      </View>
      <View style={styles.rowText}>
        <View style={styles.rowHead}>
          <Text style={styles.rowTitle}>{t(check.title)}</Text>
          {!check.ok && (
            <Text style={[styles.tag, { color: tone, borderColor: `${tone}66` }]}>
              {check.required ? t('rel.required') : t('rel.recommended')}
            </Text>
          )}
        </View>
        <Text style={styles.rowBody}>{t(check.body)}</Text>
        {onConfirm && (
          <Pressable onPress={onConfirm} hitSlop={6} style={styles.confirm} accessibilityRole="button">
            <Text style={styles.confirmText}>{t('rel.autostartDone')}</Text>
          </Pressable>
        )}
      </View>
      {check.ok ? (
        <Text style={[styles.okText, { color: colors.success }]}>{t('rel.ok')}</Text>
      ) : (
        <Pressable
          style={[styles.fixBtn, check.required && styles.fixBtnRequired]}
          onPress={onFix}
          accessibilityRole="button"
          accessibilityLabel={`${t(check.title)}: ${check.id === 'notif' || check.id === 'exact' ? t('rel.allow') : t('rel.open')}`}
        >
          <Text style={[styles.fixText, check.required && styles.fixTextRequired]}>
            {check.id === 'notif' || check.id === 'exact' ? t('rel.allow') : t('rel.open')}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

function Tip({ styles, colors, text }: {
  styles: ReturnType<typeof makeStyles>; colors: AppColors; text: string;
}) {
  return (
    <View style={styles.tip}>
      <Lightbulb size={14} color={colors.textMuted} />
      <Text style={styles.tipText}>{text}</Text>
    </View>
  );
}

function makeStyles(colors: AppColors, isDark: boolean) {
  const amber = amberOf(colors, isDark);
  return StyleSheet.create({
    overlay: { flex: 1, backgroundColor: '#00000066', justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: colors.card,
      borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl,
      paddingHorizontal: 20, paddingTop: 10, maxHeight: '92%', ...SHADOW.strong,
    },
    grabber: {
      alignSelf: 'center', width: 38, height: 4, borderRadius: 2,
      backgroundColor: colors.cardBorder, marginBottom: 12,
    },
    header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    headIcon: {
      width: 36, height: 36, borderRadius: 18, backgroundColor: colors.primaryBg,
      alignItems: 'center', justifyContent: 'center',
    },
    title: { flex: 1, color: colors.text, fontSize: 17, fontWeight: '800' },
    sub: { color: colors.textSub, fontSize: 13, lineHeight: 19, marginTop: 10 },

    summary: {
      flexDirection: 'row', alignItems: 'center', gap: 7, alignSelf: 'flex-start',
      borderRadius: RADIUS.full, paddingHorizontal: 12, paddingVertical: 6, marginTop: 12,
    },
    summaryOk: { backgroundColor: `${colors.success}1A` },
    summaryWarn: { backgroundColor: `${amber}1A` },
    summaryText: { fontSize: 12.5, fontWeight: '800' },

    body: { flexGrow: 0, marginTop: 12 },
    row: {
      flexDirection: 'row', alignItems: 'flex-start', gap: 12,
      backgroundColor: colors.surface, borderRadius: RADIUS.lg,
      borderWidth: 1, borderColor: colors.cardBorder,
      padding: 14, marginBottom: 8,
    },
    status: {
      width: 26, height: 26, borderRadius: 13, marginTop: 1,
      alignItems: 'center', justifyContent: 'center',
    },
    rowText: { flex: 1, minWidth: 0 },
    rowHead: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
    rowTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
    tag: {
      fontSize: 10, fontWeight: '800', borderWidth: 1, borderRadius: RADIUS.full,
      paddingHorizontal: 7, paddingVertical: 1, overflow: 'hidden',
    },
    rowBody: { color: colors.textMuted, fontSize: 12, lineHeight: 17, marginTop: 3 },
    confirm: { alignSelf: 'flex-start', marginTop: 8 },
    confirmText: { color: colors.primary, fontSize: 12.5, fontWeight: '800' },
    okText: { fontSize: 12.5, fontWeight: '800', marginTop: 4 },
    fixBtn: {
      borderRadius: RADIUS.full, borderWidth: 1.5, borderColor: colors.primary,
      paddingHorizontal: 14, paddingVertical: 6,
    },
    fixBtnRequired: { backgroundColor: colors.primary },
    fixText: { color: colors.primary, fontSize: 12.5, fontWeight: '800' },
    fixTextRequired: { color: colors.onPrimary },

    tips: { gap: 8, marginTop: 6, marginBottom: 4 },
    tip: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', paddingHorizontal: 2 },
    tipText: { flex: 1, color: colors.textMuted, fontSize: 11.5, lineHeight: 16 },

    footer: { flexDirection: 'row', gap: 10, marginTop: 14 },
    secondary: {
      flex: 1.3, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7,
      borderRadius: RADIUS.md, borderWidth: 1.5, borderColor: colors.primary,
      paddingVertical: 13, paddingHorizontal: 10,
    },
    secondaryText: { color: colors.primary, fontSize: 13.5, fontWeight: '800', flexShrink: 1 },
    primary: {
      flex: 1, alignItems: 'center', justifyContent: 'center',
      backgroundColor: colors.primary, borderRadius: RADIUS.md,
      paddingVertical: 13, ...DEPTH.button,
    },
    primaryText: { color: colors.onPrimary, fontSize: 15, fontWeight: '800' },
  });
}
