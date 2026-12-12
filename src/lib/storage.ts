import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Thin JSON wrapper around AsyncStorage. Every read fails soft (returns the
 * fallback) so a corrupt or missing key never crashes the app — this is
 * safety-critical software, it should degrade, not throw.
 */

const KEYS = {
  contacts: '@resq/contacts',
  incidents: '@resq/incidents',
  settings: '@resq/settings',
  activeSos: '@resq/active-sos',
  lastLocation: '@resq/last-location',
} as const;

export type StorageKey = keyof typeof KEYS;

export async function readJSON<T>(key: StorageKey, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(KEYS[key]);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch (error) {
    console.warn(`[storage] failed to read ${key}`, error);
    return fallback;
  }
}

export async function writeJSON<T>(key: StorageKey, value: T): Promise<void> {
  try {
    await AsyncStorage.setItem(KEYS[key], JSON.stringify(value));
  } catch (error) {
    console.warn(`[storage] failed to write ${key}`, error);
  }
}

export function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
