import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import {
  AlarmClock, Check, ChevronRight, Clock, MapPin, Navigation, Search, Settings, X,
} from 'lucide-react-native';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Modal, Pressable, RefreshControl,
  ScrollView, StyleSheet, Switch, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import PrayerAlarmSheet from '../components/PrayerAlarmSheet';
import SalahAlarmStatus from '../components/SalahAlarmStatus';
import { useTheme } from '../context/ThemeContext';
import { geocodeCity, getDeviceLocation } from '../lib/location';
import {
  DEFAULT_SETTINGS, getPrayerLocation, getPrayerSettings, PrayerSettings,
  setPrayerLocation, setPrayerSettings,
} from '../lib/prayer-storage';
import { syncPrayerData } from '../lib/prayer-sync';
import { resolveAlarmTime } from '../lib/salah-reminders';
import {
  buildPrayerWindows, CALC_METHODS, formatRemaining, getActivePrayer, getNextPrayer,
  MADHABS, makruhForPrayer, PrayerWindow, RawTimings, to12h,
} from '../services/prayer-api';
import { DEPTH, RADIUS, SHADOW, type AppColors } from '../theme';

function dateTo12h(d: Date): string {
  let h = d.getHours();
  const m = d.getMinutes();
  const p = h >= 12 ? 'PM' : 'AM';
  h = h % 12 === 0 ? 12 : h % 12;
  return `${h}:${String(m).padStart(2, '0')} ${p}`;
}

function hms(ms: number): string {
  if (ms <= 0) return '00:00:00';
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

export default function SalahScreen() {
  const { colors, t, pn, lang } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const [raw, setRaw] = useState<RawTimings | null>(null);
  const [hasLocation, setHasLocation] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(new Date());
  const [settings, setSettings] = useState<PrayerSettings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [alarmFor, setAlarmForPrayer] = useState<PrayerWindow | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async (force = false) => {
    const loc = await getPrayerLocation();
    setHasLocation(!!loc);
    setSettings(await getPrayerSettings());
    if (!loc) { setLoading(false); return; }
    const data = await syncPrayerData(force);
    setRaw(data);
    setLoading(false);
  }, []);

  useFocusEffect(useCallback(() => {
    load(false);
    tickRef.current = setInterval(() => setNow(new Date()), 1000);
    return () => { if (tickRef.current) clearInterval(tickRef.current); };
  }, [load]));

  const onRefresh = async () => {
    setRefreshing(true);
    await load(true);
    setRefreshing(false);
  };

  const applyLocation = async (resolve: () => Promise<{ latitude: number; longitude: number; label: string } | null>) => {
    setLoading(true);
    const loc = await resolve();
    if (!loc) { setLoading(false); return false; }
    await setPrayerLocation(loc);
    setHasLocation(true);
    const data = await syncPrayerData(true);
    setRaw(data);
    setLoading(false);
    return true;
  };

  const saveSettings = async (next: PrayerSettings) => {
    setSettings(next);
    await setPrayerSettings(next);
    // Method/madhab change the times; notifications/mutes change scheduling —
    // a forced sync re-runs both.
    const data = await syncPrayerData(true);
    setRaw(data);
  };

  const windows: PrayerWindow[] = useMemo(() => (raw ? buildPrayerWindows(raw) : []), [raw]);
  const next = useMemo(() => getNextPrayer(windows, now), [windows, now]);
  const active = useMemo(() => getActivePrayer(windows, now), [windows, now]);
  const remainingMs = next ? next.start.getTime() - now.getTime() : 0;

  if (loading && hasLocation === null) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.center}><ActivityIndicator size="large" color={colors.primary} /></View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{t('salah.title')}</Text>
          {raw && (
            <View style={styles.locRow}>
              <MapPin size={12} color={colors.textMuted} />
              <Text style={styles.locText} numberOfLines={1}>{raw.locationLabel}</Text>
            </View>
          )}
        </View>
        <Pressable style={styles.gearBtn} onPress={() => setSettingsOpen(true)}>
          <Settings size={20} color={colors.primary} />
        </Pressable>
      </View>

      {!hasLocation ? (
        <LocationSetup
          styles={styles}
          colors={colors}
          onUseGps={() => applyLocation(getDeviceLocation)}
          onSearchCity={(q) => applyLocation(() => geocodeCity(q))}
        />
      ) : loading ? (
        <View style={styles.center}><ActivityIndicator size="large" color={colors.primary} /></View>
      ) : !raw ? (
        <View style={styles.center}>
          <Text style={styles.dimText}>{t('salah.loadFailed')}</Text>
          <Pressable style={styles.retryBtn} onPress={() => load(true)}>
            <Text style={styles.retryText}>{t('common.tryAgain')}</Text>
          </Pressable>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        >
          {/* Next prayer hero */}
          <LinearGradient
            colors={[colors.primary, colors.primaryDark]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.hero}
          >
            <Text style={styles.heroLabel}>
              {next?.isTomorrow ? t('salah.nextTomorrow') : t('salah.next')}
            </Text>
            <Text style={styles.heroName}>{next ? pn(next.name) : '—'}</Text>
            <Text style={styles.heroTime}>{next ? to12h(next.time) : ''}</Text>
            <View style={styles.heroCountWrap}>
              <Clock size={15} color="#fff" />
              <Text style={styles.heroCount}>{hms(remainingMs)}</Text>
            </View>
            {active && (
              <Text style={styles.heroActive}>
                {t('salah.nowEnds', { name: pn(active.name), time: dateTo12h(active.end) })}
              </Text>
            )}
          </LinearGradient>

          <Text style={styles.hijri}>{raw.hijri} · {raw.gregorianReadable}</Text>

          {/* 5 prayers */}
          <View style={styles.list}>
            {windows.map((w) => {
              const isActive = active?.name === w.name;
              const isNext = next?.name === w.name;
              const alarmSet = settings.alarms?.[w.name] !== undefined;
              const makruh = makruhForPrayer(windows, w.name);
              const makruhNow = !!makruh && now >= makruh.start && now < makruh.end;
              return (
                <View
                  key={w.name}
                  style={[
                    styles.prayerRow,
                    isActive && styles.prayerRowActive,
                    isNext && !isActive && styles.prayerRowNext,
                  ]}
                >
                  <View style={styles.prayerLeft}>
                    <Text style={[styles.prayerName, (isActive || isNext) && styles.prayerNameHi]}>{pn(w.name)}</Text>
                    <Text style={styles.prayerWindow}>
                      {to12h(w.time)} – {dateTo12h(w.end)}
                    </Text>
                    {w.name === 'Isha' && w.midnight && (
                      <Text style={styles.midnightNote}>
                        {t('salah.preferredUntil', { time: dateTo12h(w.midnight) })}
                      </Text>
                    )}
                    {makruh && (
                      <Text style={[styles.makruhNote, makruhNow && styles.makruhNoteNow]}>
                        {makruhNow ? '● ' : ''}
                        {t('salah.avoid', {
                          from: dateTo12h(makruh.start),
                          to: dateTo12h(makruh.end),
                          reason: t(makruh.key === 'sunrise' ? 'makruh.sunrise'
                            : makruh.key === 'zenith' ? 'makruh.zenith' : 'makruh.sunset'),
                        })}
                      </Text>
                    )}
                  </View>
                  <View style={styles.prayerRight}>
                    {/* No "Now"/"Passed"/"Upcoming" labels: the row's own
                        styling already says which prayer you are in. Only the
                        countdown survives, because nothing else carries it. */}
                    {isNext && (
                      <View style={styles.statusPillNext}>
                        <Text style={styles.statusPillNextText} numberOfLines={1}>
                          {t('salah.in', { time: formatRemaining(remainingMs) })}
                        </Text>
                      </View>
                    )}
                    <Pressable
                      onPress={() => setAlarmForPrayer(w)}
                      hitSlop={10}
                      style={[styles.alarmBtn, alarmSet && styles.alarmBtnOn]}
                      accessibilityLabel={
                        alarmSet
                          ? t('salah.alarmSetA11y', {
                            name: pn(w.name),
                            time: dateTo12h(new Date(resolveAlarmTime(w, settings.alarms[w.name]!).at)),
                          })
                          : t('salah.alarmSetForA11y', { name: pn(w.name) })
                      }
                    >
                      <AlarmClock size={17} color={alarmSet ? '#fff' : colors.primary} />
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </View>

          <Text style={styles.footnote}>
            {t('salah.source', {
              method: CALC_METHODS.find((m) => m.id === settings.method)?.name ?? '',
            })}
          </Text>
        </ScrollView>
      )}

      {alarmFor && (
        <PrayerAlarmSheet
          prayer={alarmFor}
          current={settings.alarms?.[alarmFor.name]}
          onClose={() => setAlarmForPrayer(null)}
          onChoose={(alarm) => {
            const nextAlarms = { ...(settings.alarms ?? {}) };
            if (alarm === null) delete nextAlarms[alarmFor.name];
            else nextAlarms[alarmFor.name] = alarm;
            setAlarmForPrayer(null);
            saveSettings({ ...settings, alarms: nextAlarms });
          }}
        />
      )}

      <SettingsSheet
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onChange={saveSettings}
        onChangeLocationGps={() => applyLocation(getDeviceLocation)}
        onChangeLocationCity={(q) => applyLocation(() => geocodeCity(q))}
        styles={styles}
        colors={colors}
      />
    </SafeAreaView>
  );
}

function LocationSetup({ styles, colors, onUseGps, onSearchCity }: {
  styles: ReturnType<typeof makeStyles>; colors: AppColors;
  onUseGps: () => Promise<boolean>; onSearchCity: (q: string) => Promise<boolean>;
}) {
  const { t } = useTheme();
  const [busy, setBusy] = useState(false);
  const [city, setCity] = useState('');
  const [notFound, setNotFound] = useState(false);

  const gps = async () => {
    setBusy(true); setNotFound(false);
    const ok = await onUseGps();
    setBusy(false);
    if (!ok) setNotFound(true);
  };
  const search = async () => {
    if (!city.trim()) return;
    setBusy(true); setNotFound(false);
    const ok = await onSearchCity(city.trim());
    setBusy(false);
    if (!ok) setNotFound(true);
  };

  return (
    <View style={styles.setupWrap}>
      <View style={styles.setupIcon}><MapPin size={30} color={colors.primary} /></View>
      <Text style={styles.setupTitle}>{t('salah.setupTitle')}</Text>
      <Text style={styles.setupSub}>{t('salah.setupSub')}</Text>

      <Pressable style={styles.setupPrimaryBtn} onPress={gps} disabled={busy}>
        {busy ? <ActivityIndicator color="#fff" /> : (
          <>
            <Navigation size={18} color="#fff" />
            <Text style={styles.setupPrimaryText}>{t('salah.useLocation')}</Text>
          </>
        )}
      </Pressable>

      <Text style={styles.setupOr}>{t('salah.orCity')}</Text>
      <View style={styles.setupSearch}>
        <Search size={16} color={colors.textMuted} />
        <TextInput
          style={styles.setupInput}
          placeholder={t('salah.cityHint')}
          placeholderTextColor={colors.textMuted}
          value={city}
          onChangeText={setCity}
          onSubmitEditing={search}
          returnKeyType="search"
        />
        <Pressable onPress={search} disabled={busy || !city.trim()} hitSlop={8}>
          <ChevronRight size={20} color={city.trim() ? colors.primary : colors.textMuted} />
        </Pressable>
      </View>
      {notFound && <Text style={styles.setupError}>{t('salah.cityFailed')}</Text>}
    </View>
  );
}

function SettingsSheet({ open, onClose, settings, onChange, onChangeLocationGps, onChangeLocationCity, styles, colors }: {
  open: boolean; onClose: () => void; settings: PrayerSettings;
  onChange: (s: PrayerSettings) => void;
  onChangeLocationGps: () => Promise<boolean>;
  onChangeLocationCity: (q: string) => Promise<boolean>;
  styles: ReturnType<typeof makeStyles>; colors: AppColors;
}) {
  const { t } = useTheme();
  const [methodPickerOpen, setMethodPickerOpen] = useState(false);
  // Clears the gesture bar / three-button nav, which sits over the sheet's foot.
  const insets = useSafeAreaInsets();
  const [city, setCity] = useState('');

  const methodName = CALC_METHODS.find((m) => m.id === settings.method)?.name ?? 'Custom';

  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.sheetOverlay} onPress={onClose}>
        <Pressable
          style={[styles.sheet, { paddingBottom: Math.max(24, insets.bottom + 12) }]}
          onPress={() => {}}
        >
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>{t('salah.settings')}</Text>
            <Pressable onPress={onClose} hitSlop={8}><X size={20} color={colors.textMuted} /></Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            {/* Location */}
            <Text style={styles.sheetSection}>{t('salah.location')}</Text>
            <Pressable style={styles.sheetRow} onPress={onChangeLocationGps}>
              <View style={styles.sheetRowLeft}><Navigation size={16} color={colors.primary} /><Text style={styles.sheetRowLabel}>{t('salah.useCurrent')}</Text></View>
              <ChevronRight size={16} color={colors.textMuted} />
            </Pressable>
            <View style={styles.sheetSearch}>
              <Search size={15} color={colors.textMuted} />
              <TextInput
                style={styles.sheetInput}
                placeholder={t('salah.searchCity')}
                placeholderTextColor={colors.textMuted}
                value={city}
                onChangeText={setCity}
                onSubmitEditing={() => { if (city.trim()) { onChangeLocationCity(city.trim()); setCity(''); onClose(); } }}
                returnKeyType="search"
              />
            </View>

            {/* Calculation method */}
            <Text style={styles.sheetSection}>{t('salah.method')}</Text>
            <Pressable style={styles.sheetRow} onPress={() => setMethodPickerOpen((v) => !v)}>
              <View style={styles.sheetRowLeft}><Text style={styles.sheetRowLabel} numberOfLines={1}>{methodName}</Text></View>
              <ChevronRight size={16} color={colors.textMuted} style={{ transform: [{ rotate: methodPickerOpen ? '90deg' : '0deg' }] }} />
            </Pressable>
            {methodPickerOpen && (
              <View style={styles.methodList}>
                {CALC_METHODS.map((m) => (
                  <Pressable key={m.id} style={styles.methodItem} onPress={() => { onChange({ ...settings, method: m.id }); setMethodPickerOpen(false); }}>
                    <Text style={[styles.methodItemText, m.id === settings.method && styles.methodItemActive]}>{m.name}</Text>
                    {m.id === settings.method && <Check size={15} color={colors.primary} />}
                  </Pressable>
                ))}
              </View>
            )}

            {/* Madhab (Asr) */}
            <Text style={styles.sheetSection}>{t('salah.madhab')}</Text>
            <View style={styles.segment}>
              {MADHABS.map((mad) => (
                <Pressable
                  key={mad.id}
                  style={[styles.segmentItem, settings.madhab === mad.id && styles.segmentItemActive]}
                  onPress={() => onChange({ ...settings, madhab: mad.id })}
                >
                  <Text style={[styles.segmentText, settings.madhab === mad.id && styles.segmentTextActive]}>{mad.name}</Text>
                </Pressable>
              ))}
            </View>

            {/* Salah alarm — one switch. Whether Android will let us ring on
                time is plumbing, so it only surfaces when it needs a tap. */}
            <Text style={styles.sheetSection}>{t('salah.notifications')}</Text>
            <View style={styles.sheetRow}>
              <View style={styles.sheetRowLeft}>
                <AlarmClock size={16} color={colors.primary} />
                <Text style={styles.sheetRowLabel}>{t('salah.notifyAt')}</Text>
              </View>
              <Switch
                value={settings.notificationsEnabled}
                onValueChange={(v) => onChange({ ...settings, notificationsEnabled: v })}
                trackColor={{ false: colors.cardBorder, true: colors.primaryLight }}
                thumbColor={settings.notificationsEnabled ? colors.primary : colors.white}
              />
            </View>
            <SalahAlarmStatus colors={colors} enabled={settings.notificationsEnabled} />
            <View style={{ height: 24 }} />
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function makeStyles(colors: AppColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.bg },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 32 },
    dimText: { color: colors.textMuted, fontSize: 14 },
    retryBtn: {
      paddingHorizontal: 24, paddingVertical: 12, borderRadius: RADIUS.full,
      backgroundColor: colors.primaryBg, borderWidth: 1.5, borderColor: colors.primary,
    },
    retryText: { color: colors.primary, fontWeight: '600' },

    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8, gap: 12 },
    title: { color: colors.text, fontSize: 26, fontWeight: '800' },
    locRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
    locText: { color: colors.textMuted, fontSize: 13, flexShrink: 1 },
    gearBtn: {
      width: 40, height: 40, borderRadius: 20, backgroundColor: colors.card,
      alignItems: 'center', justifyContent: 'center', ...SHADOW.card,
    },

    scroll: { padding: 16, paddingBottom: 100, gap: 14 },

    hero: {
      borderRadius: RADIUS.xl, padding: 22, alignItems: 'center', gap: 2,
      ...SHADOW.glow(colors.primary),
    },
    heroLabel: { color: 'rgba(255,255,255,0.8)', fontSize: 11, fontWeight: '800', letterSpacing: 1 },
    heroName: { color: '#fff', fontSize: 34, fontWeight: '800', marginTop: 4 },
    heroTime: { color: 'rgba(255,255,255,0.9)', fontSize: 16, fontWeight: '600' },
    heroCountWrap: {
      flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12,
      backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: RADIUS.full,
      paddingHorizontal: 16, paddingVertical: 8,
    },
    heroCount: { color: '#fff', fontSize: 20, fontWeight: '800', fontVariant: ['tabular-nums'] },
    heroActive: { color: 'rgba(255,255,255,0.85)', fontSize: 12, marginTop: 10, fontWeight: '600' },

    hijri: { color: colors.textSub, fontSize: 13, fontWeight: '600', textAlign: 'center' },

    list: { gap: 8 },
    prayerRow: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      backgroundColor: colors.card, borderRadius: RADIUS.xl,
      borderWidth: 1.5, borderColor: colors.cardBorder,
      paddingHorizontal: 16, paddingVertical: 14, ...SHADOW.card,
    },
    // Raised, not recessed. A tinted fill reads as "pressed in", so the current
    // prayer instead keeps the card surface and gains a solid lower edge plus a
    // deeper shadow — the same trick DEPTH.button uses to make a control look
    // like it is sitting on top of the page.
    prayerRowActive: {
      borderColor: colors.primary,
      backgroundColor: colors.card,
      borderBottomWidth: 5,
      borderBottomColor: colors.primary,
      marginBottom: 2,
      ...SHADOW.strong,
    },
    prayerRowNext: { borderColor: `${colors.primary}66` },
    // flexShrink alone is not enough: a flex child's default minWidth is
    // `auto`, so the makruh line ("Avoid 11:51 AM – 12:01 PM (midday sun)")
    // sets a floor equal to its unwrapped width and shoves the countdown pill
    // and alarm button off the right edge on narrower screens. flex:1 plus an
    // explicit minWidth:0 lets the text wrap instead.
    prayerLeft: { flex: 1, minWidth: 0, gap: 3 },
    prayerName: { color: colors.text, fontSize: 16, fontWeight: '700' },
    prayerNameHi: { color: colors.primary },
    makruhNote: {
      color: colors.accentDark, fontSize: 11, marginTop: 3, fontWeight: '600',
    },
    // Highlighted while the user is actually inside the discouraged period.
    makruhNoteNow: { color: colors.error, fontWeight: '700' },
    midnightNote: { color: colors.textMuted, fontSize: 11, marginTop: 2, fontStyle: 'italic' },
    prayerWindow: { color: colors.textMuted, fontSize: 12 },
    prayerRight: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0, marginLeft: 8 },
    alarmBtn: {
      width: 36, height: 36, borderRadius: RADIUS.full,
      alignItems: 'center', justifyContent: 'center',
      backgroundColor: colors.primaryBg,
    },
    alarmBtnOn: { backgroundColor: colors.primary },
    statusPillNext: { backgroundColor: colors.primaryBg, borderRadius: RADIUS.full, paddingHorizontal: 10, paddingVertical: 4, borderWidth: 1, borderColor: `${colors.primary}44` },
    statusPillNextText: { color: colors.primary, fontSize: 11, fontWeight: '700' },
    footnote: { color: colors.textMuted, fontSize: 11, textAlign: 'center', marginTop: 4 },

    // Location setup
    setupWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 12 },
    setupIcon: {
      width: 68, height: 68, borderRadius: 34, backgroundColor: colors.primaryBg,
      alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: colors.cardBorder,
    },
    setupTitle: { color: colors.text, fontSize: 22, fontWeight: '800' },
    setupSub: { color: colors.textSub, fontSize: 14, textAlign: 'center', marginBottom: 8 },
    setupPrimaryBtn: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
      backgroundColor: colors.primary, borderRadius: RADIUS.xl, paddingVertical: 16, width: '100%',
      ...SHADOW.glow(colors.primary), ...DEPTH.button,
    },
    setupPrimaryText: { color: '#fff', fontSize: 16, fontWeight: '700' },
    setupOr: { color: colors.textMuted, fontSize: 13, marginTop: 8 },
    setupSearch: {
      flexDirection: 'row', alignItems: 'center', gap: 10, width: '100%',
      backgroundColor: colors.card, borderRadius: RADIUS.full,
      borderWidth: 1.5, borderColor: colors.cardBorder, paddingHorizontal: 16, paddingVertical: 12,
    },
    setupInput: { flex: 1, color: colors.text, fontSize: 14 },
    setupError: { color: colors.error, fontSize: 13, textAlign: 'center' },

    // Settings sheet
    sheetOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: colors.card, borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl,
      // paddingBottom is applied at the call site, from the safe-area inset.
      paddingHorizontal: 20, paddingTop: 18, maxHeight: '85%',
    },
    sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
    sheetTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
    sheetSection: { color: colors.textMuted, fontSize: 11, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase', marginTop: 16, marginBottom: 8 },
    sheetRow: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      backgroundColor: colors.surface, borderRadius: RADIUS.lg,
      borderWidth: 1, borderColor: colors.cardBorder, paddingHorizontal: 14, paddingVertical: 13,
    },
    sheetRowLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
    sheetRowLabel: { color: colors.text, fontSize: 14, fontWeight: '600', flexShrink: 1 },
    sheetSearch: {
      flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8,
      backgroundColor: colors.surface, borderRadius: RADIUS.lg,
      borderWidth: 1, borderColor: colors.cardBorder, paddingHorizontal: 14, paddingVertical: 10,
    },
    sheetInput: { flex: 1, color: colors.text, fontSize: 14 },
    methodList: { marginTop: 6, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: colors.cardBorder, overflow: 'hidden' },
    methodItem: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 0.5, borderBottomColor: colors.cardBorder,
    },
    methodItemText: { color: colors.textSub, fontSize: 14, flex: 1 },
    methodItemActive: { color: colors.primary, fontWeight: '700' },
    segment: { flexDirection: 'row', gap: 8 },
    segmentItem: {
      // justifyContent centres the label vertically: the row stretches both
      // boxes to match the taller, two-line option, so without it the
      // single-line label would sit against the top edge.
      flex: 1, alignItems: 'center', justifyContent: 'center',
      minHeight: 62, paddingVertical: 12, paddingHorizontal: 8,
      borderRadius: RADIUS.lg,
      borderWidth: 1.5, borderColor: colors.cardBorder, backgroundColor: colors.surface,
    },
    segmentItemActive: { borderColor: colors.primary, backgroundColor: colors.primaryBg },
    segmentText: { color: colors.textSub, fontSize: 12, fontWeight: '600', textAlign: 'center' },
    segmentTextActive: { color: colors.primary },
    muteRow: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: 6, paddingVertical: 8,
    },
    muteLabel: { color: colors.text, fontSize: 14, fontWeight: '600' },
  });
}
