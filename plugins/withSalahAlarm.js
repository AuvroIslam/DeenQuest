const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod, withMainApplication } = require('expo/config-plugins');

/**
 * Wires up DeenQuest's native salah alarms (see SalahAlarmModule.kt): the
 * prayer-time notifications and the alarms a user sets, which ring until
 * dismissed.
 *
 * The native sources live in plugins/native/alarm (tracked in git) and are
 * copied into the generated android/ tree on every prebuild. Keeping them out
 * of android/ matters because that directory is gitignored and regenerated — a
 * fresh clone or an EAS build would otherwise inject SalahAlarmPackage into
 * MainApplication with no sources present, and fail to compile.
 */
function withSalahAlarmSources(config) {
  return withDangerousMod(config, [
    'android',
    (cfg) => {
      const src = path.join(cfg.modRequest.projectRoot, 'plugins', 'native', 'alarm');
      const dest = path.join(
        cfg.modRequest.platformProjectRoot,
        'app', 'src', 'main', 'java', 'com', 'deenquest', 'mobile', 'alarm',
      );
      // Wipe first: android/ survives between prebuilds, so sources we have
      // since deleted (the old AlarmScheduler / Service / Receiver) would
      // otherwise linger and fail to compile against a manifest that no longer
      // declares them.
      fs.rmSync(dest, { recursive: true, force: true });
      fs.mkdirSync(dest, { recursive: true });
      for (const file of fs.readdirSync(src)) {
        fs.copyFileSync(path.join(src, file), path.join(dest, file));
      }

      // The ringer's last recorded sound before a generated beep: shipped
      // inside the APK, so it plays even when the user's alarm tone is "None",
      // unreadable, or on storage still locked after a reboot.
      const raw = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'raw');
      fs.mkdirSync(raw, { recursive: true });
      fs.copyFileSync(
        path.join(cfg.modRequest.projectRoot, 'assets', 'salah_alarm.wav'),
        path.join(raw, 'salah_alarm.wav'),
      );
      return cfg;
    },
  ]);
}

/**
 * Reconcile, don't just add — the generated manifest persists between
 * prebuilds, so anything we no longer want must be actively removed.
 *
 * Registers SalahReminderReceiver for the alarm plus every event that
 * invalidates an armed alarm: reboot, app update, and clock/timezone/date
 * changes. Without those filters the reminder chain silently dies.
 */
function withSalahAlarmManifest(config) {
  return withAndroidManifest(config, (cfg) => {
    const { manifest } = cfg.modResults;

    const obsoletePermissions = [
      // Deliberately NOT used: USE_EXACT_ALARM is auto-granted but Play
      // restricts it to alarm-clock apps. DeenQuest asks the user instead.
      'android.permission.USE_EXACT_ALARM',
      // DeenQuest rings its own alarms now, so it no longer hands anything to
      // the phone's clock app.
      'com.android.alarm.permission.SET_ALARM',
    ];

    if (!Array.isArray(manifest['uses-permission'])) manifest['uses-permission'] = [];
    manifest['uses-permission'] = manifest['uses-permission'].filter(
      (p) => !obsoletePermissions.includes(p.$?.['android:name'])
    );

    // ...and drop the package-visibility query that existed only to resolve a
    // clock app for that handoff.
    if (Array.isArray(manifest.queries)) {
      for (const q of manifest.queries) {
        if (!Array.isArray(q.intent)) continue;
        q.intent = q.intent.filter(
          (i) => !(i.action ?? []).some(
            (a) => a?.$?.['android:name'] === 'android.intent.action.SET_ALARM'
          )
        );
      }
      manifest.queries = manifest.queries.filter(
        (q) => (q.intent?.length ?? 0) > 0 || Object.keys(q).length > 1
      );
    }

    const required = [
      'android.permission.SCHEDULE_EXACT_ALARM',
      // The alarm rings until dismissed, which means a foreground service
      // holding a MediaPlayer and a partial wake lock.
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
      'android.permission.WAKE_LOCK',
      // Lets the alarm take over the screen the way a clock app does. On
      // Android 14+ this is only auto-granted to alarm/calling apps; when it is
      // not held, Android quietly downgrades to the heads-up notification.
      'android.permission.USE_FULL_SCREEN_INTENT',
    ];
    for (const perm of required) {
      const exists = manifest['uses-permission'].some((p) => p.$?.['android:name'] === perm);
      if (!exists) manifest['uses-permission'].push({ $: { 'android:name': perm } });
    }

    const app = manifest.application?.[0];
    if (!app) return cfg;

    if (!Array.isArray(app.service)) app.service = [];
    // Drop the service the previous alarm implementation registered.
    app.service = app.service.filter(
      (s) => s.$?.['android:name'] !== '.alarm.SalahAlarmService'
    );

    // expo-location ships a background-location foreground service that
    // DeenQuest never starts (location is only read while the app is open).
    // Left in, Play's foreground-service declaration asks to justify a
    // "location" service with a video — so remove it from the merged manifest.
    const LOCATION_SERVICE = 'expo.modules.location.services.LocationTaskService';
    app.service = app.service.filter((s) => s.$?.['android:name'] !== LOCATION_SERVICE);
    app.service.push({ $: { 'android:name': LOCATION_SERVICE, 'tools:node': 'remove' } });
    manifest.$ = { ...(manifest.$ ?? {}), 'xmlns:tools': 'http://schemas.android.com/tools' };

    let ringService = app.service.find(
      (s) => s.$?.['android:name'] === '.alarm.SalahRingService'
    );
    if (!ringService) {
      ringService = {};
      app.service.push(ringService);
    }
    // Direct-boot aware, like the receiver and the alarm screen: an alarm due
    // before the first unlock after a reboot must still ring.
    ringService.$ = {
      'android:name': '.alarm.SalahRingService',
      'android:exported': 'false',
      'android:directBootAware': 'true',
      'android:foregroundServiceType': 'mediaPlayback',
    };

    // The full-screen alarm screen. singleInstance + excludeFromRecents keeps
    // it out of the app's normal back stack and out of Recents, so dismissing
    // the alarm never leaves a stray task behind.
    if (!Array.isArray(app.activity)) app.activity = [];
    let alarmActivity = app.activity.find(
      (a) => a.$?.['android:name'] === '.alarm.SalahAlarmActivity'
    );
    if (!alarmActivity) {
      alarmActivity = {};
      app.activity.push(alarmActivity);
    }
    alarmActivity.$ = {
      'android:name': '.alarm.SalahAlarmActivity',
      'android:exported': 'false',
      'android:launchMode': 'singleInstance',
      'android:excludeFromRecents': 'true',
      'android:directBootAware': 'true',
      'android:showWhenLocked': 'true',
      'android:turnScreenOn': 'true',
      'android:screenOrientation': 'portrait',
      'android:theme': '@android:style/Theme.DeviceDefault.NoActionBar.Fullscreen',
      'android:taskAffinity': '',
    };
    if (!Array.isArray(app.receiver)) app.receiver = [];
    app.receiver = app.receiver.filter(
      (r) => r.$?.['android:name'] !== '.alarm.SalahAlarmReceiver'
    );

    // Update in place: an install carrying an older registration must gain the
    // newer intent filters rather than keep a half-wired receiver.
    let receiver = app.receiver.find(
      (r) => r.$?.['android:name'] === '.alarm.SalahReminderReceiver'
    );
    if (!receiver) {
      receiver = {};
      app.receiver.push(receiver);
    }
    receiver.$ = {
      'android:name': '.alarm.SalahReminderReceiver',
      'android:exported': 'false',
      'android:enabled': 'true',
      'android:directBootAware': 'true',
    };
    receiver['intent-filter'] = [
      {
        action: [
          // Before the first unlock after a reboot — the only boot signal that
          // arrives in time for a Fajr alarm on a phone that restarted overnight.
          { $: { 'android:name': 'android.intent.action.LOCKED_BOOT_COMPLETED' } },
          { $: { 'android:name': 'android.intent.action.BOOT_COMPLETED' } },
          { $: { 'android:name': 'android.intent.action.QUICKBOOT_POWERON' } },
          { $: { 'android:name': 'android.intent.action.MY_PACKAGE_REPLACED' } },
          { $: { 'android:name': 'android.intent.action.TIME_SET' } },
          { $: { 'android:name': 'android.intent.action.TIMEZONE_CHANGED' } },
          { $: { 'android:name': 'android.intent.action.DATE_CHANGED' } },
          // Revoking exact-alarm access makes Android cancel our alarms, so we
          // must be told in order to re-arm inexactly instead of going silent.
          {
            $: {
              'android:name':
                'android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED',
            },
          },
        ],
      },
    ];

    return cfg;
  });
}

function withSalahAlarmPackage(config) {
  return withMainApplication(config, (cfg) => {
    let contents = cfg.modResults.contents;

    const importStatement = 'import com.deenquest.mobile.alarm.SalahAlarmPackage';
    if (!contents.includes(importStatement)) {
      contents = contents.replace(
        'import expo.modules.ApplicationLifecycleDispatcher',
        `${importStatement}\nimport expo.modules.ApplicationLifecycleDispatcher`
      );
    }

    const packageRegistration = 'add(SalahAlarmPackage())';
    if (!contents.includes(packageRegistration)) {
      contents = contents.replace(
        '// add(MyReactNativePackage())',
        `add(SalahAlarmPackage())`
      );
    }

    // The alarm can start this process before the first unlock after a
    // reboot, when React Native cannot run. Hold its start-up until unlock
    // (see SalahDirectBoot.kt).
    const directBootImport = 'import com.deenquest.mobile.alarm.SalahDirectBoot';
    if (!contents.includes(directBootImport)) {
      contents = contents.replace(importStatement, `${importStatement}\n${directBootImport}`);
    }
    const eagerInit = /\n(\s*)loadReactNative\(this\)\n\s*ApplicationLifecycleDispatcher\.onApplicationCreate\(this\)/;
    if (!contents.includes('SalahDirectBoot.runWhenUnlocked')) {
      contents = contents.replace(eagerInit, (_, indent) =>
        `\n${indent}SalahDirectBoot.runWhenUnlocked(this) {\n` +
        `${indent}  loadReactNative(this)\n` +
        `${indent}  ApplicationLifecycleDispatcher.onApplicationCreate(this)\n` +
        `${indent}}`
      );
    }

    cfg.modResults.contents = contents;
    return cfg;
  });
}

module.exports = function withSalahAlarm(config) {
  config = withSalahAlarmSources(config);
  config = withSalahAlarmManifest(config);
  config = withSalahAlarmPackage(config);
  return config;
};
