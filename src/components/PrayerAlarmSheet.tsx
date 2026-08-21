import Slider from '@react-native-community/slider';
import { AlarmClock, BellOff, X } from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { triggerHaptic } from '../lib/haptics';
import type { PrayerName } from '../services/prayer-api';
import { DEPTH, RADIUS, SHADOW, type AppColors } from '../theme';

/** Alarms are picked in 5-minute steps — nobody needs one at 4:13. */
const SNAP_MIN = 5;
const SNAP_MS = SNAP_MIN * 60_000;

function to12h(d: Date): string {
  let h = d.getHours();
  const m = d.getMinutes();
  const p = h >= 12 ? 'PM' : 'AM';
  h = h % 12 === 0 ? 12 : h % 12;
  return `${h}:${String(m).padStart(2, '0')} ${p}`;
}

function formatOffset(mins: number): string {
  if (mins <= 0) return 'right as it starts';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const span = h > 0 ? (m > 0 ? `${h}h ${m}m` : `${h}h`) : `${m} min`;
  return `${span} into the window`;
}

interface Props {
  name: PrayerName;
  start: Date;
  end: Date;
  /** Existing alarm as minutes after this prayer's start, if any. */
  current: number | undefined;
  onClose: () => void;
  onChoose: (offsetMinutes: number | null) => void;
}

export default function PrayerAlarmSheet({ name, start, end, current, onClose, onChoose }: Props) {
  const { colors, hapticsEnabled } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  // Snap the selectable range to whole 5-minute clock times inside the window,
  // so the slider lands on 4:15 rather than 4:12 plus whatever the drag was.
  const { firstMs, slotCount } = useMemo(() => {
    const f = Math.ceil(start.getTime() / SNAP_MS) * SNAP_MS;
    const l = Math.floor(end.getTime() / SNAP_MS) * SNAP_MS;
    return { firstMs: f, slotCount: Math.max(0, Math.round((l - f) / SNAP_MS)) };
  }, [start, end]);

  const [slot, setSlot] = useState(() => {
    // Reopen on the alarm they already have; otherwise a quarter hour in.
    const preferredMs =
      current !== undefined
        ? start.getTime() + current * 60_000
        : start.getTime() + 15 * 60_000;
    const s = Math.round((preferredMs - firstMs) / SNAP_MS);
    return Math.min(Math.max(s, 0), slotCount);
  });

  const at = new Date(firstMs + slot * SNAP_MS);
  const offsetMin = Math.round((at.getTime() - start.getTime()) / 60_000);
  const usable = slotCount > 0;

  const save = () => {
    triggerHaptic(hapticsEnabled, 'medium');
    onChoose(offsetMin);
  };

  const clear = () => {
    triggerHaptic(hapticsEnabled, 'light');
    onChoose(null);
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

          <Text style={styles.window}>Window today {to12h(start)} – {to12h(end)}</Text>

          {usable ? (
            <>
              <View style={styles.readout}>
                <Text style={styles.readoutTime}>{to12h(at)}</Text>
                <Text style={styles.readoutOffset}>{formatOffset(offsetMin)}</Text>
              </View>

              <Slider
                value={slot}
                onValueChange={setSlot}
                onSlidingComplete={() => triggerHaptic(hapticsEnabled, 'tick')}
                minimumValue={0}
                maximumValue={slotCount}
                step={1}
                minimumTrackTintColor={colors.primary}
                maximumTrackTintColor={colors.cardBorder}
                thumbTintColor={colors.primary}
                style={styles.slider}
                accessibilityLabel={`Alarm time for ${name}`}
                accessibilityValue={{ text: to12h(at) }}
              />

              <View style={styles.scaleRow}>
                <Text style={styles.scaleLabel}>{to12h(new Date(firstMs))}</Text>
                <Text style={styles.scaleLabel}>
                  {to12h(new Date(firstMs + slotCount * SNAP_MS))}
                </Text>
              </View>

              <Pressable style={styles.cta} onPress={save}>
                <AlarmClock size={16} color="#fff" />
                <Text style={styles.ctaText}>
                  {current !== undefined ? `Move alarm to ${to12h(at)}` : `Set alarm for ${to12h(at)}`}
                </Text>
              </Pressable>

              {current !== undefined && (
                <Pressable style={styles.offBtn} onPress={clear}>
                  <BellOff size={15} color={colors.error} />
                  <Text style={styles.offText}>Turn off {name} alarm</Text>
                </Pressable>
              )}

              <Text style={styles.footnote}>
                Rings every day until you turn it off, and follows {name} as the prayer
                times shift through the year.
              </Text>
            </>
          ) : (
            <Text style={styles.unavailable}>
              This window is too short to place an alarm in.
            </Text>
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
    window: { color: colors.textMuted, fontSize: 13, marginTop: 4 },
    readout: { alignItems: 'center', marginTop: 18 },
    readoutTime: { color: colors.primary, fontSize: 38, fontWeight: '800', letterSpacing: -0.5 },
    readoutOffset: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
    slider: { width: '100%', height: 40, marginTop: 10 },
    scaleRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: -4 },
    scaleLabel: { color: colors.textMuted, fontSize: 11 },
    cta: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
      backgroundColor: colors.primary, borderRadius: RADIUS.md,
      paddingVertical: 14, marginTop: 18, ...DEPTH.button,
    },
    ctaText: { color: '#fff', fontSize: 15, fontWeight: '800' },
    offBtn: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
      paddingVertical: 12, marginTop: 10,
      borderRadius: RADIUS.md, borderWidth: 1, borderColor: colors.cardBorder,
    },
    offText: { color: colors.error, fontSize: 14, fontWeight: '700' },
    footnote: {
      color: colors.textMuted, fontSize: 11, textAlign: 'center',
      marginTop: 14, lineHeight: 15,
    },
    unavailable: {
      color: colors.textMuted, fontSize: 13, textAlign: 'center',
      marginTop: 24, marginBottom: 12, lineHeight: 19,
    },
  });
}
