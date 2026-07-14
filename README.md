<h1 align="center">DeenQuest</h1>
<p align="center"><strong>Finish the Quran a little every day — and never miss a prayer.</strong></p>

A focused, Play-Store-ready Expo / React Native app with three features:

| Feature | What it does |
|--------|--------------|
| **Quran Finish** | A daily reading session (3 / 5 / 10 min → 8 / 12 / 20 ayahs). Read + listen, mark ayahs read, complete the session, and your place is saved so you work through the whole Quran. Tracks a day streak. |
| **Quran Reader** | All 114 surahs with Arabic (Uthmani), translation (**meaning**), transliteration (**pronunciation**) and per-ayah recitation. Bookmark any ayah into named collections. |
| **Salah** | Prayer times for your location — each prayer's start, end, and live countdown to the next. Adhan notifications, and two Android home-screen **widgets**. |

There is **no learning mode, mood engine, AI, community, or Quran.com login** — those were hackathon-only and have been removed.

---

## No backend, no API keys

Everything runs client-side against free, public, keyless APIs plus Firebase:

| Concern | Source |
|--------|--------|
| Quran text / translation / transliteration | **AlQuran Cloud** (`api.alquran.cloud`) |
| Per-ayah audio | **EveryAyah** (Mishary Alafasy) |
| Prayer times | **Aladhan** (`api.aladhan.com`) |
| Auth, progress, streak, bookmarks | **Firebase** (Auth + Firestore) |

No Vercel/Next.js backend is required. If you'd rather proxy the public APIs, you can — but nothing here needs it.

---

## Home-screen widgets (Android)

Built with [`react-native-android-widget`](https://github.com/sAleksovski/react-native-android-widget):

- **Next Prayer** (2×2) — next prayer name, time, and countdown.
- **Prayer Times** (4×3) — all 5 prayers + the next-prayer countdown.

Because they use native code, the app **cannot run in Expo Go** — you need a dev/preview build (see below). Android caps automatic widget refresh at ~30 min (`updatePeriodMillis`); the app also pushes a fresh update whenever it fetches new times or you change location/settings.

---

## Run it

Requires Node 18+, an Android device/emulator, and the Firebase config in `.env`
(copy `.env.example`, or use the committed values in `eas.json`).

```bash
npm install --legacy-peer-deps

# One-time: create a dev build that includes the native widget module.
# (Expo Go will NOT work because of the home-screen widgets.)
npx expo run:android          # builds & installs a dev client on a connected device
# ...or with EAS:
npx eas build --profile development --platform android

# Then, day to day:
npm start                      # expo start --dev-client

npm run typecheck              # tsc --noEmit
npm test                       # jest
```

Ship builds:

```bash
npx eas build --profile preview --platform android      # internal APK
npx eas build --profile production --platform android    # store build
```

---

## Firestore

Deploy `firestore.rules` to your project (each user owns only their own
`users/{uid}` doc and `users/{uid}/bookmarks`):

```
users/{uid}
  name, email, xp, streak, createdAt, lastActive, lastSessionDate,
  timePerDay, quranProgress { surahNumber, ayahNumber },
  sessionDate, sessionsToday, preferredTheme, preferredTranslationId
users/{uid}/bookmarks/{verseKey}
  verseKey, surahName, arabic, translation, collectionName?, createdAt
```

Prayer location + settings and the cached daily timings live in **AsyncStorage**
(also read by the widget task handler), not Firestore.

---

## Project layout

```
src/
  services/       quran-api.ts (AlQuran Cloud) · prayer-api.ts (Aladhan)
  lib/            firebase, firestore, prayer-service/-storage/-sync,
                  notifications (adhan), location, streakUtils, translations
  screens/        Home · Quran · ReadingSession · Salah · Profile · Auth · Onboarding · GoalSetup
  widgets/        NextSalahWidget · AllSalahWidget · widgetTaskHandler · updateWidgets · widgetData
  navigation/     bottom tabs: Home · Quran · Salah · Profile (+ hidden Reading)
  context/        Auth · Theme (light/dark, translation, haptics)
```

---

## Tech stack

Expo SDK 54 · React Native 0.81 · React 19 · TypeScript · Firebase JS SDK v10 ·
`react-native-android-widget` · `expo-location` · `expo-notifications` · `expo-av` ·
React Navigation v6.
