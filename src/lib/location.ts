// ── Location helpers (expo-location) ─────────────────────────────────
import * as Location from 'expo-location';
import { getPrayerLocation, PrayerLocation, setPrayerLocation } from './prayer-storage';

export interface ResolvedLocation {
  latitude: number;
  longitude: number;
  label: string;
}

/** Resolves to null instead of waiting past `ms`. */
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);
}

// A fresh fix can take forever indoors on some phones (Samsung especially):
// getCurrentPositionAsync has no timeout of its own, so the button just spins.
const FIX_TIMEOUT_MS = 12_000;
// Fallback: any fix the phone already has from the last half hour is plenty
// for prayer times, which move about a minute per 15–25 km.
const LAST_KNOWN_MAX_AGE_MS = 30 * 60 * 1000;
const GEOCODE_TIMEOUT_MS = 5_000;

async function reverseLabel(lat: number, lng: number): Promise<string> {
  // Only a city name is wanted, so the map service gets the same 2-decimal
  // (~1 km) position the app stores, never the precise fix.
  const latitude = Math.round(lat * 100) / 100;
  const longitude = Math.round(lng * 100) / 100;
  try {
    const places = (await withTimeout(Location.reverseGeocodeAsync({ latitude, longitude }), GEOCODE_TIMEOUT_MS)) ?? [];
    const p = places[0];
    if (p) {
      const city = p.city || p.subregion || p.region || '';
      const country = p.isoCountryCode || p.country || '';
      const label = [city, country].filter(Boolean).join(', ');
      if (label) return label;
    }
  } catch {
    // reverse geocode is best-effort
  }
  return 'My location';
}

export async function hasLocationPermission(): Promise<boolean> {
  try {
    const { status } = await Location.getForegroundPermissionsAsync();
    return status === 'granted';
  } catch {
    return false;
  }
}

/** Ask for permission (if needed) and resolve the device's current location. */
export async function getDeviceLocation(): Promise<ResolvedLocation | null> {
  // Each failure is logged with its reason: on a release build the log is the
  // only way to tell "no permission" from "no fix" from a native error.
  const { status } = await Location.requestForegroundPermissionsAsync().catch((e) => {
    console.warn(`[location] permission request failed: ${e?.code ?? ''} ${e?.message ?? e}`);
    return { status: 'error' as const };
  });
  if (status !== 'granted') {
    console.warn(`[location] permission not granted: ${status}`);
    return null;
  }
  // Location switched off in quick settings: say so now rather than wait.
  const servicesOn = await Location.hasServicesEnabledAsync().catch((e) => {
    console.warn(`[location] hasServicesEnabled failed: ${e?.message ?? e}`);
    return true;
  });
  if (!servicesOn) {
    console.warn('[location] location services are off');
    return null;
  }
  const pos =
    (await withTimeout(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      FIX_TIMEOUT_MS,
    ).catch((e) => {
      console.warn(`[location] getCurrentPosition failed: ${e?.code ?? ''} ${e?.message ?? e}`);
      return null;
    })) ??
    (await Location.getLastKnownPositionAsync({ maxAge: LAST_KNOWN_MAX_AGE_MS }).catch((e) => {
      console.warn(`[location] getLastKnownPosition failed: ${e?.code ?? ''} ${e?.message ?? e}`);
      return null;
    }));
  if (!pos) {
    console.warn('[location] no position from either source');
    return null;
  }
  const { latitude, longitude } = pos.coords;
  const label = await reverseLabel(latitude, longitude);
  return { latitude, longitude, label };
}

/** Resolve a typed city/place name to coordinates (manual fallback). */
export async function geocodeCity(queryText: string): Promise<ResolvedLocation | null> {
  const q = queryText.trim();
  if (!q) return null;
  try {
    const results = await Location.geocodeAsync(q);
    if (!results.length) return null;
    const { latitude, longitude } = results[0];
    const label = await reverseLabel(latitude, longitude);
    return { latitude, longitude, label: label === 'My location' ? q : label };
  } catch {
    return null;
  }
}

// ── Following the user as they travel ────────────────────────────────

/**
 * How far the phone must move before the prayer location follows it. Prayer
 * times shift about a minute per 15–25 km east–west, so below this nothing
 * visible changes — and GPS jitter or a city-centre vs suburb difference must
 * not keep relabelling the location.
 */
const FOLLOW_KM = 15;

/** Don't ask for a fix more often than this; every screen focus calls in. */
const CHECK_EVERY_MS = 5 * 60_000;
let lastCheck = 0;
let inFlight: Promise<PrayerLocation | null> | null = null;

function km(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const R = 6371;
  const dLat = ((b.latitude - a.latitude) * Math.PI) / 180;
  const dLon = ((b.longitude - a.longitude) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos((a.latitude * Math.PI) / 180) * Math.cos((b.latitude * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** A recent fix, cheaply: the last known one if fresh, else a quick new one. */
async function quickFix(): Promise<{ latitude: number; longitude: number } | null> {
  const last = await Location.getLastKnownPositionAsync({ maxAge: 30 * 60_000, requiredAccuracy: 5000 })
    .catch(() => null);
  if (last) return last.coords;
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000));
  const current = Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low })
    .then((p) => p.coords)
    .catch(() => null);
  return Promise.race([current, timeout]);
}

/**
 * If the user chose "Use my location" and the phone is now somewhere else
 * (another city, another country), move the prayer location there. Returns
 * the new location when it moved, otherwise null.
 *
 * Never prompts: no permission, location services off, or no fix in time all
 * just leave the saved location alone. A city the user typed in is never
 * replaced. Callers refetch timings when this returns a location.
 */
export async function followDeviceLocation(): Promise<PrayerLocation | null> {
  if (inFlight) return inFlight;
  if (Date.now() - lastCheck < CHECK_EVERY_MS) return null;
  lastCheck = Date.now();

  inFlight = (async () => {
    try {
      const saved = await getPrayerLocation();
      if (!saved || saved.source === 'city') return null;
      if (!(await hasLocationPermission())) return null;
      if (!(await Location.hasServicesEnabledAsync().catch(() => false))) return null;

      const fix = await quickFix();
      if (!fix || km(saved, fix) < FOLLOW_KM) return null;

      const label = await reverseLabel(fix.latitude, fix.longitude);
      const next: PrayerLocation = {
        latitude: fix.latitude, longitude: fix.longitude, label, source: 'gps',
      };
      await setPrayerLocation(next);
      return next;
    } catch {
      return null;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}
