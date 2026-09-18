import * as Location from 'expo-location';

import { IncidentLocation } from '@/types';

export async function ensureLocationPermission(): Promise<boolean> {
  const current = await Location.getForegroundPermissionsAsync();
  if (current.granted) return true;
  const requested = await Location.requestForegroundPermissionsAsync();
  return requested.granted;
}

/**
 * Best-effort location capture for an SOS. Never throws: an SOS with no
 * coordinates attached is still far better than one that never sends
 * because GPS took too long to get a fix.
 */
export async function captureLocation(): Promise<IncidentLocation | null> {
  try {
    const granted = await ensureLocationPermission();
    if (!granted) return null;

    const fix = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000)),
    ]);

    if (fix) {
      return {
        latitude: fix.coords.latitude,
        longitude: fix.coords.longitude,
        accuracy: fix.coords.accuracy ?? null,
        capturedAt: fix.timestamp,
      };
    }

    // GPS fix timed out — fall back to the last known location rather than nothing.
    const last = await Location.getLastKnownPositionAsync();
    if (!last) return null;
    return {
      latitude: last.coords.latitude,
      longitude: last.coords.longitude,
      accuracy: last.coords.accuracy ?? null,
      capturedAt: last.timestamp,
    };
  } catch (error) {
    console.warn('[location] capture failed', error);
    return null;
  }
}

export function locationMapsUrl(location: IncidentLocation): string {
  return `https://maps.google.com/?q=${location.latitude},${location.longitude}`;
}
