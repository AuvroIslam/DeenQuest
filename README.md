<p align="center">
  <img src="GithubImages/logo.png" width="120" alt="DeenQuest">
</p>

<h1 align="center">DeenQuest</h1>

<p align="center">
  <strong>Finish the Quran a little every day — and never miss a prayer.</strong>
</p>

<p align="center">
  Expo · React Native · TypeScript · Android
</p>

---

## The problem

<img src="GithubImages/feature-graphic-1.png" alt="We start the Quran. Then life gets busy.">

- We open the Quran full of intention, and mean to keep going.
- Work, class and the day quietly take over.
- Weeks later the app is still sitting on the first page.
- Most Quran apps answer this with *more* — more tabs, more modes, more setup.
- More features do not build a habit. A short, repeatable session does.

---

## The answer

<img src="GithubImages/feature-graphic-2.png" alt="Five minutes a day. The whole Quran.">

- **One session a day**, sized in minutes, not chapters.
- **Your place is saved**, so tomorrow starts exactly where you stopped.
- **A streak and XP** give the habit something to hold onto.
- **Three features only.** Learning mode, mood engine, AI/Dawah, community and
  the Quran.com login were all cut from the hackathon build.

---

## Screenshots

<p align="center">
  <img src="GithubImages/screenshot-1.png" width="260" />
  <img src="GithubImages/screenshot-2.png" width="260" />
  <img src="GithubImages/screenshot-3.png" width="260" />
</p>
<p align="center">
  <img src="GithubImages/screenshot-4.png" width="260" />
  <img src="GithubImages/screenshot-5.png" width="260" />
  <img src="GithubImages/screenshot-6.png" width="260" />
</p>

---

## Walkthrough

<p align="center">
  <img src="GithubImages/Reading1_dailyQuranReadinglisteningSession.png" width="90%" />
</p>

- The daily session — Arabic, pronunciation and meaning on every ayah.
- Tap play on any ayah, or let the whole session recite straight through.
- Mark as read to advance; the session closes itself when you reach the end.

<p align="center">
  <img src="GithubImages/maintainStreak.png" width="90%" />
</p>

- Finish the session and the day is banked: XP earned, streak incremented.
- Come back tomorrow and it picks up on the next ayah, not the first.

<p align="center">
  <img src="GithubImages/DarkMode.png" width="90%" />
</p>

- Light and dark theme throughout, switched in Profile → Settings.

---

## The three features

| | What it does |
|---|---|
| **Quran Finish** | Daily reading session. Pick 5, 10 or 15 minutes → 16, 24 or 30 ayahs. Read and listen, mark ayahs read, finish the session. Your place is saved so you work through the whole Quran. Day streak + XP. |
| **Quran Reader** | All 114 surahs: Arabic (Uthmani), translation (*meaning*), transliteration (*pronunciation*), per-ayah recitation. Bookmark any ayah into named collections. |
| **Salah** | Prayer times for your location — each prayer's start, end and live countdown. Adhan notifications, per-prayer alarms, and Android home-screen widgets. |

Across all three: light and dark theme, English and বাংলা, and haptics.

---

## No backend, no API keys

- Nothing to deploy. No Vercel, no Next.js, no proxy, no secret to rotate.
- Everything runs client-side against free, keyless public APIs plus Firebase.

| Concern | Source |
|---|---|
| Quran text / translation / transliteration | AlQuran Cloud (`api.alquran.cloud`) |
| Per-ayah audio | EveryAyah (Mishary Alafasy) |
| Prayer times | Aladhan (`api.aladhan.com`) |
| Auth, progress, streak, bookmarks | Firebase (Auth + Firestore) |
| Prayer location, settings, cached timings | AsyncStorage (also read by the widget task) |

- Audio goes through `src/lib/quran-audio.ts` — the single owner of `expo-av`.
- It buffers one ayah ahead, so there is no download gap between verses.
- `staysActiveInBackground` keeps recitation running when you leave the app.

---

## Home-screen widgets (Android)

Built with [`react-native-android-widget`](https://github.com/sAleksovski/react-native-android-widget).

| Widget | Size | Shows |
|---|---|---|
| **Next Prayer** | 2×2 | Next prayer name, time, countdown |
| **Prayer Times** | 4×2 | All five prayers + next-prayer countdown |

- Each ships in a **light and a dark** variant — four entries in the widget picker.
- Android caps automatic refresh at ~30 min (`updatePeriodMillis`).
- The app also pushes a fresh update on foreground, new timings, or a settings change.
- Widgets localise: `computeWidgetData(raw, now, lang)` carries the language, and both
  entry points read it from AsyncStorage since the headless task has no React context.
- Widget art is generated — run `node scripts/build-widget-assets.mjs`, and edit the
  sources in `assets/widget-src/`, never the outputs.

---

## Languages

- English and বাংলা, switched in Profile → Settings → Language.
- `src/lib/i18n.ts` is one flat `screen.thing` dictionary.
- English is the source of truth; `BN` is typed `Record<StringKey, string>`, so a key
  added without a Bangla counterpart fails `tsc` instead of leaking English into a
  Bangla screen.
- Picking Bangla also moves the Quran translation to `bn.bengali`.
- Not translated on purpose: surah names, ayah translations, the Hijri date
  (API-supplied), and the privacy policy. Digits stay Latin.

---

## Run it

Requires Node 18+ and an Android device or emulator.

**Expo Go will not work.** The widgets and Google Sign-In are native modules, so you
need a dev build.

```bash
npm install --legacy-peer-deps

# One-time: build a dev client that includes the native modules
npx expo run:android
# ...or with EAS:
npx eas build --profile development --platform android

# Day to day
npm start            # expo start --dev-client
npm run typecheck    # tsc --noEmit
npm test             # jest
```

Store builds:

```bash
npx eas build --profile preview --platform android      # internal APK
npx eas build --profile production --platform android   # store build
```

Firebase config lives in `.env` — copy `.env.example`, or take the values from
`eas.json`. After changing `google-services.json`, run
`node scripts/sync-firebase-config.mjs` to keep `.env` and `eas.json` in step.

---

## Firestore

Deploy `firestore.rules` — each user owns only their own `users/{uid}` document
and its `bookmarks` subcollection.

```
users/{uid}
  name, email, xp, streak, createdAt, lastActive, lastSessionDate,
  timePerDay, quranProgress { surahNumber, ayahNumber },
  sessionDate, sessionsToday, preferredTheme, preferredTranslationId

users/{uid}/bookmarks/{verseKey}
  verseKey, surahName, arabic, translation, collectionName?, createdAt
```

Prayer location, settings and cached daily timings live in AsyncStorage, not Firestore.

---

## Privacy and account deletion

- Policy text and both public URLs live in `src/lib/legal.ts`.
- `docs/privacy-policy.html` is the same content as a hostable page (GitHub Pages, `/docs`).
- In-app: `components/PrivacyPolicyModal`, ticked at sign-up and readable from Profile → Settings.
- Deleting an account re-authenticates first, then wipes Firestore, then the auth user —
  that order is what stops a cancelled prompt from stranding data.

---

## Project layout

```
src/
  services/     quran-api.ts (AlQuran Cloud) · prayer-api.ts (Aladhan)
  lib/          firebase · firestore · quran-audio · i18n · legal
                prayer-service / -storage / -sync · notifications (adhan)
                salah-reminders · location · streakUtils · translations
  screens/      Home · Quran · ReadingSession · Salah · Profile · Auth
                Onboarding · GoalSetup
  widgets/      NextSalahWidget · AllSalahWidget · widgetTaskHandler
                updateWidgets · widgetData · widgetMetrics
  navigation/   bottom tabs: Home · Quran · Salah · Profile (+ hidden Reading)
  context/      Auth · Theme (light/dark, language, translation, haptics)
  types/        TimePerDay (5|10|15) · AYAHS_PER_SESSION · normalizeTimePerDay
```

- `normalizeTimePerDay` maps stored `3` onto `5`. Plans used to be 3/5/10, and without
  the mapping an old profile produces a `NaN` session length.

---

## Tech stack

| | |
|---|---|
| Runtime | Expo SDK 54 · React Native 0.81 · React 19 |
| Language | TypeScript |
| Backend | Firebase JS SDK v10 (Auth + Firestore) |
| Navigation | React Navigation v6 |
| Native | `react-native-android-widget` · `expo-location` · `expo-notifications` · `expo-av` |

Validated green: `tsc --noEmit`, `jest`, `expo-doctor`, `expo prebuild` (Android).
