const { getDefaultConfig } = require('expo/metro-config');
const config = getDefaultConfig(__dirname);

// Firebase JS SDK v10 ships CommonJS files with a .cjs extension.
config.resolver.sourceExts.push('cjs');

// Package "exports" stay ON (SDK 58 / RN 0.88 need them: react-native and
// @react-native/* resolve internal modules only through their exports maps),
// but Firebase v10 resolves its dual CJS/ESM structure wrongly with them on
// ("Component auth has not been registered yet"). So Firebase alone resolves
// the classic way, exactly as the whole app did up to SDK 54.
const isFirebase = (name) =>
  name === 'firebase' || name.startsWith('firebase/') || name.startsWith('@firebase/');

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (isFirebase(moduleName)) {
    return context.resolveRequest(
      { ...context, unstable_enablePackageExports: false },
      moduleName,
      platform,
    );
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
