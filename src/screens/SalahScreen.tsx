import { useFocusEffect } from '@react-navigation/native';
import {
  AlarmClock, Check, ChevronRight, Clock, MapPin, Moon, Navigation, Search, Settings,
  ShieldCheck, TriangleAlert, X,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SlideUp } from '../components/SlideUp';
import { ActivityIndicator, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import AlarmReliabilitySheet from '../components/AlarmReliabilitySheet';
import PrayerAlarmSheet from '../components/PrayerAlarmSheet';
import SalahAlarmStatus from '../components/SalahAlarmStatus';
import { useTheme } from '../context/ThemeContext';
import { Toggle } from '../components/Toggle';
import { formatLeft } from '../lib/i18n';
import { useAlarmHealth } from '../lib/alarm-health';
import { geocodeCity, getDeviceLocation } from '../lib/location';
import {
  alarmCount, DEFAULT_SETTINGS, getAlarmGuide, getPrayerLocation, getPrayerSettings,
  onPrayerLocationChange, PrayerAlarm, PrayerSettings, setPrayerLocation, setPrayerSettings,
} from '../lib/prayer-storage';
import { requestNotificationPermission } from '../lib/notifications';
import { syncPrayerData } from '../lib/prayer-sync';
import { alarmsSupported, alarmTimesFor, nativeRemindersAvailable, syncSalahReminders } from '../lib/salah-reminders';
import {
  AlarmWindow, buildPrayerWindows, CALC_METHODS, getActivePrayer, getNextPrayer,
  MADHABS, makruhForPrayer, PrayerWindow, RawTimings, tahajjudWindow, to12h,
} from '../services/prayer-api';
import { fontsFor, RADIUS, type AppColors, fitLines, FONTS } from '../theme';
import { ArchCard } from '../components/ArchCard';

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
  const styles = useMemo(() => makeStyles(colors, lang), [colors, lang]);

  const [raw, setRaw] = useState<RawTimings | null>(null);
  const [hasLocation, setHasLocation] = useState<boolean | null>(null);
  const [locSource, setLocSource] = useState<'gps' | 'city'>('gps');
  const [locFailed, setLocFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(new Date());
  const [settings, setSettings] = useState<PrayerSettings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [alarmFor, setAlarmForPrayer] = useState<AlarmWindow | null>(null);
  const [reliabilityOpen, setReliabilityOpen] = useState(false);
  const health = useAlarmHealth();
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async (force = false) => {
    const loc = await getPrayerLocation();
    setHasLocation(!!loc);
    setLocSource(loc?.source ?? 'gps');
    setSettings(await getPrayerSettings());
    if (!loc) { setLoading(false); return; }
    const data = await syncPrayerData(force);
    setRaw(data);
    setLoading(false);
  }, []);

  // The app moved the location while this screen is up (it noticed the user
  // has travelled): show the new city's times now, not on the next visit.
  useEffect(() => onPrayerLocationChange(() => { load(false); }), [load]);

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

  const applyLocation = async (
    resolve: () => Promise<{ latitude: number; longitude: number; label: string } | null>,
    source: 'gps' | 'city',
  ) => {
    setLoading(true);
    setLocFailed(false);
    const loc = await resolve().catch(() => null);
    // Said out loud: from Prayer Settings the sheet has already closed, so a
    // silent failure looked like the button simply did nothing.
    if (!loc) { setLoading(false); setLocFailed(true); return false; }
    // "Use my location" follows the phone from now on; a typed city stays put.
    setLocSource(source);
    await setPrayerLocation({ ...loc, source });
    setHasLocation(true);
    const data = await syncPrayerData(true);
    setRaw(data);
    setLoading(false);
    return true;
  };

  const saveSettings = async (next: PrayerSettings) => {
    // Turning notifications on is the one tap that may ask for permission.
    // If the person says no, the switch goes back off instead of claiming
    // reminders that will never be shown.
    if (next.notificationsEnabled && !settings.notificationsEnabled) {
      const granted = await requestNotificationPermission().catch(() => false);
      if (!granted) next = { ...next, notificationsEnabled: false };
    }
    setSettings(next);
    await setPrayerSettings(next);
    // Method/madhab change the times; notifications/mutes change scheduling —
    // a forced sync re-runs both.
    const data = await syncPrayerData(true);
    setRaw(data);
  };

  const windows: PrayerWindow[] = useMemo(() => (raw ? buildPrayerWindows(raw) : []), [raw]);
  const tahajjud = useMemo(() => (raw ? tahajjudWindow(raw) : null), [raw]);

  const totalAlarms = alarmCount(settings.alarms);
  // Only the failures that stop an alarm outright earn a banner on the main
  // screen; the softer advice waits in the reliability sheet.
  const blocking = totalAlarms > 0 && health.checks.some((c) => c.required && !c.ok);

  // Read through a ref: the alarm sheet saves on every add / remove / undo, and
  // two quick taps must each build on the other's result, not on the settings
  // this render happened to close over.
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const addedFirstAlarm = useRef(false);

  const saveAlarms = async (target: AlarmWindow, list: PrayerAlarm[]) => {
    const prev = settingsRef.current;
    const nextAlarms = { ...(prev.alarms ?? {}) };
    if (list.length) nextAlarms[target.name] = list;
    else delete nextAlarms[target.name];
    const next = { ...prev, alarms: nextAlarms };
    if (alarmCount(prev.alarms) === 0 && list.length > 0) addedFirstAlarm.current = true;

    settingsRef.current = next;
    setSettings(next);
    await setPrayerSettings(next);
    // Alarms do not change prayer times, so no refetch: re-arming from the
    // cached calendar is instant and works offline.
    await syncSalahReminders(next).catch(() => {});
    health.refresh();
  };

  const closeAlarmSheet = async () => {
    setAlarmForPrayer(null);
    // The first alarm is the moment reliability matters to someone, so the
    // guide opens itself then — once. The delay lets the alarm sheet finish
    // sliding away; Android does not stack two modals mid-animation cleanly.
    if (addedFirstAlarm.current && nativeRemindersAvailable()) {
      addedFirstAlarm.current = false;
      const guide = await getAlarmGuide();
      if (!guide.seen) setTimeout(() => setReliabilityOpen(true), 400);
    }
  };

  /** "4:40 AM · 5:30 AM" under a row, and the matching screen-reader text. */
  const alarmLine = (w: AlarmWindow) => alarmTimesFor(w, settings.alarms?.[w.name]).map((ms) => dateTo12h(new Date(ms))).join(' · ');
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
              <Text style={styles.locText} numberOfLines={1}>{raw.locationLabel === 'My location' ? t('widget.myLocation') : raw.locationLabel}</Text>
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
          onUseGps={() => applyLocation(getDeviceLocation, 'gps')}
          onSearchCity={(q) => applyLocation(() => geocodeCity(q), 'city')}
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
          <ArchCard tone="gold">
            <Text style={styles.heroLabel}>
              {next?.isTomorrow ? t('salah.nextTomorrow') : t('salah.next')}
            </Text>
            <Text style={styles.heroName}>{next ? pn(next.name) : ''}</Text>
            <Text style={styles.heroTime}>{next ? to12h(next.time) : ''}</Text>
            <View style={styles.heroCountWrap}>
              <Clock size={15} color={colors.onPrimary} />
              <Text style={styles.heroCount}>{hms(remainingMs)}</Text>
            </View>
            {active && (
              <Text style={styles.heroActive}>
                {t('salah.nowEnds', { name: pn(active.name), time: dateTo12h(active.end) })}
              </Text>
            )}
          </ArchCard>

          <Text style={styles.hijri}>{raw.hijri}, {raw.gregorianReadable}</Text>

          {locFailed && (
            <Pressable style={styles.locError} onPress={() => setLocFailed(false)} accessibilityRole="button">
              <MapPin size={15} color={colors.error} />
              <Text style={styles.locErrorText}>{t('salah.cityFailed')}</Text>
              <X size={15} color={colors.error} />
            </Pressable>
          )}

          {blocking && (
            <Pressable style={styles.banner} onPress={() => setReliabilityOpen(true)} accessibilityRole="button">
              <TriangleAlert size={16} color={colors.error} />
              <Text style={styles.bannerText}>{t('salah.healthTitle')}</Text>
              <Text style={styles.bannerFix}>{t('salah.healthFix')}</Text>
              <ChevronRight size={16} color={colors.error} />
            </Pressable>
          )}

          <View style={styles.list}>
            {/* Tahajjud: optional, so it sits quieter than the five — a
                surface tint instead of a card, and no countdown of its own. */}
            {tahajjud && (() => {
              const line = alarmLine(tahajjud);
              const isNow = now >= tahajjud.start && now < tahajjud.end;
              return (
                <View style={[styles.prayerRow, styles.tahajjudRow, isNow && styles.tahajjudRowNow]}>
                  <View style={styles.prayerLeft}>
                    <View style={styles.tahajjudHead}>
                      <Moon size={14} color={colors.primary} />
                      <Text style={[styles.prayerName, isNow && styles.prayerNameHi]}>{pn('Tahajjud')}</Text>
                    </View>
                    <Text style={styles.prayerWindow}>
                      {dateTo12h(tahajjud.start)} – {dateTo12h(tahajjud.end)}
                    </Text>
                    <Text style={styles.tahajjudSub}>{t('salah.tahajjudSub')}</Text>
                    {!!line && <AlarmLine styles={styles} colors={colors} text={line} />}
                  </View>
                  <View style={styles.prayerRight}>
                    {alarmsSupported() && (
                      <AlarmButton
                        styles={styles}
                        colors={colors}
                        count={settings.alarms?.Tahajjud?.length ?? 0}
                        onPress={() => setAlarmForPrayer(tahajjud)}
                        label={line
                          ? t('salah.alarmsA11y', { name: pn('Tahajjud'), times: line })
                          : t('salah.alarmSetForA11y', { name: pn('Tahajjud') })}
                      />
                    )}
                  </View>
                </View>
              );
            })()}

            {windows.map((w) => {
              const isActive = active?.name === w.name;
              const isNext = next?.name === w.name;
              const line = alarmLine(w);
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
                    {!!line && <AlarmLine styles={styles} colors={colors} text={line} />}
                  </View>
                  <View style={styles.prayerRight}>
                    {/* No "Now"/"Passed"/"Upcoming" labels: the row's own
                        styling already says which prayer you are in. Only the
                        countdown survives, because nothing else carries it. */}
                    {isNext && (
                      <View style={styles.statusPillNext}>
                        <Text style={styles.statusPillNextText} numberOfLines={1}>
                          {t('salah.in', { time: formatLeft(lang, remainingMs) })}
                        </Text>
                      </View>
                    )}
                    {alarmsSupported() && (
                      <AlarmButton
                        styles={styles}
                        colors={colors}
                        count={settings.alarms?.[w.name]?.length ?? 0}
                        onPress={() => setAlarmForPrayer(w)}
                        label={line
                          ? t('salah.alarmsA11y', { name: pn(w.name), times: line })
                          : t('salah.alarmSetForA11y', { name: pn(w.name) })}
                      />
                    )}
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
          window={alarmFor}
          current={settings.alarms?.[alarmFor.name] ?? []}
          onClose={closeAlarmSheet}
          onSave={(list) => saveAlarms(alarmFor, list)}
        />
      )}

      <AlarmReliabilitySheet
        visible={reliabilityOpen}
        onClose={() => { setReliabilityOpen(false); health.refresh(); }}
      />

      <SettingsSheet
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onChange={saveSettings}
        onChangeLocationGps={() => applyLocation(getDeviceLocation, 'gps')}
        onChangeLocationCity={(q) => applyLocation(() => geocodeCity(q), 'city')}
        locSource={locSource}
        onOpenReliability={() => {
          setSettingsOpen(false);
          setTimeout(() => setReliabilityOpen(true), 400);
        }}
        styles={styles}
        colors={colors}
      />
    </SafeAreaView>
  );
}

function AlarmLine({ styles, colors, text }: {
  styles: ReturnType<typeof makeStyles>; colors: AppColors; text: string;
}) {
  return (
    <View style={styles.alarmLine}>
      <AlarmClock size={11} color={colors.primary} />
      <Text style={styles.alarmLineText} numberOfLines={2}>{text}</Text>
    </View>
  );
}

/** Filled once any alarm is set; a count badge once there is more than one. */
function AlarmButton({ styles, colors, count, onPress, label }: {
  styles: ReturnType<typeof makeStyles>; colors: AppColors;
  count: number; onPress: () => void; label: string;
}) {
  const on = count > 0;
  return (
    <Pressable
      onPress={onPress}
      hitSlop={10}
      style={[styles.alarmBtn, on && styles.alarmBtnOn]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <AlarmClock size={17} color={on ? colors.onPrimary : colors.primary} />
      {count > 1 && (
        <View style={styles.alarmBadge}><Text style={styles.alarmBadgeText}>{count}</Text></View>
      )}
    </Pressable>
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

function SettingsSheet({
  open, onClose, settings, onChange, onChangeLocationGps, onChangeLocationCity,
  onOpenReliability, locSource, styles, colors,
}: {
  open: boolean; onClose: () => void; settings: PrayerSettings;
  onChange: (s: PrayerSettings) => void;
  onChangeLocationGps: () => Promise<boolean>;
  onChangeLocationCity: (q: string) => Promise<boolean>;
  onOpenReliability: () => void;
  locSource: 'gps' | 'city';
  styles: ReturnType<typeof makeStyles>; colors: AppColors;
}) {
  const { t, isDark: isDarkSheet } = useTheme();
  const [methodPickerOpen, setMethodPickerOpen] = useState(false);
  // Clears the gesture bar / three-button nav, which sits over the sheet's foot.
  const insets = useSafeAreaInsets();
  const [city, setCity] = useState('');

  const methodName = CALC_METHODS.find((m) => m.id === settings.method)?.name ?? 'Custom';

  return (
    <Modal visible={open} transparent animationType="none" onRequestClose={onClose}>
      <Pressable style={styles.sheetOverlay} onPress={onClose}>
        <SlideUp
          style={[styles.sheet, { paddingBottom: Math.max(24, insets.bottom + 12) }]}
        >
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>{t('salah.settings')}</Text>
            <Pressable onPress={onClose} hitSlop={8}><X size={20} color={colors.textMuted} /></Pressable>
          </View>

          {/* The sheet is capped at 94% of the screen; on short screens (and
              iPhone apps on iPad) the notification switch sits below the fold,
              so the scroll bar stays visible to show there is more. */}
          <ScrollView showsVerticalScrollIndicator persistentScrollbar indicatorStyle={isDarkSheet ? 'white' : 'black'}>
            {/* Location */}
            <Text style={styles.sheetSection}>{t('salah.location')}</Text>
            <Pressable style={styles.sheetRow} onPress={() => { onClose(); onChangeLocationGps(); }}>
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
            <Text style={styles.locHint}>
              {locSource === 'city' ? t('salah.locFixed') : t('salah.locAuto')}
            </Text>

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
              <Toggle
                value={settings.notificationsEnabled}
                onValueChange={(v) => onChange({ ...settings, notificationsEnabled: v })}
                accessibilityLabel={t('salah.notifyAt')}
              />
            </View>
            <SalahAlarmStatus colors={colors} enabled={settings.notificationsEnabled} />
            {nativeRemindersAvailable() && (
              <Pressable style={[styles.sheetRow, { marginTop: 10 }]} onPress={onOpenReliability}>
                <View style={styles.sheetRowLeft}>
                  <ShieldCheck size={16} color={colors.primary} />
                  <Text style={styles.sheetRowLabel}>{t('salah.reliability')}</Text>
                </View>
                <ChevronRight size={16} color={colors.textMuted} />
              </Pressable>
            )}
            <View style={{ height: 12 }} />
          </ScrollView>
        </SlideUp>
      </Pressable>
    </Modal>
  );
}

function makeStyles(colors: AppColors, lang: string) {
  const f = fontsFor(lang);
  return StyleSheet.create(fitLines({
    safe: { flex: 1, backgroundColor: colors.bg },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 32 },
    dimText: { fontFamily: f.body, color: colors.textMuted, fontSize: 15, textAlign: 'center' },
    retryBtn: { paddingHorizontal: 24, height: 48, justifyContent: 'center', borderRadius: RADIUS.full, backgroundColor: colors.surface },
    retryText: { fontFamily: f.bold, color: colors.primary, fontSize: 15 },

    header: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 20, paddingTop: 16, paddingBottom: 12, gap: 12 },
    title: { fontFamily: f.display, fontSize: 40, lineHeight: 46, color: colors.text, letterSpacing: -0.8 },
    locRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
    locText: { fontFamily: f.body, color: colors.textMuted, fontSize: 15, flexShrink: 1 },
    gearBtn: {
      width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface,
      alignItems: 'center', justifyContent: 'center', marginBottom: 4,
    },

    scroll: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 32, gap: 12 },

    // The hero lives in a gold ArchCard; these style its contents.
    heroLabel: { fontFamily: f.semi, color: colors.onPrimary, opacity: 0.7, fontSize: 14 },
    heroName: { fontFamily: f.display, color: colors.onPrimary, fontSize: 44, lineHeight: 50, marginTop: 2, letterSpacing: -0.8 },
    heroTime: { fontFamily: f.semi, color: colors.onPrimary, opacity: 0.85, fontSize: 18 },
    heroCountWrap: {
      flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14,
      backgroundColor: 'rgba(14,26,22,0.12)', borderRadius: RADIUS.full, paddingHorizontal: 16, height: 40,
    },
    heroCount: { fontFamily: FONTS.display, color: colors.onPrimary, fontSize: 20, fontVariant: ['tabular-nums'] },
    heroActive: { fontFamily: f.semi, color: colors.onPrimary, opacity: 0.8, fontSize: 13, marginTop: 12, textAlign: 'center' },

    hijri: { fontFamily: f.semi, color: colors.textMuted, fontSize: 14, textAlign: 'center', marginVertical: 4 },

    list: { gap: 8 },
    prayerRow: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      backgroundColor: colors.surface, borderRadius: RADIUS.lg,
      paddingHorizontal: 18, paddingVertical: 16,
    },
    // The prayer you are inside: a gold edge on the left, nothing louder.
    prayerRowActive: { borderLeftWidth: 4, borderLeftColor: colors.primary, paddingLeft: 14 },
    prayerRowNext: { backgroundColor: colors.raised },
    // flexShrink alone is not enough: a flex child's default minWidth is
    // `auto`, so the makruh line sets a floor equal to its unwrapped width and
    // shoves the countdown pill and alarm button off the right edge on narrow
    // screens. flex:1 plus an explicit minWidth:0 lets the text wrap instead.
    prayerLeft: { flex: 1, minWidth: 0, gap: 3 },
    prayerName: { fontFamily: f.displayBold, color: colors.text, fontSize: 20 },
    prayerNameHi: { color: colors.primary },
    makruhNote: { fontFamily: f.semi, color: colors.danger, opacity: 0.85, fontSize: 13, marginTop: 3 },
    // Highlighted while the user is actually inside the discouraged period.
    makruhNoteNow: { opacity: 1, fontFamily: f.bold },
    midnightNote: { fontFamily: f.body, color: colors.textMuted, fontSize: 13, marginTop: 2 },
    prayerWindow: { fontFamily: f.body, color: colors.textSub, fontSize: 15, fontVariant: ['tabular-nums'] },
    prayerRight: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0, marginLeft: 8 },
    alarmBtn: {
      width: 40, height: 40, borderRadius: 20,
      alignItems: 'center', justifyContent: 'center', backgroundColor: colors.raised,
    },
    alarmBtnOn: { backgroundColor: colors.primary },
    alarmBadge: {
      position: 'absolute', top: -4, right: -4, minWidth: 18, height: 18,
      borderRadius: 9, paddingHorizontal: 4, backgroundColor: colors.text,
      alignItems: 'center', justifyContent: 'center',
    },
    alarmBadgeText: { fontFamily: f.bold, color: colors.bg, fontSize: 10 },
    alarmLine: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 },
    alarmLineText: { fontFamily: f.semi, color: colors.primary, fontSize: 13, flexShrink: 1, fontVariant: ['tabular-nums'] },
    // Tahajjud is optional, so it sits quieter: no fill, a dashed outline.
    tahajjudRow: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.line, borderStyle: 'dashed' },
    tahajjudRowNow: { borderColor: colors.primary, borderStyle: 'solid' },
    tahajjudHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    tahajjudSub: { fontFamily: f.body, color: colors.textMuted, fontSize: 13 },
    banner: {
      flexDirection: 'row', alignItems: 'center', gap: 8,
      backgroundColor: `${colors.danger}1F`, borderRadius: RADIUS.lg, paddingHorizontal: 16, minHeight: 52,
    },
    bannerText: { flex: 1, fontFamily: f.bold, color: colors.danger, fontSize: 14 },
    bannerFix: { fontFamily: f.bold, color: colors.danger, fontSize: 14 },
    locError: {
      flexDirection: 'row', alignItems: 'center', gap: 8,
      backgroundColor: `${colors.danger}1A`, borderRadius: RADIUS.lg, paddingHorizontal: 16, paddingVertical: 12,
    },
    locErrorText: { flex: 1, fontFamily: f.semi, color: colors.danger, fontSize: 14, lineHeight: 19 },
    locHint: { fontFamily: f.body, color: colors.textMuted, fontSize: 13, lineHeight: 18, marginTop: 8, paddingHorizontal: 4 },
    statusPillNext: { backgroundColor: colors.primaryBg, borderRadius: RADIUS.full, paddingHorizontal: 12, height: 30, justifyContent: 'center' },
    statusPillNextText: { fontFamily: f.bold, color: colors.primary, fontSize: 13 },
    footnote: { fontFamily: f.body, color: colors.textMuted, fontSize: 13, textAlign: 'center', marginTop: 8 },

    // Location setup
    setupWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 12 },
    setupIcon: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
    setupTitle: { fontFamily: f.display, color: colors.text, fontSize: 28, textAlign: 'center' },
    setupSub: { fontFamily: f.body, color: colors.textSub, fontSize: 16, lineHeight: 23, textAlign: 'center', marginBottom: 8 },
    setupPrimaryBtn: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
      backgroundColor: colors.primary, borderRadius: RADIUS.full, height: 54, width: '100%',
    },
    setupPrimaryText: { fontFamily: f.bold, color: colors.onPrimary, fontSize: 16 },
    setupOr: { fontFamily: f.body, color: colors.textMuted, fontSize: 14, marginTop: 8 },
    setupSearch: {
      flexDirection: 'row', alignItems: 'center', gap: 10, width: '100%',
      backgroundColor: colors.surface, borderRadius: RADIUS.full, paddingHorizontal: 18, height: 52,
    },
    setupInput: { flex: 1, fontFamily: f.body, color: colors.text, fontSize: 16 },
    setupError: { fontFamily: f.semi, color: colors.danger, fontSize: 14, textAlign: 'center' },

    // Settings sheet
    sheetOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: colors.surface, borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl,
      // paddingBottom is applied at the call site, from the safe-area inset.
      paddingHorizontal: 20, paddingTop: 20, maxHeight: '94%',
    },
    sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
    sheetTitle: { fontFamily: f.display, color: colors.text, fontSize: 24 },
    sheetSection: { fontFamily: f.semi, color: colors.textMuted, fontSize: 14, marginTop: 18, marginBottom: 8 },
    sheetRow: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      backgroundColor: colors.raised, borderRadius: RADIUS.md, paddingHorizontal: 16, minHeight: 52,
    },
    sheetRowLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
    sheetRowLabel: { fontFamily: f.semi, color: colors.text, fontSize: 15, flexShrink: 1 },
    sheetSearch: {
      flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8,
      backgroundColor: colors.raised, borderRadius: RADIUS.md, paddingHorizontal: 16, height: 50,
    },
    sheetInput: { flex: 1, fontFamily: f.body, color: colors.text, fontSize: 15 },
    methodList: { marginTop: 6, borderRadius: RADIUS.md, backgroundColor: colors.raised, overflow: 'hidden' },
    methodItem: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: 16, minHeight: 48, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line,
    },
    methodItemText: { fontFamily: f.body, color: colors.textSub, fontSize: 15, flex: 1 },
    methodItemActive: { fontFamily: f.bold, color: colors.primary },
    segment: { flexDirection: 'row', gap: 8 },
    segmentItem: {
      // justifyContent centres the label vertically: the row stretches both
      // boxes to match the taller, two-line option.
      flex: 1, alignItems: 'center', justifyContent: 'center',
      minHeight: 62, paddingVertical: 12, paddingHorizontal: 8,
      borderRadius: RADIUS.md, borderWidth: 1.5, borderColor: 'transparent', backgroundColor: colors.raised,
    },
    segmentItemActive: { borderColor: colors.primary, backgroundColor: colors.primaryBg },
    segmentText: { fontFamily: f.semi, color: colors.textSub, fontSize: 13, textAlign: 'center' },
    segmentTextActive: { color: colors.primary },
    muteRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 6, paddingVertical: 8 },
    muteLabel: { fontFamily: f.semi, color: colors.text, fontSize: 15 },
  }));
}
