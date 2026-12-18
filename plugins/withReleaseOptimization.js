const { withAppBuildGradle, withDangerousMod, withGradleProperties } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

/**
 * Turns on R8 for release builds: shrinking, optimisation and obfuscation.
 *
 * Without it, Play Console reports "DEX code optimisation: Low" (obfuscation
 * 1%, optimisation and shrinking blank) and warns that scores under 25% may
 * limit the app's visibility. R8 also cuts the download size.
 *
 * Three pieces, all regenerated-safe (android/ is rebuilt by `expo prebuild`):
 *   1. gradle.properties — minify + shrink resources on in release.
 *   2. app/build.gradle  — the *optimize* default rules. Expo's template uses
 *      proguard-android.txt, which carries -dontoptimize, so R8 would shrink
 *      and obfuscate but never optimise.
 *   3. proguard-rules.pro — keep rules for DeenQuest's own native code.
 *
 * The mapping file goes inside the .aab automatically, so Play's crash
 * reports stay readable.
 */
function withR8Properties(config) {
  return withGradleProperties(config, (cfg) => {
    const set = (key, value) => {
      const existing = cfg.modResults.find((p) => p.type === 'property' && p.key === key);
      if (existing) existing.value = value;
      else cfg.modResults.push({ type: 'property', key, value });
    };
    set('android.enableMinifyInReleaseBuilds', 'true');
    set('android.enableShrinkResourcesInReleaseBuilds', 'true');
    return cfg;
  });
}

function withOptimizeDefaults(config) {
  return withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = cfg.modResults.contents.replace(
      'getDefaultProguardFile("proguard-android.txt")',
      'getDefaultProguardFile("proguard-android-optimize.txt")',
    );
    return cfg;
  });
}

const RULES_MARKER = '# ── DeenQuest (withReleaseOptimization) ──';
const RULES = `
${RULES_MARKER}
# DeenQuest's own native code: the alarm (receiver, ring service, alarm
# screen, React bridge) and the widgets. Tiny next to the libraries, and
# keeping its names makes alarm crash reports readable without a mapping file.
-keep class com.deenquest.mobile.** { *; }

# React Native bridge methods are called by name from JS.
-keepclassmembers class * {
  @com.facebook.react.bridge.ReactMethod *;
}

# Home-screen widgets (react-native-android-widget). The library ships no R8
# rules of its own and widgets cannot be exercised by a smoke test without
# placing one, so it is kept whole rather than trusted to survive shrinking.
-keep class com.reactnativeandroidwidget.** { *; }
`;

function withKeepRules(config) {
  return withDangerousMod(config, [
    'android',
    (cfg) => {
      const file = path.join(cfg.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
      const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
      if (!current.includes(RULES_MARKER)) fs.writeFileSync(file, current + RULES);
      return cfg;
    },
  ]);
}

module.exports = function withReleaseOptimization(config) {
  return withKeepRules(withOptimizeDefaults(withR8Properties(config)));
};
