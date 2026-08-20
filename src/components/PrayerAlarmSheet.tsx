import { AlarmClock, BellOff, Check, X } from 'lucide-react-native';
import React, { useMemo } from 'react';
import { Linking, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { triggerHaptic } from '../lib/haptics';
import { alarmTimeFor } from '../lib/notifications';
import { ALARM_RULES, type AlarmRule } from '../lib/prayer-storage';
import type { PrayerName } from '../services/prayer-api';
import { DEPTH, RADIUS, SHADOW, type AppColors } from '../theme';

function to12h(d: Date): string {
  let h = d.getHours();
  const m = d.getMinutes();
  const p = h >= 12 ? 'PM' : 'AM';
  h = h % 12 === 0 ? 12 : h % 12;
  return `${h}:${String(m).padStart(2, '0')} ${p}`;
}

interface Props {
  name: PrayerName;
  start: Date;
  end: Date;
  current: AlarmRule | undefined;
  onClose: () => void;
  onChoose: (rule: AlarmRule | null) => void;
}

export default function PrayerAlarmSheet({ name, start, end, current, onClose, onChoose }: Props) {
  const { colors, hapticsEnabled } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const pick = (rule: AlarmRule | null) => {
    triggerHaptic(hapticsEnabled, 'light');
    onChoose(rule);
  };

  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.overlay} onPress={onClose}>
        <Pressable onPress={() => {}} style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <AlarmClock size={18} color={colors.primary} />
              <Text style={styles.title}>Alarm for {name}</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={8}>
              <X size={20} color={colors.textMuted} />
            </Pressable>
          </View>

          <Text style={styles.window}>Today {to12h(start)} – {to12h(end)}</Text>

          {ALARM_RULES.map((r) => {
            const at = alarmTimeFor(r.id, start, end);
            const valid = at > start && at < end;
            const active = current === r.id;
            return (
              <Pressable
                key={r.id}
                disabled={!valid}
                onPress={() => pick(active ? null : r.id)}
                style={[styles.option, active && styles.optionActive, !valid && styles.optionDisabled]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.optionLabel, active && styles.optionLabelActive]}>{r.label}</Text>
                  <Text style={styles.optionHint}>
                    {valid ? `${to12h(at)} today · ${r.hint}` : 'Window is too short for this'}
                  </Text>
                </View>
                {active && <Check size={18} color={colors.primary} />}
              </Pressable>
            );
          })}

          {current && (
            <Pressable style={styles.offBtn} onPress={() => pick(null)}>
              <BellOff size={15} color={colors.error} />
              <Text style={styles.offText}>Turn off {name} alarm</Text>
            </Pressable>
          )}

          <Text style={styles.footnote}>
            The alarm follows the prayer times — it shifts automatically as they change.
          </Text>

          {Platform.OS === 'android' && (
            <Pressable onPress={() => Linking.openSettings()} hitSlop={6}>
              <Text style={styles.exactHint}>
                Arriving a few minutes late? Turn on “Alarms &amp; reminders” in app settings →
              </Text>
            </Pressable>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function makeStyles(colors: AppColors) {
  return StyleSheet.create({
    overlay: { flex: 1, backgroundColor: '#00000066', justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: colors.card,
      borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl,
      padding: 20, paddingBottom: 28, ...SHADOW.strong,
    },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    title: { color: colors.text, fontSize: 17, fontWeight: '800' },
    window: { color: colors.textMuted, fontSize: 13, marginTop: 4, marginBottom: 14 },
    option: {
      flexDirection: 'row', alignItems: 'center', gap: 10,
      borderWidth: 1, borderColor: colors.cardBorder, borderRadius: RADIUS.md,
      padding: 14, marginBottom: 10,
    },
    optionActive: { borderColor: colors.primary, backgroundColor: colors.primaryBg },
    optionDisabled: { opacity: 0.45 },
    optionLabel: { color: colors.text, fontSize: 15, fontWeight: '700' },
    optionLabelActive: { color: colors.primary },
    optionHint: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
    offBtn: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
      paddingVertical: 12, marginTop: 2, ...DEPTH.button,
      borderRadius: RADIUS.md, borderWidth: 1, borderColor: colors.cardBorder,
    },
    offText: { color: colors.error, fontSize: 14, fontWeight: '700' },
    footnote: { color: colors.textMuted, fontSize: 11, textAlign: 'center', marginTop: 14 },
    exactHint: {
      color: colors.primary, fontSize: 11, textAlign: 'center',
      marginTop: 8, textDecorationLine: 'underline',
    },
  });
}
