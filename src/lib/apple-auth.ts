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
import { OAuthProvider, type Auth, type OAuthCredential } from 'firebase/auth';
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

/**
 * Revoke DeenQuest's access to the person's Apple ID, so the app disappears
 * from Settings → Apple Account → Sign in with Apple.
 *
 * Firebase JS's own `revokeAccessToken` labels whatever it is given as an
 * ACCESS_TOKEN, but what the Apple sheet hands back is a one-time
 * *authorization code*. Identity Toolkit takes that as token type CODE (what
 * Firebase's native iOS SDK sends from `revokeToken(withAuthorizationCode:)`),
 * so the request is made here directly. Firebase then exchanges the code with
 * Apple using the "OAuth code flow" key set in the console, and revokes it.
 *
 * Best effort: a failed revoke must not block the account deletion itself.
 * Returns whether it worked, and says why in the log when it did not.
 */
export async function revokeAppleToken(auth: Auth, authorizationCode: string | null): Promise<boolean> {
  if (!authorizationCode || !auth.currentUser) return false;
  try {
    const idToken = await auth.currentUser.getIdToken();
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v2/accounts:revokeToken?key=${auth.app.options.apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerId: APPLE_PROVIDER_ID, tokenType: 'CODE', token: authorizationCode, idToken }),
      },
    );
    if (!res.ok) {
      console.warn(`[apple] token revoke failed: ${res.status} ${await res.text().catch(() => '')}`);
      return false;
    }
    return true;
  } catch (e: any) {
    console.warn(`[apple] token revoke failed: ${e?.message ?? e}`);
    return false;
  }
}
