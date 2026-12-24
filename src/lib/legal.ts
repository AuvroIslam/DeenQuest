// ── Privacy policy + account deletion ────────────────────────────────
// Google Play requires two things of an app that lets people create accounts:
// a privacy policy, and a way to delete the account — in-app *and* from a
// public web page. Both URLs below are also entered in the Play Console
// (Store listing → Privacy policy, Data safety → Data deletion).
//
// The section text here is what the in-app policy screen renders. docs/
// privacy-policy.html is the same content as a hostable page; edit the two
// together.
//
// The iOS version is free (no Premium, no purchases) and also signs in with
// Apple, so it gets its own wording (IOS_POLICY). Apple rejects apps whose text
// points at another store, so the iOS text never mentions Google Play.

import { Platform } from 'react-native';

/**
 * Hosted copy of the policy, one page per platform (docs/privacy-policy.html
 * and docs/privacy-policy-ios.html). The Android URL is in the Play Console
 * store listing; the iOS one goes in App Store Connect → App Privacy.
 */
export const PRIVACY_POLICY_URL = Platform.OS === 'ios'
  ? 'https://auvroislam.github.io/DeenQuest/privacy-policy-ios.html'
  : 'https://auvroislam.github.io/DeenQuest/privacy-policy.html';

/**
 * Public deletion-request form, for people who cannot open the app. Play's
 * Data safety section wants a URL anyone can reach without signing in — keep
 * the form's "collect email addresses / limit to 1 response" options off.
 */
export const DELETE_ACCOUNT_URL = 'https://forms.gle/XXZd6pvTAGtiYUtW7';

/**
 * Apple's standard licence agreement. App Store subscriptions must link terms
 * of use on the paywall and in the store description; this is the default
 * Apple applies when an app has no EULA of its own.
 */
export const APPLE_EULA_URL = 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';

/** Shown in the policy and used for deletion requests by mail. */
export const CONTACT_EMAIL = 'contact@logarithmstudio.com';

/** Bumped when the policy text changes materially. */
export const POLICY_UPDATED = '22 December 2026';

export interface PolicySection {
  heading: string;
  /** Paragraphs. A line starting with "• " renders as a bullet. */
  body: string[];
}

const ANDROID_POLICY: PolicySection[] = [
  {
    heading: 'The short version',
    body: [
      'DeenQuest keeps your Quran reading progress, your account, and whether you bought Premium, and nothing else. There are no ads, no analytics, no trackers, and nothing is sold or shared for marketing.',
    ],
  },
  {
    heading: 'What we store about you',
    body: [
      '• Your name and email address, from the account you create or the Google account you sign in with.',
      '• Your reading progress, daily streak, XP, chosen plan, and bookmarks.',
      '• Your theme and Quran translation choice, so they follow you to a new phone.',
      'This is held in Google Firebase (Authentication and Cloud Firestore) under your account.',
      'If you continue without an account, the same progress is kept under a random guest ID with no name or email attached. Creating an account later keeps it. If a guest signs in to an account they already had instead, or removes the app, that guest progress is left unused: it has no name or email, and nothing ever reads it again.',
    ],
  },
  {
    heading: 'Your location',
    body: [
      'Prayer times depend on where you are. If you allow it, DeenQuest reads your approximate device location (city level, never your precise position) — or you can search for a city instead and never grant the permission.',
      'If you chose “Use my location”, DeenQuest checks it again while the app is open, so your prayer times and alarms follow you when you travel to another city. It never reads your location in the background.',
      'Your coordinates stay on your phone. They are sent to the Aladhan prayer-time service to calculate your times, and they are never attached to your account or stored on our side.',
    ],
  },
  {
    heading: 'Premium purchases',
    body: [
      'Scrolling the Feed is free. Reading a full story needs DeenQuest Premium, sold as a weekly or monthly subscription (with a free trial the first time you subscribe) or a one-time lifetime purchase.',
      'Google Play takes the payment. We never see your card or payment details. RevenueCat, a subscription service, checks the receipt from Google Play and tells the app whether your account has Premium. It receives your DeenQuest account ID and your purchase history (which product, when, and whether it is active), and nothing else.',
      'You can cancel a subscription at any time in the Google Play Store under Payments & subscriptions.',
    ],
  },
  {
    heading: 'Services DeenQuest talks to',
    body: [
      '• Google Firebase — your account and progress.',
      '• Google Play Billing and RevenueCat (revenuecat.com) — Premium purchases.',
      '• GitHub Pages (github.io) — the stories and pictures in the Feed.',
      '• Aladhan (aladhan.com) — prayer times for your coordinates.',
      '• AlQuran Cloud (alquran.cloud) — Quran text, translation, and transliteration.',
      '• EveryAyah (everyayah.com) — recitation audio.',
      '• Your phone’s built-in map service — to name the city for your location (sent rounded to about 1 km) or to find a city you type.',
      'Each request to these services carries the usual technical details, such as your IP address, which they handle under their own policies.',
    ],
  },
  {
    heading: 'On your device only',
    body: [
      'Your prayer location and settings, cached prayer times, language, recitation speed, the alarms you set, and the stories you liked, saved, or already saw in the Feed are stored on the phone itself. Uninstalling DeenQuest removes them.',
    ],
  },
  {
    heading: 'Deleting your account',
    body: [
      'Open Profile → Delete Account. This permanently removes your account and everything stored with it — progress, streak, XP, and bookmarks. It cannot be undone, and it takes effect immediately. Guests delete their progress the same way.',
      `If you cannot open the app, use the deletion request form linked on our web policy, or write to ${CONTACT_EMAIL} from the address you signed up with. Either way the account is deleted within 30 days.`,
      'Nothing is kept on our side afterwards — there is no backup copy and no retention period. Google Play and RevenueCat keep their record of any purchase under their own policies, as payment records must be kept. Deleting your account does not cancel a subscription; cancel it in the Play Store first.',
    ],
  },
  {
    heading: 'Children',
    body: [
      'DeenQuest is not directed at children under 13, and we do not knowingly collect their data.',
    ],
  },
  {
    heading: 'Changes and contact',
    body: [
      'If this policy changes materially, the updated version will appear here and on the web page above.',
      `Questions: ${CONTACT_EMAIL}`,
    ],
  },
];

const IOS_POLICY: PolicySection[] = ANDROID_POLICY
  .filter((sec) => sec.heading !== 'Premium purchases')
  .map((sec) => {
    switch (sec.heading) {
      case 'The short version':
        return {
          ...sec,
          body: ['DeenQuest keeps your Quran reading progress and your account, and nothing else. There are no ads, no analytics, no trackers, and nothing is sold or shared for marketing.'],
        };
      case 'What we store about you':
        return {
          ...sec,
          body: [
            '• Your name and email address, from the account you create or the Apple or Google account you sign in with. If you hide your email with Sign in with Apple, we only see Apple’s private relay address.',
            ...sec.body.slice(1),
          ],
        };
      case 'Services DeenQuest talks to':
        return {
          ...sec,
          body: [
            '• Google Firebase — your account and progress.',
            '• Apple and Google — only if you choose to sign in with them.',
            ...sec.body.slice(2),
          ],
        };
      case 'Deleting your account':
        return {
          ...sec,
          body: [
            'Open Profile → Delete Account. This permanently removes your account and everything stored with it — progress, streak, XP, and bookmarks — and, if you signed in with Apple, revokes DeenQuest’s access to your Apple ID. It cannot be undone, and it takes effect immediately. Guests delete their progress the same way.',
            sec.body[1],
            'Nothing is kept on our side afterwards — there is no backup copy and no retention period.',
          ],
        };
      default:
        return sec;
    }
  });

export const PRIVACY_POLICY: PolicySection[] = Platform.OS === 'ios' ? IOS_POLICY : ANDROID_POLICY;
