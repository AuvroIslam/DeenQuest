// Reads ./google-services.json and syncs the Firebase config into .env and
// eas.json (all build profiles). Run AFTER replacing google-services.json with
// the one from your new Firebase project:
//
//   node scripts/sync-firebase-config.mjs
//
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const gsPath = path.join(root, 'google-services.json');
const envPath = path.join(root, '.env');
const easPath = path.join(root, 'eas.json');
const rcPath = path.join(root, '.firebaserc');
const EXPECTED_PACKAGE = 'com.deenquest.mobile';
// The hackathon submission's Firebase project. DeenQuest must not ship against
// it — see CLAUDE.md on the competition rule.
const SHARED_PROJECT = 'quranhackathon';

function die(msg) { console.error(`\n✖ ${msg}\n`); process.exit(1); }

if (!fs.existsSync(gsPath)) die('google-services.json not found. Download it from your new Firebase project and place it in the DeenQuest/ folder first.');

const gs = JSON.parse(fs.readFileSync(gsPath, 'utf8'));
const project = gs.project_info ?? {};
const client = (gs.client ?? []).find(
  (c) => c.client_info?.android_client_info?.package_name === EXPECTED_PACKAGE,
) ?? gs.client?.[0];

if (!client) die('No client entry in google-services.json.');
if (client.client_info?.android_client_info?.package_name !== EXPECTED_PACKAGE) {
  console.warn(`⚠ package_name is "${client.client_info?.android_client_info?.package_name}" but app.json expects "${EXPECTED_PACKAGE}". Register the Android app with that exact package.`);
}

// Web OAuth client (client_type 3) — required for Google Sign-In -> Firebase.
const webClient =
  (client.oauth_client ?? []).find((o) => o.client_type === 3) ??
  (gs.client ?? []).flatMap((c) => c.oauth_client ?? []).find((o) => o.client_type === 3);

const projectId = project.project_id ?? '';
const cfg = {
  EXPO_PUBLIC_FIREBASE_API_KEY: client.api_key?.[0]?.current_key ?? '',
  EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN: projectId ? `${projectId}.firebaseapp.com` : '',
  EXPO_PUBLIC_FIREBASE_PROJECT_ID: projectId,
  EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET: project.storage_bucket ?? '',
  EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: project.project_number ?? '',
  EXPO_PUBLIC_FIREBASE_APP_ID: client.client_info?.mobilesdk_app_id ?? '',
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: webClient?.client_id ?? '',
};

// --- write .env ---
const envBody =
  '# Auto-generated from google-services.json by scripts/sync-firebase-config.mjs\n' +
  Object.entries(cfg).map(([k, v]) => `${k}=${v}`).join('\n') + '\n';
fs.writeFileSync(envPath, envBody);

// --- patch eas.json env for every build profile ---
if (fs.existsSync(easPath)) {
  const eas = JSON.parse(fs.readFileSync(easPath, 'utf8'));
  for (const profile of Object.values(eas.build ?? {})) {
    if (profile.env) profile.env = { ...profile.env, ...cfg };
  }
  fs.writeFileSync(easPath, JSON.stringify(eas, null, 2) + '\n');
}

// --- write .firebaserc so `firebase deploy --only firestore:rules` works ---
// Deliberately skipped while we are still on the shared project: pointing the
// Firebase CLI at it means one stray `firebase deploy` overwrites the
// hackathon app's live Firestore rules.
const wroteRc = Boolean(projectId) && projectId !== SHARED_PROJECT;
if (wroteRc) {
  fs.writeFileSync(rcPath, JSON.stringify({ projects: { default: projectId } }, null, 2) + '\n');
} else if (fs.existsSync(rcPath)) {
  fs.rmSync(rcPath);
}

console.log(`\n✔ Synced Firebase config → .env, eas.json${wroteRc ? ' and .firebaserc' : ''}\n`);
for (const [k, v] of Object.entries(cfg)) {
  const shown = v || '(MISSING)';
  console.log(`  ${k} = ${shown}`);
}
// Google Sign-In only works on builds signed by a certificate registered here,
// and there are three different ones (debug / EAS / Play App Signing).
const shas = (gs.client ?? [])
  .flatMap((c) => c.oauth_client ?? [])
  .map((o) => o.android_info?.certificate_hash)
  .filter(Boolean)
  .map((h) => h.toUpperCase().match(/../g).join(':'));
console.log(`\n  SHA-1 certificates registered: ${shas.length ? '' : '(none)'}`);
for (const s of shas) console.log(`    ${s}`);
if (!shas.length) {
  console.log('    ⚠ Google Sign-In will fail on every build until you add at least one.');
}

if (projectId === SHARED_PROJECT) {
  console.log(`\n⚠ This is still the shared "${SHARED_PROJECT}" project used by the`);
  console.log('  hackathon submission. Create a dedicated Firebase project for');
  console.log('  DeenQuest and re-run this script before shipping.');
}

if (!cfg.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID) {
  console.log('\n⚠ No Web OAuth client (client_type 3) found in google-services.json.');
  console.log('  Google Sign-In needs it. Enable Authentication → Google in Firebase,');
  console.log('  add your SHA-1, re-download google-services.json, and re-run this script.');
  console.log('  (Email/password sign-in works without it.)');
}
console.log('');
