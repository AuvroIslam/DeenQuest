// ── Alarms for one prayer (or Tahajjud) ──────────────────────────────
//
// Two modes in one sheet, the way a clock app works:
//
//   list — the alarms already set, each with its time today. Tap one to move
//          it, ✕ to remove it (with Undo), "Add alarm" for another. As many
//          as the user wants.
//   dial — a round dial spanning the prayer window in 5-minute steps, with
//          −/+ buttons for exact taps. The user's other alarms show as dots.
//
// Every add / move / remove is saved immediately, so there is no "did that
// save?" moment and closing the sheet never loses anything.

import {
  AlarmClock, BellOff, Minus, Moon, Plus, TriangleAlert, X,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SlideUp } from './SlideUp';
import {
  AppState, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View,
} from 'react-native';

/** iOS names the permission differently (Settings → DeenQuest → Alarms). */
const IOS = Platform.OS === 'ios';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../context/ThemeContext';
import { triggerHaptic } from '../lib/haptics';
import { formatDuration } from '../lib/i18n';
import type { PrayerAlarm } from '../lib/prayer-storage';
import {
  alarmTicksFor, canScheduleExactAlarms, describeAlarm, nearestTick,
  openExactAlarmSettings, resolveAlarmTime, sameAlarm, testAlarm,
} from '../lib/salah-reminders';
import type { AlarmWindow } from '../services/prayer-api';
import { DEPTH, RADIUS, SHADOW, type AppColors } from '../theme';
import AlarmDial from './AlarmDial';

function to12h(d: Date | number): string {
  const date = d instanceof Date ? d : new Date(d);
  let h = date.getHours();
  const m = date.getMinutes();
  const p = h >= 12 ? 'PM' : 'AM';
  h = h % 12 === 0 ? 12 : h % 12;
  return `${h}:${String(m).padStart(2, '0')} ${p}`;
}

interface Props {
  window: AlarmWindow;
  /** The alarms already set for this prayer. */
  current: PrayerAlarm[];
  onClose: () => void;
  /** Persist the full new list; empty turns this prayer's alarms off. */
  onSave: (alarms: PrayerAlarm[]) => void;
}

type Mode =
  | { kind: 'list' }
  /** `editing` null means a new alarm. */
  | { kind: 'dial'; editing: PrayerAlarm | null };

export default function PrayerAlarmSheet({ window: w, current, onClose, onSave }: Props) {
  const { colors, hapticsEnabled, isDark, t, pn, lang } = useTheme();
  const styles = useMemo(() => makeStyles(colors, isDark), [colors, isDark]);
  // A sheet sits against the bottom edge, which is exactly where the gesture
  // bar or the three-button nav lives — without this the last control is under
  // the system bar and unreachable.
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const dialSize = Math.min(260, width - 72);
  const { name, start, end } = w;
  const isTahajjud = name === 'Tahajjud';

  const ticks = useMemo(() => alarmTicksFor(w), [w]);
  const usable = ticks.length > 0;

  const describe = useCallback((a: PrayerAlarm) => {
    const d = describeAlarm(name, a);
    return t(d.labelKey, {
      d: formatDuration(lang, d.minutes),
      name: pn(name),
      end: d.endKey ? t(d.endKey, { name: pn(name) }) : '',
    });
  }, [name, t, pn, lang]);

  // Resolved through the scheduler's own helper, so the time on screen is the
  // time that will ring.
  const rows = useMemo(
    () => current
      .map((a) => ({ alarm: a, ...resolveAlarmTime(w, a), label: describe(a) }))
      .sort((x, y) => x.at - y.at),
    [current, w, describe],
  );

  const [mode, setMode] = useState<Mode>({ kind: 'list' });
  const [dialIndex, setDialIndex] = useState(0);
  const [clash, setClash] = useState(false);

  // ── exact-alarm permission ────────────────────────────────────────
  // An alarm without it does not ring, so it gates adding one. Null while the
  // first check is in flight, which keeps the button from flickering.
  const [exactAllowed, setExactAllowed] = useState<boolean | null>(null);
  const recheck = useCallback(() => {
    canScheduleExactAlarms().then(setExactAllowed).catch(() => setExactAllowed(true));
  }, []);
  useEffect(() => { recheck(); }, [recheck]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') recheck();
    });
    return () => sub.remove();
  }, [recheck]);

  // ── undo for a removal ────────────────────────────────────────────
  const [undo, setUndo] = useState<PrayerAlarm | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (undoTimer.current) clearTimeout(undoTimer.current); }, []);

  // ── actions ───────────────────────────────────────────────────────

  const openDial = (editing: PrayerAlarm | null) => {
    if (!usable) return;
    triggerHaptic(hapticsEnabled, 'light');
    let i: number;
    if (editing) {
      i = nearestTick(ticks, w, editing);
    } else {
      // A sensible first position: 15 min into the window (Tahajjud: as the
      // last third begins), moved on to the first free step if taken.
      const base = nearestTick(ticks, w, { anchor: 'start', minutes: isTahajjud ? 0 : 15 });
      const free = ticks.findIndex((tk, k) => k >= base && !current.some((a) => sameAlarm(a, tk.alarm)));
      i = free >= 0 ? free : base;
    }
    setDialIndex(i);
    setClash(false);
    setUndo(null);
    setMode({ kind: 'dial', editing });
  };

  const commit = () => {
    if (mode.kind !== 'dial') return;
    const alarm = ticks[dialIndex].alarm;
    const { editing } = mode;
    if (editing && sameAlarm(editing, alarm)) { setMode({ kind: 'list' }); return; }
    if (current.some((a) => sameAlarm(a, alarm) && !sameAlarm(a, editing ?? undefined))) {
      triggerHaptic(hapticsEnabled, 'error');
      setClash(true);
      return;
    }
    triggerHaptic(hapticsEnabled, 'success');
    onSave(editing ? current.map((a) => (sameAlarm(a, editing) ? alarm : a)) : [...current, alarm]);
    setMode({ kind: 'list' });
  };

  const remove = (alarm: PrayerAlarm) => {
    triggerHaptic(hapticsEnabled, 'medium');
    onSave(current.filter((a) => !sameAlarm(a, alarm)));
    setMode({ kind: 'list' });
    setUndo(alarm);
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setUndo(null), 5000);
  };

  const restore = () => {
    if (!undo) return;
    triggerHaptic(hapticsEnabled, 'light');
    if (!current.some((a) => sameAlarm(a, undo))) onSave([...current, undo]);
    setUndo(null);
  };

  const step = (by: number) => {
    const next = Math.max(0, Math.min(ticks.length - 1, dialIndex + by));
    if (next !== dialIndex) {
      triggerHaptic(hapticsEnabled, 'tick');
      setDialIndex(next);
      setClash(false);
    }
  };

  const onDial = (i: number) => {
    triggerHaptic(hapticsEnabled, 'tick');
    setDialIndex(i);
    setClash(false);
  };

  // A real alarm, ten seconds out, so a user can lock the phone and hear what
  // prayer time will sound like instead of waiting for the window to come round.
  const [testArmed, setTestArmed] = useState(false);
  const test = async () => {
    triggerHaptic(hapticsEnabled, 'light');
    const exact = await testAlarm(name, 10);
    if (!exact) recheck();
    setTestArmed(exact);
    if (exact) setTimeout(() => setTestArmed(false), 15_000);
  };

  // Android back steps out of the dial before it closes the sheet.
  const back = () => (mode.kind === 'dial' ? setMode({ kind: 'list' }) : onClose());

  const HeadIcon = isTahajjud ? Moon : AlarmClock;
  const title = mode.kind === 'dial'
    ? t(mode.editing ? 'pa.editTitle' : 'pa.newTitle', { name: pn(name) })
    : t('pa.title', { name: pn(name) });

  const tick = ticks[Math.min(dialIndex, ticks.length - 1)];
  const others = mode.kind === 'dial'
    ? current.filter((a) => !sameAlarm(a, mode.editing ?? undefined)).map((a) => nearestTick(ticks, w, a))
    : [];

  return (
    <Modal transparent animationType="none" onRequestClose={back} statusBarTranslucent>
      <Pressable style={styles.overlay} onPress={onClose}>
        <SlideUp
          style={[styles.sheet, { paddingBottom: Math.max(20, insets.bottom + 12) }]}
        >
          <View style={styles.grabber} />
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.headIcon}><HeadIcon size={17} color={colors.primary} /></View>
              <View style={{ flexShrink: 1 }}>
                <Text style={styles.title}>{title}</Text>
                <Text style={styles.window}>
                  {t(isTahajjud ? 'pa.tahajjudWindow' : 'pa.window', { from: to12h(start), to: to12h(end) })}
                </Text>
              </View>
            </View>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('common.cancel')}>
              <X size={20} color={colors.textMuted} />
            </Pressable>
          </View>

          {!usable ? (
            <Text style={styles.unavailable}>{t('pa.tooShort')}</Text>
          ) : mode.kind === 'list' ? (
            <>
              <ScrollView bounces={false} showsVerticalScrollIndicator={false} style={styles.body}>
                {isTahajjud && <Text style={styles.intro}>{t('pa.tahajjudIntro')}</Text>}

                {rows.length > 0 ? (
                  <>
                    <Text style={styles.section}>{t('pa.yours')}</Text>
                    <View style={styles.list}>
                      {rows.map((row, i) => (
                        <Pressable
                          key={`${row.alarm.anchor}:${row.alarm.minutes}`}
                          onPress={() => openDial(row.alarm)}
                          style={({ pressed }) => [styles.row, i > 0 && styles.rowDivider, pressed && styles.rowPressed]}
                          accessibilityRole="button"
                          accessibilityLabel={t('pa.editA11y', { time: to12h(row.at), label: row.label })}
                        >
                          <View style={styles.rowIcon}><AlarmClock size={15} color={colors.primary} /></View>
                          <View style={styles.rowText}>
                            <Text style={styles.rowTime}>{to12h(row.at)}</Text>
                            <Text style={styles.rowLabel} numberOfLines={2}>
                              {row.clamped ? t('pa.midWindow', { name: pn(name) }) : row.label}
                            </Text>
                          </View>
                          <Pressable
                            onPress={() => remove(row.alarm)}
                            hitSlop={8}
                            style={({ pressed }) => [styles.removeBtn, pressed && styles.rowPressed]}
                            accessibilityRole="button"
                            accessibilityLabel={t('pa.removeA11y', { time: to12h(row.at) })}
                          >
                            <X size={16} color={colors.textMuted} />
                          </Pressable>
                        </Pressable>
                      ))}
                    </View>
                    {/* Amber, because "this time is not fixed" is the one thing
                        about the alarm a user can be surprised by later. */}
                    <Text style={styles.dynamic}>{t('pa.dynamic', { name: pn(name) })}</Text>
                  </>
                ) : (
                  <View style={styles.empty}>
                    <BellOff size={22} color={colors.textMuted} />
                    <Text style={styles.emptyText}>{t('pa.none')}</Text>
                  </View>
                )}
              </ScrollView>

              {undo && (
                <View style={styles.undoBar}>
                  <Text style={styles.undoText}>{t('pa.removed')}</Text>
                  <Pressable onPress={restore} hitSlop={8} accessibilityRole="button">
                    <Text style={styles.undoAction}>{t('pa.undo')}</Text>
                  </Pressable>
                </View>
              )}

              {exactAllowed === false ? (
                <View style={styles.permission}>
                  <View style={styles.permissionHead}>
                    <TriangleAlert size={15} color={colors.error} />
                    <Text style={styles.permissionTitle}>{t(IOS ? 'pa.blockedTitleIos' : 'pa.blockedTitle')}</Text>
                  </View>
                  <Text style={styles.permissionBody}>{t(IOS ? 'pa.blockedBodyIos' : 'pa.blockedBody')}</Text>
                  <Pressable
                    style={[styles.cta, styles.permissionCta]}
                    onPress={() => { triggerHaptic(hapticsEnabled, 'light'); openExactAlarmSettings(); }}
                  >
                    <AlarmClock size={16} color="#fff" />
                    <Text style={styles.ctaText}>{t(IOS ? 'pa.allowIos' : 'pa.allow')}</Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable
                  style={[styles.cta, exactAllowed === null && styles.ctaWaiting]}
                  onPress={() => openDial(null)}
                  disabled={exactAllowed === null}
                  accessibilityRole="button"
                >
                  <Plus size={17} color="#fff" strokeWidth={3} />
                  <Text style={styles.ctaText}>{rows.length ? t('pa.addAnother') : t('pa.add')}</Text>
                </Pressable>
              )}

              {exactAllowed && rows.length > 0 && (
                <Pressable style={styles.linkBtn} onPress={test} hitSlop={6} accessibilityRole="button">
                  <Text style={styles.linkText}>{testArmed ? t('pa.testArmed') : t('pa.test')}</Text>
                </Pressable>
              )}
            </>
          ) : (
            <>
              <View style={styles.dialWrap}>
                <AlarmDial
                  count={ticks.length}
                  index={dialIndex}
                  onChange={onDial}
                  markers={others}
                  size={dialSize}
                  colors={colors}
                  startLabel={to12h(start)}
                  endLabel={to12h(end)}
                  accessibilityLabel={t('pa.dialA11y', { name: pn(name) })}
                  accessibilityValue={`${to12h(tick.at)}, ${describe(tick.alarm)}`}
                >
                  <Text style={styles.dialTime}>{to12h(tick.at)}</Text>
                  <Text style={styles.dialLabel} numberOfLines={3}>{describe(tick.alarm)}</Text>
                </AlarmDial>
              </View>

              <View style={styles.stepper}>
                <Pressable
                  style={({ pressed }) => [styles.stepBtn, dialIndex === 0 && styles.stepOff, pressed && styles.rowPressed]}
                  onPress={() => step(-1)}
                  disabled={dialIndex === 0}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={t('pa.earlier')}
                >
                  <Minus size={18} color={colors.primary} strokeWidth={3} />
                </Pressable>
                <Text style={styles.stepHint}>{t('pa.dialHint')}</Text>
                <Pressable
                  style={({ pressed }) => [styles.stepBtn, dialIndex === ticks.length - 1 && styles.stepOff, pressed && styles.rowPressed]}
                  onPress={() => step(1)}
                  disabled={dialIndex === ticks.length - 1}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={t('pa.later')}
                >
                  <Plus size={18} color={colors.primary} strokeWidth={3} />
                </Pressable>
              </View>

              {clash && <Text style={styles.clash}>{t('pa.exists')}</Text>}

              <Pressable style={styles.cta} onPress={commit} accessibilityRole="button">
                <AlarmClock size={16} color="#fff" />
                <Text style={styles.ctaText}>{mode.editing ? t('pa.update') : t('pa.add')}</Text>
              </Pressable>

              <View style={styles.dialFoot}>
                <Pressable onPress={() => setMode({ kind: 'list' })} hitSlop={8} style={styles.linkBtn} accessibilityRole="button">
                  <Text style={styles.mutedLink}>{t('common.cancel')}</Text>
                </Pressable>
                {mode.editing && (
                  <Pressable
                    onPress={() => remove(mode.editing!)}
                    hitSlop={8}
                    style={styles.linkBtn}
                    accessibilityRole="button"
                  >
                    <Text style={styles.removeLink}>{t('pa.remove')}</Text>
                  </Pressable>
                )}
              </View>
            </>
          )}
        </SlideUp>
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
      paddingHorizontal: 20, paddingTop: 10, maxHeight: '92%', ...SHADOW.strong,
    },
    grabber: {
      alignSelf: 'center', width: 38, height: 4, borderRadius: 2,
      backgroundColor: colors.cardBorder, marginBottom: 12,
    },
    header: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
    headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 },
    headIcon: {
      width: 36, height: 36, borderRadius: 18, backgroundColor: colors.primaryBg,
      alignItems: 'center', justifyContent: 'center',
    },
    title: { color: colors.text, fontSize: 17, fontWeight: '800' },
    window: { color: colors.textMuted, fontSize: 12.5, marginTop: 1 },

    body: { flexGrow: 0, marginTop: 14 },
    intro: { color: colors.textSub, fontSize: 13, lineHeight: 19, marginBottom: 12 },
    section: {
      color: colors.textMuted, fontSize: 11, fontWeight: '800', letterSpacing: 0.6,
      textTransform: 'uppercase', marginBottom: 8,
    },

    list: {
      borderRadius: RADIUS.lg, borderWidth: 1, borderColor: colors.cardBorder,
      backgroundColor: colors.surface, overflow: 'hidden',
    },
    row: {
      flexDirection: 'row', alignItems: 'center', gap: 12,
      paddingLeft: 12, paddingRight: 8, paddingVertical: 11, minHeight: 60,
    },
    rowDivider: { borderTopWidth: 1, borderTopColor: colors.cardBorder },
    rowPressed: { opacity: 0.6 },
    rowIcon: {
      width: 32, height: 32, borderRadius: 16, backgroundColor: colors.primaryBg,
      alignItems: 'center', justifyContent: 'center',
    },
    rowText: { flex: 1, minWidth: 0 },
    rowTime: {
      color: colors.text, fontSize: 19, fontWeight: '800',
      fontVariant: ['tabular-nums'], letterSpacing: -0.2,
    },
    rowLabel: { color: colors.textMuted, fontSize: 12, marginTop: 1 },
    removeBtn: {
      width: 36, height: 36, borderRadius: 18,
      alignItems: 'center', justifyContent: 'center',
    },

    empty: { alignItems: 'center', gap: 8, paddingVertical: 22, paddingHorizontal: 16 },
    emptyText: { color: colors.textMuted, fontSize: 13, textAlign: 'center', lineHeight: 19 },

    dynamic: {
      color: amber, fontSize: 11.5, fontWeight: '700',
      textAlign: 'center', marginTop: 10,
    },

    undoBar: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      backgroundColor: colors.text, borderRadius: RADIUS.md,
      paddingHorizontal: 14, paddingVertical: 11, marginTop: 12,
    },
    undoText: { color: colors.card, fontSize: 13, fontWeight: '600' },
    undoAction: { color: colors.primaryLight, fontSize: 13.5, fontWeight: '800' },

    dialWrap: { alignItems: 'center', marginTop: 10 },
    dialTime: {
      color: colors.text, fontSize: 30, fontWeight: '800',
      fontVariant: ['tabular-nums'], letterSpacing: -0.2,
    },
    dialLabel: {
      color: colors.primary, fontSize: 12.5, fontWeight: '700',
      textAlign: 'center', marginTop: 4, lineHeight: 17,
    },
    stepper: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      marginTop: 4, paddingHorizontal: 8,
    },
    stepBtn: {
      width: 44, height: 44, borderRadius: 22,
      borderWidth: 1.5, borderColor: colors.primary, backgroundColor: colors.primaryBg,
      alignItems: 'center', justifyContent: 'center',
    },
    stepOff: { opacity: 0.35 },
    stepHint: { color: colors.textMuted, fontSize: 11.5, fontWeight: '600', flexShrink: 1, textAlign: 'center' },
    clash: { color: amber, fontSize: 12.5, fontWeight: '700', textAlign: 'center', marginTop: 10 },
    dialFoot: { flexDirection: 'row', justifyContent: 'center', gap: 28, marginTop: 2 },

    cta: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
      backgroundColor: colors.primary, borderRadius: RADIUS.md,
      paddingVertical: 14, marginTop: 14, ...DEPTH.button,
    },
    ctaText: { color: colors.onPrimary, fontSize: 15, fontWeight: '800' },
    ctaWaiting: { opacity: 0.5 },
    permission: {
      marginTop: 14, padding: 14,
      borderRadius: RADIUS.md, borderWidth: 1, borderColor: `${colors.error}55`,
      backgroundColor: colors.surface,
    },
    permissionHead: { flexDirection: 'row', alignItems: 'center', gap: 7 },
    permissionTitle: { color: colors.error, fontSize: 13.5, fontWeight: '800', flexShrink: 1 },
    permissionBody: { color: colors.textSub, fontSize: 12, lineHeight: 17, marginTop: 6 },
    permissionCta: { marginTop: 12 },
    linkBtn: { alignSelf: 'center', paddingVertical: 10, marginTop: 2 },
    linkText: { color: colors.primary, fontSize: 13, fontWeight: '700' },
    mutedLink: { color: colors.textMuted, fontSize: 14, fontWeight: '700' },
    removeLink: { color: colors.error, fontSize: 14, fontWeight: '800' },
    unavailable: {
      color: colors.textMuted, fontSize: 13, textAlign: 'center',
      marginTop: 24, marginBottom: 12, lineHeight: 19,
    },
  });
}
