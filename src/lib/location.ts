// ── Location helpers (expo-location) ─────────────────────────────────
import * as Location from 'expo-location';

export interface ResolvedLocation {
  latitude: number;
  longitude: number;
  label: string;
}

async function reverseLabel(latitude: number, longitude: number): Promise<string> {
  try {
    const places = await Location.reverseGeocodeAsync({ latitude, longitude });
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
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') return null;
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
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
