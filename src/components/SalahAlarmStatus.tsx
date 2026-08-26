// ── What sits under the single "Alarm at prayer times" switch ────────
//
// Deliberately quiet. When the alarm can ring properly this is one line saying
// when the next one is; the user has nothing to decide. Permissions only
// surface when something would actually stop the alarm working, and then they
// come with the button that fixes it — never as status for its own sake.

import * as Notifications from 'expo-notifications';
import { Bell, TriangleAlert } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  getReminderStatus,
  nativeRemindersAvailable,
  openExactAlarmSettings,
  refreshReminders,
  type ReminderStatus,
} from '../lib/salah-reminders';
import { useTheme } from '../context/ThemeContext';
import { RADIUS, type AppColors } from '../theme';

function clock(ms: number): string {
  const d = new Date(ms);
  let h = d.getHours();
  const m = d.getMinutes();
  const p = h >= 12 ? 'PM' : 'AM';
  h = h % 12 === 0 ? 12 : h % 12;
  return `${h}:${String(m).padStart(2, '0')} ${p}`;
}



export default function SalahAlarmStatus({
  colors,
  enabled,
}: {
  colors: AppColors;
  enabled: boolean;
}) {
  const styles = React.useMemo(() => makeStyles(colors), [colors]);
  const { t, pn } = useTheme();
  const [status, setStatus] = useState<ReminderStatus | null>(null);
  const [canNotify, setCanNotify] = useState(true);
  const [canAskNotify, setCanAskNotify] = useState(true);

  const check = useCallback(async () => {
    setStatus(await getReminderStatus());
    const perm = await Notifications.getPermissionsAsync().catch(() => null);
    if (perm) {
      setCanNotify(perm.status === 'granted');
      setCanAskNotify(perm.canAskAgain);
    }
  }, []);

  useEffect(() => {
    check();
  }, [check, enabled]);

  // Permissions are granted in system screens, so the only way to notice is to
  // look again on return — and re-arm, since a fresh grant should upgrade the
  // armed alarm immediately rather than at the next prayer.
  useEffect(() => {
    const sub = AppState.addEventListener('change', async (next) => {
      if (next !== 'active') return;
      await refreshReminders().catch(() => {});
      check();
    });
    return () => sub.remove();
  }, [check]);

  const askNotify = useCallback(async () => {
    if (canAskNotify) {
      await Notifications.requestPermissionsAsync().catch(() => {});
      check();
    } else {
      Linking.openSettings().catch(() => {});
    }
  }, [canAskNotify, check]);

  if (!nativeRemindersAvailable() || !status) return null;

  if (!enabled) {
    return <Text style={styles.hint}>{t('st.disabled')}</Text>;
  }

  // Ordered by severity: without notification access nothing shows at all,
  // which matters more than the alarm being a few minutes loose.
  if (!canNotify) {
    return (
      <Problem
        styles={styles}
        colors={colors}
        icon={<TriangleAlert size={14} color={colors.error} />}
        title={t('st.notifOffTitle')}
        detail={t('st.notifOffBody')}
        action={t('st.allowNotif')}
        actionIcon={<Bell size={14} color={colors.primary} />}
        onPress={askNotify}
      />
    );
  }

  if (!status.canScheduleExact) {
    return (
      <Problem
        styles={styles}
        colors={colors}
        icon={<TriangleAlert size={14} color={colors.error} />}
        title={t('st.lateTitle')}
        detail={t('st.lateBody')}
        action={t('st.allowExact')}
        actionIcon={<TriangleAlert size={14} color={colors.primary} />}
        onPress={() => openExactAlarmSettings()}
      />
    );
  }

  return (
    <Text style={styles.hint}>
      {status.armed && status.armedName
        ? t('st.nextIs', {
          name: pn(status.armedName),
          when: t(
            new Date().toDateString() === new Date(status.armedTime).toDateString()
              ? 'st.todayAt' : 'st.tomorrowAt',
            { time: clock(status.armedTime) },
          ),
        })
        : t('st.follows')}
    </Text>
  );
}

function Problem({
  styles, icon, title, detail, action, actionIcon, onPress,
}: {
  styles: ReturnType<typeof makeStyles>;
  colors: AppColors;
  icon: React.ReactNode;
  title: string;
  detail: string;
  action: string;
  actionIcon: React.ReactNode;
  onPress: () => void;
}) {
  return (
    <View style={styles.problem}>
      <View style={styles.problemHead}>
        {icon}
        <Text style={styles.problemTitle}>{title}</Text>
      </View>
      <Text style={styles.problemDetail}>{detail}</Text>
      <Pressable style={styles.cta} onPress={onPress}>
        {actionIcon}
        <Text style={styles.ctaText}>{action}</Text>
      </Pressable>
    </View>
  );
}

function makeStyles(colors: AppColors) {
  return StyleSheet.create({
    hint: {
      color: colors.textMuted, fontSize: 12, lineHeight: 17,
      marginTop: 8, paddingHorizontal: 4,
    },
    problem: {
      borderWidth: 1, borderColor: `${colors.error}55`, borderRadius: RADIUS.md,
      padding: 12, marginTop: 10,
    },
    problemHead: { flexDirection: 'row', alignItems: 'center', gap: 7 },
    problemTitle: { color: colors.error, fontSize: 13, fontWeight: '700' },
    problemDetail: { color: colors.textMuted, fontSize: 11.5, lineHeight: 16, marginTop: 4 },
    cta: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7,
      borderWidth: 1, borderColor: colors.primary, borderRadius: RADIUS.md,
      paddingVertical: 10, marginTop: 10,
    },
    ctaText: { color: colors.primary, fontSize: 13, fontWeight: '700' },
  });
}
