const { withAndroidManifest } = require('expo/config-plugins');

const SET_ALARM = 'android.intent.action.SET_ALARM';

/**
 * Android 11+ package visibility hides other apps unless we declare what we
 * intend to talk to. Without this <queries> entry the "set an alarm" handoff
 * can't resolve the user's clock app and throws ActivityNotFoundException.
 */
module.exports = function withAlarmQueries(config) {
  return withAndroidManifest(config, (cfg) => {
    const { manifest } = cfg.modResults;

    if (!Array.isArray(manifest.queries)) manifest.queries = [];
    if (manifest.queries.length === 0) manifest.queries.push({});

    const queries = manifest.queries[0];
    if (!Array.isArray(queries.intent)) queries.intent = [];

    const declared = queries.intent.some((intent) =>
      (intent.action ?? []).some((a) => a?.$?.['android:name'] === SET_ALARM));

    if (!declared) {
      queries.intent.push({ action: [{ $: { 'android:name': SET_ALARM } }] });
    }

    return cfg;
  });
};
