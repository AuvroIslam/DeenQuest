# Firebase setup for DeenQuest — start to finish

Written for someone who has never used Firebase. Follow it top to bottom and
you will not need to know anything else. Every value you have to paste is
written out in full.

## What Firebase actually does here

DeenQuest uses Firebase for exactly two things:

1. **Authentication** — signing in with email/password or with Google.
2. **Firestore** — one document per user (streak, XP, reading progress) and
   their bookmarks.

Prayer times and Quran text come from public APIs and need no account. There is
no server to run and nothing to pay for at this scale.

You are moving DeenQuest off the shared `quranhackathon` project onto its own.

---

# Part 1 — Your three signing keys

Read this part before touching the console. It is the thing people get wrong.

When you sign in with Google, Google checks **which key signed the app** that is
asking. If that key is not registered in Firebase, sign-in fails with a useless
"sign-in failed" and no explanation. Email/password keeps working, which makes
it look like Google is broken when it is really a missing fingerprint.

DeenQuest gets signed by **three different keys** depending on how it was built,
so all three must be registered.

### Key 1 — Debug (your own machine)

Used when you run `npx expo run:android`.

```
AA:98:D3:CF:52:D5:B8:F0:D2:1D:1E:CD:AF:3C:A3:4C:B8:35:EE:EB
```

<details><summary>Read it yourself</summary>

```bash
keytool -list -v -keystore ~/.android/debug.keystore \
  -alias androiddebugkey -storepass android -keypass android | grep SHA1
```
</details>

### Key 2 — Upload (every release build)

Already generated for you. The file is `DeenQuest/deenquest-upload.keystore`.

```
C4:D8:3E:FB:3F:7E:71:22:2B:BA:77:1D:1C:45:3D:A7:13:4C:CB:67
```

```
alias     deenquest-upload
password  CFNmJcKbwf4ygWzd1LpXw7uf     (same for store and key)
```

> ### ⚠ Back this up before you do anything else
>
> Copy `deenquest-upload.keystore` **and** that password somewhere off this
> computer — password manager, Google Drive, a USB stick. It is git-ignored, so
> it exists in exactly one place. If you lose it you cannot publish an update to
> your own app without asking Google to reset your upload key.

### Key 3 — Play App Signing (does not exist yet)

Google generates this itself and re-signs every download with it. **Nobody can
create it in advance** — not you, not me.

It appears only after your first upload, at:

**Play Console → Test and release → App integrity → App signing key certificate**

Come back and add it then. Skipping this is why an app can work perfectly in
testing and have Google Sign-In fail for every real user.

---

# Part 2 — The Firebase console

### Step 1 · Create the project

1. Go to <https://console.firebase.google.com> and sign in with your Google
   account.
2. Click **Create a project** (or **Add project**).
3. Project name: `deenquest`. Firebase will show a project ID like
   `deenquest-4f21c` — that is normal, it just makes it unique.
4. Google Analytics is optional. **Disable it** unless you want it; it is one
   less thing to configure.
5. Click **Create project**, wait, then **Continue**.

### Step 2 · Register the Android app

On the project home page, under **Get started by adding Firebase to your app**,
click the **Android** icon (the little robot). Not iOS, not Web.

Fill the form:

| Field | What to paste |
| --- | --- |
| **Android package name** | `com.deenquest.mobile` |
| **App nickname** | `DeenQuest` (anything, it is just a label) |
| **Debug signing certificate SHA-1** | `AA:98:D3:CF:52:D5:B8:F0:D2:1D:1E:CD:AF:3C:A3:4C:B8:35:EE:EB` |

> The package name must match **exactly**. It is `expo.android.package` in
> `app.json`. A typo here means nothing works and the error will not say why.

Click **Register app**.

### Step 3 · Download `google-services.json`

The next screen offers **Download google-services.json**. Download it.

**Put the file here, replacing the one already there:**

```
E:\DeenQuestRelease\DeenQuest\google-services.json
```

(That is the path for Windows Explorer. In Git Bash the same folder is
`/e/DeenQuestRelease/DeenQuest`.)

Then click **Next → Next → Continue to console**. Ignore the Gradle
instructions it shows you — Expo already handles all of that.

### Step 4 · Add the upload key fingerprint

The form in step 2 only accepted one fingerprint. Add the second now:

1. Click the **gear icon** (top left, next to *Project Overview*) → **Project
   settings**.
2. Scroll to **Your apps** and select the Android app.
3. Click **Add fingerprint**.
4. Paste:

```
C4:D8:3E:FB:3F:7E:71:22:2B:BA:77:1D:1C:45:3D:A7:13:4C:CB:67
```

5. Click **Save**.
6. **Download `google-services.json` again** and replace the file from step 3.
   The fingerprints are baked into that file, so the copy you downloaded before
   is already out of date.

### Step 5 · Turn on Authentication

1. Left sidebar → **Build → Authentication** → **Get started**.
2. Tab **Sign-in method**.
3. Click **Email/Password** → toggle **Enable** → **Save**.
4. Click **Google** → toggle **Enable** → set **Project support email** to your
   own address → **Save**.

> Enabling Google is what creates the hidden "Web client ID" that Android needs
> in order to receive an ID token. Without it, Google Sign-In fails with
> **"No ID token"** even though every other setting looks correct.

### Step 6 · Create the database

1. Left sidebar → **Build → Firestore Database** → **Create database**.
2. Choose **Start in production mode**. (This repo ships proper security rules;
   test mode would leave your data open to the world for 30 days.)
3. Pick a location close to your users — for Bangladesh, `asia-south1`
   (Mumbai) is the nearest.
4. Click **Enable**.

> **The location cannot be changed later.** Everything else here can.

### Step 7 · One more `google-services.json`

If you changed anything since your last download, download it once more from
**Project settings → Your apps → Android** and replace the file. It costs
nothing to be sure.

---

# Part 3 — Your computer

Open a terminal at the repo root (`DeenQuestRelease`) and step into the app
folder.

### Step 8 · Sync the config

```bash
cd DeenQuest
node scripts/sync-firebase-config.mjs
```

> Use forward slashes if you type a full path. In Git Bash a backslash is an
> escape character, so `cd e:\DeenQuestRelease\DeenQuest` silently collapses
> into one meaningless word. Write `cd /e/DeenQuestRelease/DeenQuest` instead.
> PowerShell and CMD accept either.

This reads `google-services.json` and writes three files for you:

- **`.env`** — the values the app reads when it starts
- **`eas.json`** — the same values for cloud builds
- **`.firebaserc`** — tells the Firebase CLI which project to deploy to

It prints what it found. Check that:

- the project ID is your **new** project, not `quranhackathon`
- **both** SHA-1 fingerprints are listed
- `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` is not empty

If it warns that you are still on `quranhackathon`, the download in step 3 did
not land in the right folder.

### Step 9 · Deploy the security rules

```bash
npm install -g firebase-tools
firebase login
firebase deploy --only firestore:rules
```

`firebase login` opens a browser — sign in with the same Google account.

This uploads `firestore.rules`, which says: every signed-in user may read and
write **only their own** document and bookmarks, and nothing else is readable by
anyone. Without this step, production mode denies everything and the app cannot
save anything.

### Step 10 · Rebuild the app

`google-services.json` is compiled into the Android build, so reloading is not
enough:

```bash
npx expo prebuild -p android --clean
npx expo run:android
```

---

# Part 4 — Check it worked

On the phone:

1. **Create an account with email/password.** Then in the Firebase console →
   **Firestore Database**, you should see a `users` collection with one
   document.
2. **Sign out, then sign in with Google.** It should succeed and your document
   should update.
3. **Bookmark an ayah.** A `bookmarks` sub-collection appears under your user
   document.

If all three work, the migration is done.

---

# Part 5 — After your first Play upload

1. Upload your first `.aab` to the Play Console.
2. Go to **Test and release → App integrity → App signing key certificate**.
3. Copy the **SHA-1**.
4. Firebase → **Project settings → Your apps → Android → Add fingerprint** →
   paste → **Save**.
5. Download `google-services.json` one final time, replace the file, and run:

```bash
node scripts/sync-firebase-config.mjs
```

Until you do this, Google Sign-In will fail for everyone who installs from the
Play Store, while continuing to work perfectly on your own device.

---

# When something breaks

**Google Sign-In fails but email/password works.**
A fingerprint is missing. Work out which key signed the build you are holding —
debug for `expo run:android`, upload for a release build, Play App Signing for
anything installed from the Store — and check that one is registered. Then
re-download `google-services.json` and re-run the sync script.

**"No ID token".**
The Google provider is not enabled in Authentication (step 5), so no Web client
ID exists. Enable it, re-download `google-services.json`, re-run the sync
script.

**`PERMISSION_DENIED` when the app saves anything.**
The rules were never deployed. Run `firebase deploy --only firestore:rules`.

**`firebase deploy` says no project is selected.**
`.firebaserc` is missing. The sync script writes it — but deliberately refuses
while you are still pointed at `quranhackathon`, so that a stray deploy cannot
overwrite the hackathon project's live rules. Finish step 3 first.

**The app still talks to the old project.**
`google-services.json` is baked in at build time. Run
`npx expo prebuild -p android --clean` and rebuild.

**`keytool` is not recognised.**
It ships with Java. Use the copy inside Android Studio:
`"C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe"`.

---

# Which files hold secrets

| File | Committed? | Why |
| --- | --- | --- |
| `deenquest-upload.keystore` | **No** | Your signing key. Irreplaceable. Back it up. |
| `credentials.json` | **No** | Contains the keystore password in plain text. |
| `.env` | **No** | Regenerate with the sync script on a fresh clone. |
| `google-services.json` | Yes | Public client config only — safe to commit. |
| `eas.json` | Yes | Same public values, so cloud builds work out of the box. |

The `EXPO_PUBLIC_*` values are **not** secrets. They identify your project, they
do not grant access to it — Firestore is protected by the security rules in
step 9, not by hiding these strings.
