// ── App language (English / বাংলা) ───────────────────────────────────
//
// One flat dictionary keyed by `screen.thing`. English is the source of truth:
// `BN` is typed as Record<StringKey, string>, so a key added to English without
// a Bangla counterpart is a compile error rather than a silent English string
// leaking into a Bangla screen.
//
// What is NOT translated, deliberately:
//   - Surah names, ayah translations, and the Hijri date come from the APIs in
//     their own language. A Bangla reader picks a Bangla *Quran* translation
//     (bn.bengali) separately, in Settings → Translation.
//   - The privacy policy, which is a legal document kept in one language.
//
// Digits stay Latin everywhere, including inside Bangla strings: prayer times,
// countdowns, and XP are rendered by other code paths, and mixing ১২:৩০ with
// 12:30 on the same screen reads worse than staying consistent.

import AsyncStorage from '@react-native-async-storage/async-storage';
import type { PrayerName } from '../services/prayer-api';

export type Lang = 'en' | 'bn';

export const LANGUAGES: { id: Lang; label: string; native: string }[] = [
  { id: 'en', label: 'English', native: 'English' },
  { id: 'bn', label: 'Bangla', native: 'বাংলা' },
];

export const DEFAULT_LANG: Lang = 'en';
export const LANG_KEY = '@deenquest/language';

const EN = {
  // ── Common ────────────────────────────────────────────────────────
  'common.tryAgain': 'Try again',
  'common.cancel': 'Cancel',
  'common.days': 'days',
  'common.min': 'min',

  // ── Onboarding ────────────────────────────────────────────────────
  'ob.title1': 'Finish the Quran,\n5 minutes a day',
  'ob.sub1': 'Read or listen to a little every day and complete the whole Quran, one session at a time.',
  'ob.title2': 'Read, Listen\n& Understand',
  'ob.sub2': 'Every ayah with Arabic, meaning and pronunciation, plus authentic recitation.',
  'ob.title3': 'Never Miss\na Prayer',
  'ob.sub3': 'Accurate salah times for your location, adhan reminders, and home-screen widgets.',
  'ob.next': 'Next',
  'ob.start': 'Get Started',
  'ob.skip': 'Skip',

  // ── Auth ──────────────────────────────────────────────────────────
  'auth.welcomeBack': 'Welcome back',
  'auth.createTagline': 'Create your account',
  'auth.name': 'Full name',
  'auth.email': 'Email address',
  'auth.password': 'Password',
  'auth.signIn': 'Sign In',
  'auth.signUp': 'Sign Up',
  'auth.create': 'Create Account',
  'auth.or': 'or',
  'auth.google': 'Continue with Google',
  'auth.noAccount': "Don't have an account?",
  'auth.haveAccount': 'Already have an account?',
  // Split around the tappable policy link, so each language can put the link
  // where its grammar wants it.
  'auth.agreeBefore': 'I agree to the ',
  'auth.agreeAfter': '',
  'auth.noticeBefore': 'By continuing you agree to the ',
  'auth.noticeAfter': '',
  'auth.errFields': 'Please fill in all fields.',
  'auth.errName': 'Please enter your name.',
  'auth.errPassword': 'Password must be at least 6 characters.',
  'auth.errAccept': 'Please accept the Privacy Policy to continue.',
  'auth.errEmailInUse': 'This email is already registered.',
  'auth.errUserNotFound': 'No account found with this email.',
  'auth.errWrongPassword': 'Incorrect password.',
  'auth.errInvalidEmail': 'Please enter a valid email address.',
  'auth.errInvalidCredential': 'Incorrect email or password.',
  'auth.errTooMany': 'Too many attempts. Please try again later.',
  'auth.errGeneric': 'Something went wrong. Please try again.',
  'auth.errGoogleProgress': 'Sign-in already in progress.',
  'auth.errGooglePlay': 'Google Play Services not available.',
  'auth.errGoogleFailed': 'Google sign-in failed. Please try again.',

  // ── Goal setup ────────────────────────────────────────────────────
  'goal.bubble': 'Assalamu Alaykum! How much time can you give the Quran each day?',
  'goal.step': 'Your daily habit',
  'goal.title': 'How much time per day?',
  'goal.subtitle': 'Read or listen a little each day and finish the whole Quran, one session at a time.',
  'goal.light': 'Light',
  'goal.regular': 'Regular',
  'goal.intensive': 'Intensive',
  'goal.est5': '~16 ayahs a day, finish in ~1 year',
  'goal.est10': '~24 ayahs a day, finish in ~8½ months',
  'goal.est15': '~30 ayahs a day, finish in ~7 months',

  // ── Home ──────────────────────────────────────────────────────────
  'home.salaam': 'Assalamu Alaikum',
  'home.streak': 'STREAK',
  'home.xp': 'XP',
  'home.quranFinish': 'Quran Finish',
  'home.sessionOne': '1 session today',
  'home.sessionMany': '{n} sessions today',
  'home.readMore': 'Read a little more?',
  'home.todaysReading': "Today's Reading",
  'home.readMoreSub': 'You already read today — keep the momentum going.',
  'home.readingSub': 'A few ayahs a day — finish the whole Quran.',
  'home.ayah': 'Ayah {n}',
  'home.keepGoing': 'Keep Going',
  'home.beginNow': 'Begin Now',
  'home.endsAt': '{name} ENDS AT',
  'home.remaining': '{time} remaining',
  'home.started': 'Started {time}',
  'home.nextPrayer': 'NEXT PRAYER',
  'home.in': 'in {time}',
  'home.prayerTimes': 'Prayer Times',
  'home.setLocation': 'Set your location to see salah times',

  // ── Quran reader ──────────────────────────────────────────────────
  'quran.title': 'Quran',
  'quran.surahCount': '114 Surahs',
  'quran.search': 'Search surah name or number…',
  'quran.listFailed': "Couldn't load surahs. Check your connection.",
  'quran.loadingSurah': 'Loading surah…',
  'quran.surahFailed': "Couldn't load this surah. Check your connection.",
  'quran.ayahCount': '{n} ayahs',
  'quran.meaning': 'Meaning',
  'quran.save': 'Save',
  'quran.saved': 'Saved',
  'quran.speedA11y': 'Recitation speed {rate}. Tap to change.',

  // ── Reading session ───────────────────────────────────────────────
  'rs.header': 'Daily Reading',
  'rs.done': 'MashaAllah!',
  'rs.doneSub': "You completed today's reading. A little every day — and you finish the Quran.",
  'rs.dayStreak': 'DAY STREAK',
  'rs.xpEarned': 'XP EARNED',
  'rs.backHome': 'Back to Home',
  'rs.another': 'Read another session',
  'rs.loading': 'Loading Quran…',
  'rs.failed': 'Could not load ayahs. Check your connection.',
  'rs.title': "Today's Reading",
  'rs.range': '{surah} · Ayahs {from}–{to}',
  'rs.markRead': 'Mark as read',
  'rs.complete': 'Complete Session',

  // ── Bookmarks ─────────────────────────────────────────────────────
  'bm.title': 'Save Bookmark',
  'bm.addTo': 'Add to collection',
  'bm.default': 'Default',
  'bm.new': 'New collection…',
  'bm.name': 'Collection name',
  'bm.saveFailed': "Couldn't save this bookmark. Please try again.",

  // ── Salah ─────────────────────────────────────────────────────────
  'salah.title': 'Salah',
  'salah.next': 'NEXT PRAYER',
  'salah.nextTomorrow': 'NEXT PRAYER (TOMORROW)',
  'salah.nowEnds': '{name} now · ends {time}',
  'salah.preferredUntil': 'Preferred until {time}',
  'salah.avoid': 'Avoid {from} – {to} ({reason})',
  'salah.in': 'in {time}',
  'salah.loadFailed': "Couldn't load prayer times.",
  'salah.source': 'Times from Aladhan · {method}',
  'salah.alarmSetA11y': 'Alarm set for {name} at {time}',
  'salah.alarmSetForA11y': 'Set an alarm for {name}',
  // Discouraged (makruh) periods
  'makruh.sunrise': 'sunrise',
  'makruh.zenith': 'midday sun',
  'makruh.sunset': 'sunset',
  'makruh.nowSunrise': 'Prayer is discouraged until the sun has risen',
  'makruh.nowZenith': 'Prayer is discouraged until Dhuhr begins',
  'makruh.nowSunset': 'Prayer is discouraged until the sun has set',
  // Location setup
  'salah.setupTitle': 'Set your location',
  'salah.setupSub': 'Prayer times depend on where you are.',
  'salah.useLocation': 'Use my location',
  'salah.orCity': 'or search your city',
  'salah.cityHint': 'e.g. Dhaka, London, Cairo…',
  'salah.cityFailed': "Couldn't find that location. Try a nearby city, or enable GPS.",
  // Settings sheet
  'salah.settings': 'Prayer Settings',
  'salah.location': 'Location',
  'salah.useCurrent': 'Use my current location',
  'salah.searchCity': 'Search a city…',
  'salah.method': 'Calculation method',
  'salah.madhab': 'Asr calculation (madhab)',
  'salah.notifications': 'Prayer notifications',
  'salah.notifyAt': 'Notify at prayer times',

  // ── Reminder status ───────────────────────────────────────────────
  'st.disabled': 'You will not be notified when prayer times arrive.',
  'st.notifOffTitle': 'Notifications are turned off',
  'st.notifOffBody': 'Android will not show prayer reminders until you allow DeenQuest to send notifications.',
  'st.allowNotif': 'Allow notifications',
  'st.lateTitle': 'Reminders may arrive late',
  'st.lateBody': 'Prayer times change every day. Android needs permission to schedule exact alarms so reminders and your alarms arrive on time.',
  'st.allowExact': 'Allow exact alarms',
  'st.nextIs': 'Next: {name} {when}',
  'st.todayAt': 'today at {time}',
  'st.tomorrowAt': 'tomorrow at {time}',
  'st.follows': 'Notifies at each prayer time, following them as they change.',

  // ── Alarm sheet ───────────────────────────────────────────────────
  'pa.title': 'Alarm for {name}',
  'pa.window': 'Window today {from} – {to}',
  'pa.afterStart': '{n} min after {name} starts',
  'pa.beforeEnd': '{n} min before {end}',
  'pa.endAsr': 'forbidden time',
  'pa.endIsha': 'Isha preferred time',
  'pa.endOther': '{name} ends',
  'pa.lastChance': '{n} min before Isha ends',
  'pa.today': '{time} today',
  'pa.midWindow': 'mid-window · {name} is short today',
  'pa.set': 'Set alarm',
  'pa.move': 'Move alarm',
  'pa.dynamic': 'Repeats daily · follows {name} as its time shifts',
  'pa.turnOff': 'Turn off {name} alarm',
  'pa.blockedTitle': 'Android is blocking alarms',
  'pa.blockedBody': 'Without “Alarms & reminders”, this will not ring.',
  'pa.allow': 'Allow alarms & reminders',
  'pa.tooShort': 'This window is too short to place an alarm in.',
  'pa.a11y': 'Alarm placement for {name}',

  // ── Profile ───────────────────────────────────────────────────────
  'pr.title': 'Profile',
  'pr.subtitle': 'Keep going, keep growing',
  'pr.myAccount': 'My Account',
  'pr.level': 'Level {n}',
  'pr.badges': 'BADGES',
  'pr.planTitle': 'Daily Plan',
  'pr.planSub': 'Small steps, big rewards',
  'pr.perDay': 'min/day',
  'pr.timeToFinish': 'Time to finish Quran',
  'pr.atPace': 'at your current pace',
  'pr.settings': 'Settings',
  'pr.darkMode': 'Dark Mode',
  'pr.haptics': 'Haptic Feedback',
  'pr.translation': 'Translation',
  'pr.translationPicker': 'Translation Language',
  'pr.language': 'Language',
  'pr.languagePicker': 'App Language',
  'pr.privacy': 'Privacy Policy',
  'pr.yourBadges': 'Your Badges',
  'pr.bookmarks': 'Bookmarks',
  'pr.viewAll': 'View all  ›',
  'pr.showLess': 'Show less',
  'pr.noBookmarks': 'No bookmarks yet — save an ayah while reading.',
  'pr.signOut': 'Sign Out',
  'pr.signOutQ': 'Sign Out?',
  'pr.signOutBody': "You'll need to sign in again to access your progress and streak.",
  'pr.signOutYes': 'Yes, Sign Out',
  'pr.delete': 'Delete Account',
  'pr.deleteQ': 'Delete Account?',
  'pr.deleteBody': 'Your account, reading progress, streak, XP, and bookmarks are permanently deleted. This cannot be undone.',
  'pr.deletePassword': 'Confirm your password',
  'pr.deleteGoogleHint': 'You may be asked to confirm with Google first.',
  'pr.deleteConfirm': 'Delete my account',
  'pr.deleteWeb': 'Request deletion on the web instead',
  'pr.deleteNeedPassword': 'Enter your password to confirm.',
  'pr.deleteWrongPassword': 'That password is not correct.',
  'pr.deleteTooMany': 'Too many attempts. Try again in a few minutes.',
  'pr.deleteOffline': 'No connection. Try again once you are online.',
  'pr.deleteCancelled': 'Cancelled — nothing was deleted.',
  'pr.deleteFailed': 'Could not delete the account. Please try again.',
  // Levels
  'level.1': 'Seeker',
  'level.2': 'Student',
  'level.3': 'Reader',
  'level.4': 'Reciter',
  'level.5': 'Devoted',
  'level.6': 'Hafidh',
  // Badges
  'badge.first': 'First Session',
  'badge.streak3': '3-Day Streak',
  'badge.xp100': '100 XP',
  'badge.streak7': 'Week Warrior',
  'badge.xp500': '500 XP',
  'badge.streak30': 'Month Strong',

  // ── Privacy sheet ─────────────────────────────────────────────────
  'policy.title': 'Privacy Policy',
  'policy.updated': 'Last updated {date}',
  'policy.web': 'View this policy on the web',

  // ── Widgets ───────────────────────────────────────────────────────
  'widget.title': 'DeenQuest — Prayer Times',
  'widget.next': 'NEXT PRAYER',
  'widget.setLocation': 'Tap to set your location',
  'widget.openApp': 'Open DeenQuest',
  'widget.setLocationShort': 'Set your location',
  'widget.myLocation': 'My location',
  'widget.ends': 'ends',
  'widget.noPrayerNow': 'No prayer now · until {time}',
  'widget.noPrayer': 'No prayer {from} – {to} · {reason}',
} as const;

export type StringKey = keyof typeof EN;

const BN: Record<StringKey, string> = {
  'common.tryAgain': 'আবার চেষ্টা করুন',
  'common.cancel': 'বাতিল',
  'common.days': 'দিন',
  'common.min': 'মিনিট',

  'ob.title1': 'দিনে ৫ মিনিটে\nকুরআন খতম করুন',
  'ob.sub1': 'প্রতিদিন একটু পড়ুন বা শুনুন — এক সেশন করে পুরো কুরআন শেষ করুন।',
  'ob.title2': 'পড়ুন, শুনুন\nও বুঝুন',
  'ob.sub2': 'প্রতিটি আয়াত আরবি, অর্থ ও উচ্চারণসহ, সঙ্গে বিশুদ্ধ তিলাওয়াত।',
  'ob.title3': 'কোনো নামাজ\nআর ছুটবে না',
  'ob.sub3': 'আপনার অবস্থান অনুযায়ী সঠিক নামাজের সময়, আজানের রিমাইন্ডার ও হোম স্ক্রিন উইজেট।',
  'ob.next': 'পরবর্তী',
  'ob.start': 'শুরু করুন',
  'ob.skip': 'এড়িয়ে যান',

  'auth.welcomeBack': 'আবার স্বাগতম',
  'auth.createTagline': 'আপনার অ্যাকাউন্ট তৈরি করুন',
  'auth.name': 'পুরো নাম',
  'auth.email': 'ইমেইল ঠিকানা',
  'auth.password': 'পাসওয়ার্ড',
  'auth.signIn': 'সাইন ইন',
  'auth.signUp': 'সাইন আপ',
  'auth.create': 'অ্যাকাউন্ট তৈরি করুন',
  'auth.or': 'অথবা',
  'auth.google': 'গুগল দিয়ে চালিয়ে যান',
  'auth.noAccount': 'অ্যাকাউন্ট নেই?',
  'auth.haveAccount': 'আগে থেকেই অ্যাকাউন্ট আছে?',
  'auth.agreeBefore': 'আমি ',
  'auth.agreeAfter': '-তে সম্মত',
  'auth.noticeBefore': 'চালিয়ে গেলে আপনি ',
  'auth.noticeAfter': '-তে সম্মত হচ্ছেন',
  'auth.errFields': 'সবগুলো ঘর পূরণ করুন।',
  'auth.errName': 'আপনার নাম লিখুন।',
  'auth.errPassword': 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।',
  'auth.errAccept': 'চালিয়ে যেতে গোপনীয়তা নীতিতে সম্মতি দিন।',
  'auth.errEmailInUse': 'এই ইমেইল দিয়ে আগেই অ্যাকাউন্ট করা আছে।',
  'auth.errUserNotFound': 'এই ইমেইলে কোনো অ্যাকাউন্ট পাওয়া যায়নি।',
  'auth.errWrongPassword': 'পাসওয়ার্ড সঠিক নয়।',
  'auth.errInvalidEmail': 'সঠিক ইমেইল ঠিকানা লিখুন।',
  'auth.errInvalidCredential': 'ইমেইল বা পাসওয়ার্ড সঠিক নয়।',
  'auth.errTooMany': 'অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।',
  'auth.errGeneric': 'কিছু একটা ভুল হয়েছে। আবার চেষ্টা করুন।',
  'auth.errGoogleProgress': 'সাইন-ইন ইতিমধ্যে চলছে।',
  'auth.errGooglePlay': 'গুগল প্লে সার্ভিসেস পাওয়া যাচ্ছে না।',
  'auth.errGoogleFailed': 'গুগল সাইন-ইন ব্যর্থ হয়েছে। আবার চেষ্টা করুন।',

  'goal.bubble': 'আসসালামু আলাইকুম! প্রতিদিন কুরআনের জন্য কতটা সময় দিতে পারবেন?',
  'goal.step': 'আপনার দৈনিক অভ্যাস',
  'goal.title': 'প্রতিদিন কতটা সময়?',
  'goal.subtitle': 'প্রতিদিন একটু পড়ুন বা শুনুন — এক সেশন করে পুরো কুরআন শেষ করুন।',
  'goal.light': 'হালকা',
  'goal.regular': 'নিয়মিত',
  'goal.intensive': 'নিবিড়',
  'goal.est5': 'দিনে ~১৬ আয়াত, শেষ হবে ~১ বছরে',
  'goal.est10': 'দিনে ~২৪ আয়াত, শেষ হবে ~৮½ মাসে',
  'goal.est15': 'দিনে ~৩০ আয়াত, শেষ হবে ~৭ মাসে',

  'home.salaam': 'আসসালামু আলাইকুম',
  'home.streak': 'স্ট্রিক',
  'home.xp': 'XP',
  'home.quranFinish': 'কুরআন খতম',
  'home.sessionOne': 'আজ ১টি সেশন',
  'home.sessionMany': 'আজ {n}টি সেশন',
  'home.readMore': 'আরেকটু পড়বেন?',
  'home.todaysReading': 'আজকের পড়া',
  'home.readMoreSub': 'আজ আপনি পড়ে ফেলেছেন — ধারাটা ধরে রাখুন।',
  'home.readingSub': 'দিনে কয়েকটি আয়াত — পুরো কুরআন শেষ করুন।',
  'home.ayah': 'আয়াত {n}',
  'home.keepGoing': 'চালিয়ে যান',
  'home.beginNow': 'শুরু করুন',
  'home.endsAt': '{name} শেষ হবে',
  'home.remaining': 'আর {time} বাকি',
  'home.started': 'শুরু হয়েছে {time}',
  'home.nextPrayer': 'পরবর্তী নামাজ',
  'home.in': '{time} পরে',
  'home.prayerTimes': 'নামাজের সময়',
  'home.setLocation': 'নামাজের সময় দেখতে আপনার অবস্থান দিন',

  'quran.title': 'কুরআন',
  'quran.surahCount': '১১৪টি সূরা',
  'quran.search': 'সূরার নাম বা নম্বর খুঁজুন…',
  'quran.listFailed': 'সূরার তালিকা লোড করা যায়নি। ইন্টারনেট সংযোগ দেখুন।',
  'quran.loadingSurah': 'সূরা লোড হচ্ছে…',
  'quran.surahFailed': 'এই সূরাটি লোড করা যায়নি। ইন্টারনেট সংযোগ দেখুন।',
  'quran.ayahCount': '{n} আয়াত',
  'quran.meaning': 'অর্থ',
  'quran.save': 'সেভ',
  'quran.saved': 'সেভ হয়েছে',
  'quran.speedA11y': 'তিলাওয়াতের গতি {rate}। বদলাতে চাপ দিন।',

  'rs.header': 'দৈনিক পড়া',
  'rs.done': 'মাশাআল্লাহ!',
  'rs.doneSub': 'আপনি আজকের পড়া শেষ করেছেন। প্রতিদিন একটু করে — এভাবেই কুরআন খতম হয়।',
  'rs.dayStreak': 'দিনের স্ট্রিক',
  'rs.xpEarned': 'অর্জিত XP',
  'rs.backHome': 'হোমে ফিরুন',
  'rs.another': 'আরেকটি সেশন পড়ুন',
  'rs.loading': 'কুরআন লোড হচ্ছে…',
  'rs.failed': 'আয়াত লোড করা যায়নি। ইন্টারনেট সংযোগ দেখুন।',
  'rs.title': 'আজকের পড়া',
  'rs.range': '{surah} · আয়াত {from}–{to}',
  'rs.markRead': 'পড়া হয়েছে',
  'rs.complete': 'সেশন সম্পন্ন করুন',

  'bm.title': 'বুকমার্ক সেভ করুন',
  'bm.addTo': 'কালেকশনে যোগ করুন',
  'bm.default': 'ডিফল্ট',
  'bm.new': 'নতুন কালেকশন…',
  'bm.name': 'কালেকশনের নাম',
  'bm.saveFailed': 'বুকমার্কটি সেভ করা যায়নি। আবার চেষ্টা করুন।',

  'salah.title': 'নামাজ',
  'salah.next': 'পরবর্তী নামাজ',
  'salah.nextTomorrow': 'পরবর্তী নামাজ (আগামীকাল)',
  'salah.nowEnds': '{name} চলছে · শেষ {time}',
  'salah.preferredUntil': '{time} পর্যন্ত উত্তম',
  'salah.avoid': '{from} – {to} বিরত থাকুন ({reason})',
  'salah.in': '{time} পরে',
  'salah.loadFailed': 'নামাজের সময় লোড করা যায়নি।',
  'salah.source': 'সময়সূচি Aladhan থেকে · {method}',
  'salah.alarmSetA11y': '{name}-এর অ্যালার্ম {time}-এ সেট করা আছে',
  'salah.alarmSetForA11y': '{name}-এর জন্য অ্যালার্ম দিন',
  'makruh.sunrise': 'সূর্যোদয়',
  'makruh.zenith': 'মধ্যাহ্নের সূর্য',
  'makruh.sunset': 'সূর্যাস্ত',
  'makruh.nowSunrise': 'সূর্য না ওঠা পর্যন্ত নামাজ অনুত্তম',
  'makruh.nowZenith': 'যোহর শুরু না হওয়া পর্যন্ত নামাজ অনুত্তম',
  'makruh.nowSunset': 'সূর্য অস্ত না যাওয়া পর্যন্ত নামাজ অনুত্তম',
  'salah.setupTitle': 'আপনার অবস্থান দিন',
  'salah.setupSub': 'নামাজের সময় নির্ভর করে আপনি কোথায় আছেন তার উপর।',
  'salah.useLocation': 'আমার অবস্থান ব্যবহার করুন',
  'salah.orCity': 'অথবা আপনার শহর খুঁজুন',
  'salah.cityHint': 'যেমন ঢাকা, চট্টগ্রাম, লন্ডন…',
  'salah.cityFailed': 'অবস্থানটি পাওয়া যায়নি। কাছের কোনো শহর দিন, বা জিপিএস চালু করুন।',
  'salah.settings': 'নামাজের সেটিংস',
  'salah.location': 'অবস্থান',
  'salah.useCurrent': 'আমার বর্তমান অবস্থান ব্যবহার করুন',
  'salah.searchCity': 'শহর খুঁজুন…',
  'salah.method': 'হিসাবের পদ্ধতি',
  'salah.madhab': 'আসরের হিসাব (মাযহাব)',
  'salah.notifications': 'নামাজের নোটিফিকেশন',
  'salah.notifyAt': 'নামাজের সময় জানান',

  'st.disabled': 'নামাজের সময় হলে আপনাকে জানানো হবে না।',
  'st.notifOffTitle': 'নোটিফিকেশন বন্ধ আছে',
  'st.notifOffBody': 'DeenQuest-কে নোটিফিকেশন পাঠানোর অনুমতি না দিলে অ্যান্ড্রয়েড নামাজের রিমাইন্ডার দেখাবে না।',
  'st.allowNotif': 'নোটিফিকেশন চালু করুন',
  'st.lateTitle': 'রিমাইন্ডার দেরিতে আসতে পারে',
  'st.lateBody': 'নামাজের সময় প্রতিদিন বদলায়। সময়মতো রিমাইন্ডার ও অ্যালার্ম পেতে অ্যান্ড্রয়েডের সুনির্দিষ্ট অ্যালার্মের অনুমতি দরকার।',
  'st.allowExact': 'সুনির্দিষ্ট অ্যালার্মের অনুমতি দিন',
  'st.nextIs': 'পরবর্তী: {name} {when}',
  'st.todayAt': 'আজ {time}-এ',
  'st.tomorrowAt': 'আগামীকাল {time}-এ',
  'st.follows': 'প্রতি নামাজের সময় জানাবে, সময় বদলালে সঙ্গে সঙ্গে মানিয়ে নেবে।',

  'pa.title': '{name}-এর অ্যালার্ম',
  'pa.window': 'আজকের সময়সীমা {from} – {to}',
  'pa.afterStart': '{name} শুরুর {n} মিনিট পরে',
  'pa.beforeEnd': '{end}-এর {n} মিনিট আগে',
  'pa.endAsr': 'নিষিদ্ধ সময়',
  'pa.endIsha': 'এশার উত্তম সময়',
  'pa.endOther': '{name} শেষ হওয়া',
  'pa.lastChance': 'এশার সময় শেষ হওয়ার {n} মিনিট আগে',
  'pa.today': 'আজ {time}',
  'pa.midWindow': 'মাঝামাঝি · আজ {name}-এর সময় ছোট',
  'pa.set': 'অ্যালার্ম দিন',
  'pa.move': 'অ্যালার্ম সরান',
  'pa.dynamic': 'প্রতিদিন বাজবে · {name}-এর সময় বদলালে সঙ্গে বদলাবে',
  'pa.turnOff': '{name}-এর অ্যালার্ম বন্ধ করুন',
  'pa.blockedTitle': 'অ্যান্ড্রয়েড অ্যালার্ম আটকে রেখেছে',
  'pa.blockedBody': '“Alarms & reminders” অনুমতি ছাড়া এটি বাজবে না।',
  'pa.allow': 'অ্যালার্মের অনুমতি দিন',
  'pa.tooShort': 'এই সময়সীমা এত ছোট যে অ্যালার্ম বসানো যাচ্ছে না।',
  'pa.a11y': '{name}-এর অ্যালার্মের অবস্থান',

  'pr.title': 'প্রোফাইল',
  'pr.subtitle': 'চালিয়ে যান, এগিয়ে যান',
  'pr.myAccount': 'আমার অ্যাকাউন্ট',
  'pr.level': 'লেভেল {n}',
  'pr.badges': 'ব্যাজ',
  'pr.planTitle': 'দৈনিক পরিকল্পনা',
  'pr.planSub': 'ছোট পদক্ষেপ, বড় প্রতিদান',
  'pr.perDay': 'মিনিট/দিন',
  'pr.timeToFinish': 'কুরআন খতমে বাকি সময়',
  'pr.atPace': 'আপনার বর্তমান গতিতে',
  'pr.settings': 'সেটিংস',
  'pr.darkMode': 'ডার্ক মোড',
  'pr.haptics': 'হ্যাপটিক ফিডব্যাক',
  'pr.translation': 'অনুবাদ',
  'pr.translationPicker': 'অনুবাদের ভাষা',
  'pr.language': 'ভাষা',
  'pr.languagePicker': 'অ্যাপের ভাষা',
  'pr.privacy': 'গোপনীয়তা নীতি',
  'pr.yourBadges': 'আপনার ব্যাজ',
  'pr.bookmarks': 'বুকমার্ক',
  'pr.viewAll': 'সব দেখুন  ›',
  'pr.showLess': 'কম দেখুন',
  'pr.noBookmarks': 'এখনো কোনো বুকমার্ক নেই — পড়ার সময় আয়াত সেভ করুন।',
  'pr.signOut': 'লগ আউট',
  'pr.signOutQ': 'লগ আউট করবেন?',
  'pr.signOutBody': 'আপনার অগ্রগতি ও স্ট্রিক দেখতে আবার সাইন ইন করতে হবে।',
  'pr.signOutYes': 'হ্যাঁ, লগ আউট',
  'pr.delete': 'অ্যাকাউন্ট মুছুন',
  'pr.deleteQ': 'অ্যাকাউন্ট মুছে ফেলবেন?',
  'pr.deleteBody': 'আপনার অ্যাকাউন্ট, পড়ার অগ্রগতি, স্ট্রিক, XP ও বুকমার্ক স্থায়ীভাবে মুছে যাবে। এটি আর ফেরানো যাবে না।',
  'pr.deletePassword': 'পাসওয়ার্ড দিয়ে নিশ্চিত করুন',
  'pr.deleteGoogleHint': 'প্রথমে গুগল দিয়ে নিশ্চিত করতে বলা হতে পারে।',
  'pr.deleteConfirm': 'আমার অ্যাকাউন্ট মুছে ফেলুন',
  'pr.deleteWeb': 'বদলে ওয়েবে অনুরোধ পাঠান',
  'pr.deleteNeedPassword': 'নিশ্চিত করতে পাসওয়ার্ড দিন।',
  'pr.deleteWrongPassword': 'পাসওয়ার্ডটি সঠিক নয়।',
  'pr.deleteTooMany': 'অনেকবার চেষ্টা হয়েছে। কয়েক মিনিট পর আবার চেষ্টা করুন।',
  'pr.deleteOffline': 'ইন্টারনেট সংযোগ নেই। অনলাইনে এসে আবার চেষ্টা করুন।',
  'pr.deleteCancelled': 'বাতিল হয়েছে — কিছুই মোছা হয়নি।',
  'pr.deleteFailed': 'অ্যাকাউন্ট মোছা যায়নি। আবার চেষ্টা করুন।',
  'level.1': 'অন্বেষী',
  'level.2': 'শিক্ষার্থী',
  'level.3': 'পাঠক',
  'level.4': 'তিলাওয়াতকারী',
  'level.5': 'নিবেদিত',
  'level.6': 'হাফিজ',
  'badge.first': 'প্রথম সেশন',
  'badge.streak3': '৩ দিনের ধারা',
  'badge.xp100': '১০০ XP',
  'badge.streak7': 'সপ্তাহজয়ী',
  'badge.xp500': '৫০০ XP',
  'badge.streak30': 'মাসজয়ী',

  'policy.title': 'গোপনীয়তা নীতি',
  'policy.updated': 'সর্বশেষ হালনাগাদ {date}',
  'policy.web': 'ওয়েবে এই নীতিটি দেখুন',

  'widget.title': 'DeenQuest — নামাজের সময়',
  'widget.next': 'পরবর্তী নামাজ',
  'widget.setLocation': 'অবস্থান দিতে চাপ দিন',
  'widget.openApp': 'DeenQuest খুলুন',
  'widget.setLocationShort': 'অবস্থান দিন',
  'widget.myLocation': 'আমার অবস্থান',
  'widget.ends': 'শেষ',
  'widget.noPrayerNow': 'এখন নামাজ নয় · {time} পর্যন্ত',
  'widget.noPrayer': 'নামাজ নয় {from} – {to} · {reason}',
};

const STRINGS: Record<Lang, Record<StringKey, string>> = { en: EN, bn: BN };

export type TVars = Record<string, string | number>;

/** Look up a key and fill in `{placeholders}`. */
export function translate(lang: Lang, key: StringKey, vars?: TVars): string {
  const template = STRINGS[lang]?.[key] ?? EN[key];
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name) =>
    name in vars ? String(vars[name]) : whole,
  );
}

/** Prayer names are data, not chrome — they need their own map. */
const PRAYER_NAMES_BN: Record<PrayerName, string> = {
  Fajr: 'ফজর',
  Dhuhr: 'যোহর',
  Asr: 'আসর',
  Maghrib: 'মাগরিব',
  Isha: 'এশা',
};

export function prayerName(lang: Lang, name: PrayerName): string {
  return lang === 'bn' ? PRAYER_NAMES_BN[name] : name;
}

/**
 * Bangla has no case distinction, so an uppercase label ("NEXT PRAYER") must
 * not be run through toUpperCase() blindly — it does nothing there, and on
 * Latin text the caller wants it. This keeps that decision in one place.
 */
export function upper(lang: Lang, text: string): string {
  return lang === 'bn' ? text : text.toUpperCase();
}

export async function loadLanguage(): Promise<Lang> {
  try {
    const raw = await AsyncStorage.getItem(LANG_KEY);
    return raw === 'bn' || raw === 'en' ? raw : DEFAULT_LANG;
  } catch {
    return DEFAULT_LANG;
  }
}

export async function saveLanguage(lang: Lang): Promise<void> {
  await AsyncStorage.setItem(LANG_KEY, lang).catch(() => {});
}
