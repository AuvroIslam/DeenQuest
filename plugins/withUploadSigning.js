const fs = require('fs');
const path = require('path');
const { withAppBuildGradle, withGradleProperties } = require('expo/config-plugins');

/**
 * Signs release builds with the real upload keystore instead of the debug key.
 *
 * Expo's template ships `release { signingConfig signingConfigs.debug }`, which
 * produces an APK Google Play will refuse and that testers cannot upgrade from
 * a Play install. This points it at deenquest-upload.keystore instead.
 *
 * The password is read from credentials.json — the same file EAS uses — which
 * is git-ignored. Nothing secret lives in this plugin, and the values it writes
 * land in android/gradle.properties, which is git-ignored along with android/.
 *
 * When credentials.json is absent (a fresh clone, or CI without the key) the
 * plugin does nothing and release builds fall back to debug signing, so the
 * project still builds for anyone who does not hold the key.
 */

const PROP_STORE_FILE = 'DEENQUEST_UPLOAD_STORE_FILE';
const PROP_STORE_PASSWORD = 'DEENQUEST_UPLOAD_STORE_PASSWORD';
const PROP_KEY_ALIAS = 'DEENQUEST_UPLOAD_KEY_ALIAS';
const PROP_KEY_PASSWORD = 'DEENQUEST_UPLOAD_KEY_PASSWORD';

function readKeystoreConfig(projectRoot) {
  const credentialsPath = path.join(projectRoot, 'credentials.json');
  if (!fs.existsSync(credentialsPath)) return null;

  try {
    const parsed = JSON.parse(fs.readFileSync(credentialsPath, 'utf8'));
    const keystore = parsed?.android?.keystore;
    if (!keystore?.keystorePath) return null;

    // Gradle needs an absolute path: its working directory is android/app,
    // not the project root that credentials.json is written relative to.
    const storeFile = path.resolve(projectRoot, keystore.keystorePath);
    if (!fs.existsSync(storeFile)) {
      console.warn(
        `[withUploadSigning] ${keystore.keystorePath} is missing — release builds will use the debug key.`
      );
      return null;
    }

    return {
      storeFile: storeFile.replace(/\\/g, '/'), // Gradle dislikes Windows separators
      storePassword: keystore.keystorePassword,
      keyAlias: keystore.keyAlias,
      keyPassword: keystore.keyPassword,
    };
  } catch (e) {
    console.warn(`[withUploadSigning] Could not read credentials.json: ${e.message}`);
    return null;
  }
}

function withUploadGradleProperties(config, keystore) {
  return withGradleProperties(config, (cfg) => {
    const set = (key, value) => {
      cfg.modResults = cfg.modResults.filter(
        (item) => !(item.type === 'property' && item.key === key)
      );
      cfg.modResults.push({ type: 'property', key, value });
    };
    set(PROP_STORE_FILE, keystore.storeFile);
    set(PROP_STORE_PASSWORD, keystore.storePassword);
    set(PROP_KEY_ALIAS, keystore.keyAlias);
    set(PROP_KEY_PASSWORD, keystore.keyPassword);
    return cfg;
  });
}

function withUploadBuildGradle(config) {
  return withAppBuildGradle(config, (cfg) => {
    let contents = cfg.modResults.contents;

    // Declare the signing config next to the debug one Expo already writes.
    if (!contents.includes('upload {')) {
      contents = contents.replace(
        /signingConfigs \{\s*\n(\s*)debug \{/,
        (match, indent) =>
          `signingConfigs {\n${indent}upload {\n` +
          `${indent}    storeFile file(${PROP_STORE_FILE})\n` +
          `${indent}    storePassword ${PROP_STORE_PASSWORD}\n` +
          `${indent}    keyAlias ${PROP_KEY_ALIAS}\n` +
          `${indent}    keyPassword ${PROP_KEY_PASSWORD}\n` +
          `${indent}}\n${indent}debug {`
      );
    }

    // Point release at it. Reconcile rather than skip: android/ persists
    // between prebuilds, so a tree still carrying the debug default must be
    // actively corrected.
    contents = contents.replace(
      /(release \{[\s\S]*?)signingConfig signingConfigs\.debug/,
      '$1signingConfig signingConfigs.upload'
    );

    cfg.modResults.contents = contents;
    return cfg;
  });
}

module.exports = function withUploadSigning(config) {
  const keystore = readKeystoreConfig(config._internal?.projectRoot ?? process.cwd());
  if (!keystore) return config; // no key on this machine — keep debug signing

  config = withUploadGradleProperties(config, keystore);
  config = withUploadBuildGradle(config);
  return config;
};
