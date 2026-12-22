// ── Sign in with Apple (iOS only) ────────────────────────────────────
// App Store guideline 4.8: an app that offers Google sign-in must also offer
// Sign in with Apple. Firebase verifies Apple's identity token against a nonce
// we generate here, so a replayed token from another app is rejected.
//
// Deleting an Apple account must also revoke the Apple token (guideline
// 5.1.1(v)). `revokeAppleToken` does that with the one-time authorization code
// from a fresh Apple sheet; Firebase needs the Apple "OAuth code flow" key
// (Team ID, Key ID, private key) configured in the console for it to work.

import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import { OAuthProvider, revokeAccessToken, type Auth, type OAuthCredential } from 'firebase/auth';
import { Platform } from 'react-native';

export const APPLE_PROVIDER_ID = 'apple.com';

/** Thrown code when the person closes the Apple sheet. */
export const APPLE_CANCELLED = 'ERR_REQUEST_CANCELED';

export async function appleSignInAvailable(): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  return AppleAuthentication.isAvailableAsync().catch(() => false);
}

export interface AppleSignInResult {
  credential: OAuthCredential;
  /** Only sent the first time a person authorises the app; null after that. */
  fullName: string | null;
  /** One-time code, used to revoke the token when the account is deleted. */
  authorizationCode: string | null;
}

/** Show the Apple sheet and turn its answer into a Firebase credential. */
export async function getAppleCredential(): Promise<AppleSignInResult> {
  const rawNonce = `${Crypto.randomUUID()}${Crypto.randomUUID()}`;
  const hashedNonce = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    rawNonce,
  );

  const res = await AppleAuthentication.signInAsync({
    requestedScopes: [
      AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
      AppleAuthentication.AppleAuthenticationScope.EMAIL,
    ],
    nonce: hashedNonce,
  });
  if (!res.identityToken) throw new Error('no-token');

  const credential = new OAuthProvider(APPLE_PROVIDER_ID).credential({
    idToken: res.identityToken,
    rawNonce,
  });
  const fullName =
    [res.fullName?.givenName, res.fullName?.familyName].filter(Boolean).join(' ').trim() || null;

  return { credential, fullName, authorizationCode: res.authorizationCode ?? null };
}

/** Best effort: a failed revoke must not block the account deletion itself. */
export async function revokeAppleToken(auth: Auth, authorizationCode: string | null): Promise<void> {
  if (!authorizationCode) return;
  await revokeAccessToken(auth, authorizationCode).catch(() => {});
}
