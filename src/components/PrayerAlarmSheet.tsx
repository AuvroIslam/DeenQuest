import Slider from '@react-native-community/slider';
import { AlarmClock, BellOff, TriangleAlert, X } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../context/ThemeContext';
import { triggerHaptic } from '../lib/haptics';
import type { PrayerAlarm } from '../lib/prayer-storage';
import {
  alarmEndFor, alarmOptionsFor, canScheduleExactAlarms,
  openExactAlarmSettings, resolveAlarmTime, sameAlarm,
} from '../lib/salah-reminders';
import type { PrayerWindow } from '../services/prayer-api';
import { DEPTH, RADIUS, SHADOW, type AppColors } from '../theme';

function to12h(d: Date | number): string {
  const date = d instanceof Date ? d : new Date(d);
  let h = date.getHours();
  const m = date.getMinutes();
  const p = h >= 12 ? 'PM' : 'AM';
  h = h % 12 === 0 ? 12 : h % 12;
  return `${h}:${String(m).padStart(2, '0')} ${p}`;
}

interface Props {
  prayer: PrayerWindow;
  /** The alarm already set for this prayer, if any. */
  current: PrayerAlarm | undefined;
  onClose: () => void;
  onChoose: (alarm: PrayerAlarm | null) => void;
}

export default function PrayerAlarmSheet({ prayer, current, onClose, onChoose }: Props) {
  const { colors, hapticsEnabled, isDark, t, pn } = useTheme();
  const styles = useMemo(() => makeStyles(colors, isDark), [colors, isDark]);
  // A sheet sits against the bottom edge, which is exactly where the gesture
  // bar or the three-button nav lives — without this the last control is under
  // the system bar and unreachable.
  const insets = useSafeAreaInsets();
  const { name, start, end } = prayer;

  // The slider's stops. Every one is resolved through the same helper the
  // scheduler uses, so the time on screen is the time that will ring.
  const options = useMemo(
    () => alarmOptionsFor(name).map((o) => ({
      ...o,
      ...resolveAlarmTime(prayer, o),
      label: t(o.labelKey, {
        n: o.minutes,
        name: pn(name),
        end: o.endKey ? t(o.endKey, { name: pn(name) }) : '',
      }),
    })),
    [name, prayer, t, pn],
  );

  // Reopen on the alarm they already have; otherwise the first stop.
  const [index, setIndex] = useState(() => {
    const found = options.findIndex((o) => sameAlarm(current, o));
    return found >= 0 ? found : 0;
  });
  const picked = options[Math.min(index, options.length - 1)];

  // An alarm without the exact-alarm permission does not ring — Android
  // schedules it loosely and refuses the ring service — so the permission is a
  // precondition for setting one, not a footnote. Null while the first check is
  // in flight, which keeps the CTA from flickering into a warning and back.
  const [exactAllowed, setExactAllowed] = useState<boolean | null>(null);

  const recheck = useCallback(() => {
    canScheduleExactAlarms().then(setExactAllowed).catch(() => setExactAllowed(true));
  }, []);

  useEffect(() => { recheck(); }, [recheck]);

  // The grant happens in a system screen, so returning to the app is the only
  // moment we can notice it.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') recheck();
    });
    return () => sub.remove();
  }, [recheck]);

  const grant = () => {
    triggerHaptic(hapticsEnabled, 'light');
    openExactAlarmSettings();
  };

  const save = () => {
    triggerHaptic(hapticsEnabled, 'medium');
    onChoose({ anchor: picked.anchor, minutes: picked.minutes });
  };

  const clear = () => {
    triggerHaptic(hapticsEnabled, 'light');
    onChoose(null);
  };

  const usable = alarmEndFor(prayer).getTime() > start.getTime();

  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.overlay} onPress={onClose}>
        <Pressable
          onPress={() => {}}
          style={[styles.sheet, { paddingBottom: Math.max(24, insets.bottom + 12) }]}
        >
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <AlarmClock size={18} color={colors.primary} />
              <Text style={styles.title}>{t('pa.title', { name: pn(name) })}</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={8}>
              <X size={20} color={colors.textMuted} />
            </Pressable>
          </View>

          <Text style={styles.window}>
            {t('pa.window', { from: to12h(start), to: to12h(end) })}
          </Text>

          {usable ? (
            <>
              {/* The placement leads, the clock time follows: what the user is
                  choosing is "15 min after Asr starts", and the time it works
                  out to today is a consequence they only need to glance at. */}
              <View style={styles.readout}>
                <Text style={styles.readoutLabel}>
                  {picked.clamped ? t('pa.midWindow', { name: pn(name) }) : picked.label}
                </Text>
                <Text style={styles.readoutTime}>{t('pa.today', { time: to12h(picked.at) })}</Text>
              </View>

              {/* One stop per placement, not per minute: the slider slides
                  between the four (five, for Isha) points an alarm is allowed
                  to sit at, so it cannot land somewhere the window will not
                  hold all year. */}
              <Slider
                value={index}
                onValueChange={setIndex}
                onSlidingComplete={() => triggerHaptic(hapticsEnabled, 'tick')}
                minimumValue={0}
                maximumValue={options.length - 1}
                step={1}
                minimumTrackTintColor={colors.primary}
                maximumTrackTintColor={colors.cardBorder}
                thumbTintColor={colors.primary}
                style={styles.slider}
                accessibilityLabel={t('pa.a11y', { name: pn(name) })}
                accessibilityValue={{ text: `${picked.label}, ${to12h(picked.at)}` }}
              />

              {exactAllowed === false ? (
                <View style={styles.permission}>
                  <View style={styles.permissionHead}>
                    <TriangleAlert size={15} color={colors.error} />
                    <Text style={styles.permissionTitle}>{t('pa.blockedTitle')}</Text>
                  </View>
                  <Text style={styles.permissionBody}>{t('pa.blockedBody')}</Text>
                  <Pressable style={[styles.cta, styles.permissionCta]} onPress={grant}>
                    <AlarmClock size={16} color="#fff" />
                    <Text style={styles.ctaText}>{t('pa.allow')}</Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable
                  style={[styles.cta, exactAllowed === null && styles.ctaWaiting]}
                  onPress={save}
                  disabled={exactAllowed === null}
                >
                  <AlarmClock size={16} color="#fff" />
                  <Text style={styles.ctaText}>
                    {current !== undefined ? t('pa.move') : t('pa.set')}
                  </Text>
                </Pressable>
              )}

              {/* Amber, because "this time is not fixed" is the one thing about
                  the alarm a user can be surprised by later. */}
              <Text style={styles.dynamic}>{t('pa.dynamic', { name: pn(name) })}</Text>

              {/* Turning an alarm off stays available either way: a user who
                  revoked the permission still needs a way to clear the alarm. */}
              {current !== undefined && (
                <Pressable style={styles.offBtn} onPress={clear}>
                  <BellOff size={15} color={colors.error} />
                  <Text style={styles.offText}>{t('pa.turnOff', { name: pn(name) })}</Text>
                </Pressable>
              )}
            </>
          ) : (
            <Text style={styles.unavailable}>{t('pa.tooShort')}</Text>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function makeStyles(colors: AppColors, isDark: boolean) {
  // The mid amber reads on a dark card but washes out on a white one, so the
  // light theme takes the deeper shade — same signal, legible either way.
  const amber = isDark ? colors.accent : colors.accentDark;

  return StyleSheet.create({
    overlay: { flex: 1, backgroundColor: '#00000066', justifyContent: 'flex-end' },
    // paddingBottom is applied at the call site, from the safe-area inset.
    sheet: {
      backgroundColor: colors.card,
      borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl,
      padding: 20, ...SHADOW.strong,
    },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    title: { color: colors.text, fontSize: 17, fontWeight: '800' },
    window: { color: colors.textMuted, fontSize: 13, marginTop: 4 },

    readout: { alignItems: 'center', marginTop: 20 },
    readoutLabel: {
      color: colors.primary, fontSize: 21, fontWeight: '800',
      textAlign: 'center', letterSpacing: -0.2,
    },
    readoutTime: {
      color: colors.textMuted, fontSize: 12.5, marginTop: 3,
      fontVariant: ['tabular-nums'],
    },
    slider: { width: '100%', height: 40, marginTop: 8 },
    dynamic: {
      color: amber, fontSize: 11.5, fontWeight: '700',
      textAlign: 'center', marginTop: 10,
    },

    cta: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
      backgroundColor: colors.primary, borderRadius: RADIUS.md,
      paddingVertical: 14, marginTop: 18, ...DEPTH.button,
    },
    ctaText: { color: '#fff', fontSize: 15, fontWeight: '800' },
    ctaWaiting: { opacity: 0.6 },
    permission: {
      marginTop: 18, padding: 14,
      borderRadius: RADIUS.md, borderWidth: 1, borderColor: `${colors.error}55`,
      backgroundColor: colors.surface,
    },
    permissionHead: { flexDirection: 'row', alignItems: 'center', gap: 7 },
    permissionTitle: { color: colors.error, fontSize: 13.5, fontWeight: '800', flexShrink: 1 },
    permissionBody: {
      color: colors.textSub, fontSize: 12, lineHeight: 17, marginTop: 6,
    },
    permissionCta: { marginTop: 12 },
    offBtn: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
      paddingVertical: 12, marginTop: 10,
      borderRadius: RADIUS.md, borderWidth: 1, borderColor: colors.cardBorder,
    },
    offText: { color: colors.error, fontSize: 14, fontWeight: '700' },
    unavailable: {
      color: colors.textMuted, fontSize: 13, textAlign: 'center',
      marginTop: 24, marginBottom: 12, lineHeight: 19,
    },
  });
}
