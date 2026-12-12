import * as Location from 'expo-location';

import { API_BASE, authHeaders } from '@/services/authService';
import { captureLocation } from '@/services/locationService';
import { presentLocalAlert } from '@/services/notificationService';

/**
 * Armed-state heartbeat + local tamper watch.
 *
 * While RESQ is armed, this posts a small "I'm still here" heartbeat to the
 * backend on a timer, carrying the phone's last location and whether location
 * services are still switched on. Two things use it:
 *
 *  1. The backend sweep (api/armed/sweep.php) notices when an armed phone
 *     STOPS sending heartbeats — killed app, dead battery, airplane mode,
 *     phone switched off — and pushes a warning to the user's own phone.
 *  2. This module notices, locally, when the user turns LOCATION off while
 *     armed (a common first step if someone grabs the phone) and warns the
 *     user right away.
 *
 * Neither path ever messages the user's emergency contacts. Contacts are only
 * texted when the SOS phrase actually fires (alertService.ts / relay.php).
 * This is on purpose — a silent phone or a disabled GPS is suspicious, not
 * proof of an emergency, so it alerts the user, not everyone they know.
 *
 * Honest limitation: a JS timer only runs while RESQ's JavaScript is alive —
 * i.e. while the app is open, or kept alive by a foreground service. Once
 * Android fully suspends the app, heartbeats stop, which is exactly the
 * signal the backend sweep is watching for. See RESQ-ALWAYS-ON.md.
 */

const HEARTBEAT_URL = `${API_BASE}/armed/heartbeat.php`;

/** How often to check in while armed. Sweep treats ~12 min of silence as "gone dark". */
const HEARTBEAT_INTERVAL_MS = 3 * 60 * 1000;
const HEARTBEAT_TIMEOUT_MS = 10000;

interface HeartbeatInput {
  authToken?: string;
  armed: boolean;
  locationServicesOn: boolean | null;
}

async function postHeartbeat({ authToken, armed, locationServicesOn }: HeartbeatInput): Promise<void> {
  if (!authToken) return;
  try {
    const location = armed ? await captureLocation() : null;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), HEARTBEAT_TIMEOUT_MS);
    await fetch(HEARTBEAT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders(authToken) },
      body: JSON.stringify({
        armed,
        location: location
          ? { latitude: location.latitude, longitude: location.longitude, accuracy: location.accuracy }
          : null,
        batteryLevel: null, // add expo-battery later if you want battery in the dashboard
        locationServicesOn,
      }),
      signal: controller.signal,
    });
    clearTimeout(timeout);
  } catch (error) {
    // Best-effort — a missed heartbeat is itself the signal the backend
    // sweep is looking for, so there is nothing to surface here.
    console.warn('[armed] heartbeat failed', error);
  }
}

async function locationServicesEnabled(): Promise<boolean | null> {
  try {
    return await Location.hasServicesEnabledAsync();
  } catch {
    return null;
  }
}

/**
 * Fired once when the user arms or disarms, so the backend's armed flag flips
 * immediately instead of waiting for the next timer tick.
 */
export async function reportArmedState(authToken: string | undefined, armed: boolean): Promise<void> {
  await postHeartbeat({ authToken, armed, locationServicesOn: await locationServicesEnabled() });
}

/**
 * Starts the heartbeat loop. Returns a stop function; call it when disarming
 * or unmounting. Also watches for location services being switched off while
 * armed and warns the user locally the moment it happens.
 */
export function startArmedHeartbeat(authToken: string | undefined): () => void {
  let stopped = false;
  let lastLocationOn: boolean | null = null;

  const tick = async () => {
    if (stopped) return;
    const on = await locationServicesEnabled();

    // Local tamper warning: location was on, now it's off, while armed.
    if (lastLocationOn === true && on === false) {
      void presentLocalAlert(
        'Location was turned off',
        'RESQ is armed but location services are now off, so an SOS could not include where you are.',
      );
    }
    lastLocationOn = on;

    await postHeartbeat({ authToken, armed: true, locationServicesOn: on });
  };

  void tick(); // fire immediately so the server sees "armed" without a delay
  const timer = setInterval(tick, HEARTBEAT_INTERVAL_MS);

  return () => {
    stopped = true;
    clearInterval(timer);
    void reportArmedState(authToken, false);
  };
}
