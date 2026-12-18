// ── Privacy policy + account deletion ────────────────────────────────
// Google Play requires two things of an app that lets people create accounts:
// a privacy policy, and a way to delete the account — in-app *and* from a
// public web page. Both URLs below are also entered in the Play Console
// (Store listing → Privacy policy, Data safety → Data deletion).
//
// The section text here is what the in-app policy screen renders. docs/
// privacy-policy.html is the same content as a hostable page; edit the two
// together.

/** Hosted copy of the policy. Also goes in the Play Console store listing. */
export const PRIVACY_POLICY_URL =
  'https://auvroislam.github.io/DeenQuest/privacy-policy.html';

/**
 * Public deletion-request form, for people who cannot open the app. Play's
 * Data safety section wants a URL anyone can reach without signing in — keep
 * the form's "collect email addresses / limit to 1 response" options off.
 */
export const DELETE_ACCOUNT_URL = 'https://forms.gle/XXZd6pvTAGtiYUtW7';

/** Shown in the policy and used for deletion requests by mail. */
export const CONTACT_EMAIL = 'contact@logarithmstudio.com';

/** Bumped when the policy text changes materially. */
export const POLICY_UPDATED = '23 August 2026';

export interface PolicySection {
  heading: string;
  /** Paragraphs. A line starting with "• " renders as a bullet. */
  body: string[];
}

export const PRIVACY_POLICY: PolicySection[] = [
  {
    heading: 'The short version',
    body: [
      'DeenQuest keeps your Quran reading progress and your account, and nothing else. There are no ads, no analytics, no trackers, and nothing is sold or shared for marketing.',
    ],
  },
  {
    heading: 'What we store about you',
    body: [
      '• Your name and email address, from the account you create or the Google account you sign in with.',
      '• Your reading progress, daily streak, XP, chosen plan, and bookmarks.',
      'This is held in Google Firebase (Authentication and Cloud Firestore) under your account.',
    ],
  },
  {
    heading: 'Your location',
    body: [
      'Prayer times depend on where you are. If you allow it, DeenQuest reads your device location — or you can search for a city instead and never grant the permission.',
      'If you chose “Use my location”, DeenQuest checks it again while the app is open, so your prayer times and alarms follow you when you travel to another city. It never reads your location in the background.',
      'Your coordinates stay on your phone. They are sent to the Aladhan prayer-time service to calculate your times, and they are never attached to your account or stored on our side.',
    ],
  },
  {
    heading: 'Services DeenQuest talks to',
    body: [
      '• Google Firebase — your account and progress.',
      '• Aladhan (aladhan.com) — prayer times for your coordinates.',
      '• AlQuran Cloud (alquran.cloud) — Quran text, translation, and transliteration.',
      '• EveryAyah (everyayah.com) — recitation audio.',
      'Each request to these services carries the usual technical details, such as your IP address, which they handle under their own policies.',
    ],
  },
  {
    heading: 'On your device only',
    body: [
      'Your prayer location and settings, cached prayer times, theme, recitation speed, and the alarms you set are stored on the phone itself. Uninstalling DeenQuest removes them.',
    ],
  },
  {
    heading: 'Deleting your account',
    body: [
      'Open Profile → Delete Account. This permanently removes your account and everything stored with it — progress, streak, XP, and bookmarks. It cannot be undone, and it takes effect immediately.',
      `If you cannot open the app, use the deletion request form linked on our web policy, or write to ${CONTACT_EMAIL} from the address you signed up with. Either way the account is deleted within 30 days.`,
      'Nothing is kept afterwards — there is no backup copy and no retention period.',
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
