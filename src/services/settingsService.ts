import { readJSON, writeJSON } from '@/lib/storage';
import { AppSettings, DEFAULT_SETTINGS } from '@/types';

export async function getSettings(): Promise<AppSettings> {
  const stored = await readJSON<Partial<AppSettings>>('settings', {});
  return { ...DEFAULT_SETTINGS, ...stored };
}

export async function updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const current = await getSettings();
  const next = { ...current, ...patch };
  await writeJSON('settings', next);
  return next;
}

export function normalizePhrase(phrase: string): string {
  return phrase
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ');
}
