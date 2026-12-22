// The iOS version is completely free (ALL_FREE in src/context/PremiumContext.tsx),
// so RevenueCat's native SDK is left out of the iOS build. Its JS still imports
// safely: react-native-purchases only touches the native module when called,
// and PremiumContext never calls it on iOS. Android links it as usual.
module.exports = {
  dependencies: {
    'react-native-purchases': {
      platforms: { ios: null },
    },
  },
};
