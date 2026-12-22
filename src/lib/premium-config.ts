// RevenueCat settings for DeenQuest Premium.
//
// The Android key is RevenueCat's *public* SDK key (it starts with "goog_");
// it is meant to ship inside the app, so it lives here rather than in .env
// (which scripts/sync-firebase-config.mjs regenerates).
//
// Until the key is filled in, the paywall shows the plans but purchases are
// switched off, and full stories stay locked.

export const REVENUECAT_ANDROID_KEY = 'goog_yaDSHfcGRtFGqMNdyuTjKgSKHdm';

// iOS has no key on purpose: the iOS version is completely free (ALL_FREE in
// context/PremiumContext.tsx), so RevenueCat is never configured there.

/** The RevenueCat entitlement both products unlock. */
export const PREMIUM_ENTITLEMENT = 'premium';

/** Shown on the paywall until real store prices load (Play's US prices). */
export const FALLBACK_PRICES = { weekly: '$0.69', monthly: '$1.99', lifetime: '$9.99' };

/**
 * Play products, for setting up RevenueCat:
 *   subscription `premium` — base plans `weekly` and `monthly`, each with a
 *     3-day free trial offer for people who never had `premium`
 *   one-time product `premium_lifetime` (purchase option `lifetime`)
 * Offering `default`: $rc_weekly, $rc_monthly, $rc_lifetime → entitlement `premium`.
 */
