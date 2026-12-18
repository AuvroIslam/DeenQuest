// RevenueCat settings for DeenQuest Premium.
//
// The Android key is RevenueCat's *public* SDK key (it starts with "goog_");
// it is meant to ship inside the app, so it lives here rather than in .env
// (which scripts/sync-firebase-config.mjs regenerates).
//
// Until the key is filled in, the paywall shows the plans but purchases are
// switched off, and full stories stay locked.

export const REVENUECAT_ANDROID_KEY = '';

/** The RevenueCat entitlement both products unlock. */
export const PREMIUM_ENTITLEMENT = 'premium';

/** Shown on the paywall until real store prices load. */
export const FALLBACK_PRICES = { monthly: '$2.00', lifetime: '$10.00' };
