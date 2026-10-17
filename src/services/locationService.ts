import * as Location from 'expo-location';

import { readJSON, writeJSON } from '@/lib/storage';
import { IncidentLocation } from '@/types';

export async function ensureLocationPermission(): Promise<boolean> {
  const current = await Location.getForegroundPermissionsAsync();
  if (current.granted) return true;
  // Can't prompt from the background (no screen to show it on) — and an SOS
  // fired by voice or the volume keys often runs there. Don't wait on a prompt
  // that can never be answered.
  if (!current.canAskAgain) return false;
  const requested = await Location.requestForegroundPermissionsAsync();
  return requested.granted;
}

/** How long to wait for a fresh fix before falling back. */
const FIX_TIMEOUT_MS = 8000;

// The best fix we've had recently, kept in memory and on disk. Refreshed by
// the armed heartbeat and every successful capture, so an SOS from a spot with
// no GPS (indoors, a car boot) or with location just switched off still sends
// where the person last was — with the time, so contacts know how old it is.
let cached: IncidentLocation | null = null;
let cacheLoaded = false;

async function readCache(): Promise<IncidentLocation | null> {
  if (!cacheLoaded) {
    cached = await readJSON<IncidentLocation | null>('lastLocation', null);
    cacheLoaded = true;
  }
  return cached;
}

function remember(location: IncidentLocation): IncidentLocation {
  if (!cached || location.capturedAt >= cached.capturedAt) {
    cached = location;
    cacheLoaded = true;
    void writeJSON('lastLocation', location);
  }
  return location;
}

function fromFix(fix: Location.LocationObject): IncidentLocation {
  return {
    latitude: fix.coords.latitude,
    longitude: fix.coords.longitude,
    accuracy: fix.coords.accuracy ?? null,
    capturedAt: fix.timestamp,
  };
}

/**
 * Best-effort location capture for an SOS. Never throws, and returns null only
 * when there has never been any fix at all. Order of preference:
 *   1. a fresh fix (up to 8 s),
 *   2. the system's last known position,
 *   3. RESQ's own cached last fix.
 * The newest of 2 and 3 wins; `capturedAt` says how old it is.
 */
export async function captureLocation(): Promise<IncidentLocation | null> {
  try {
    const granted = await ensureLocationPermission();
    if (granted) {
      const fix = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => null),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), FIX_TIMEOUT_MS)),
      ]);
      if (fix) return remember(fromFix(fix));

      const last = await Location.getLastKnownPositionAsync().catch(() => null);
      if (last) remember(fromFix(last));
    }
  } catch (error) {
    console.warn('[location] capture failed', error);
  }
  return readCache();
}

/**
 * If location services are switched off, shows Android's one-tap "Turn on
 * location?" dialog. Only works with RESQ on screen — call it from the UI,
 * e.g. when arming. Returns whether location services are on afterwards.
 */
export async function promptToEnableLocation(): Promise<boolean> {
  try {
    if (await Location.hasServicesEnabledAsync()) return true;
    await Location.enableNetworkProviderAsync();
    return await Location.hasServicesEnabledAsync();
  } catch {
    // Declined, or not available on this device.
    return false;
  }
}

export function locationMapsUrl(location: IncidentLocation): string {
  return `https://maps.google.com/?q=${location.latitude},${location.longitude}`;
}
