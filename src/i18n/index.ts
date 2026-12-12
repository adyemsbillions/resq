import { useResQ } from '@/context/ResQProvider';

import { translate, type Language, type MessageKey, type TranslateVars } from './translate';

/**
 * App languages. English is the master list (en.ts) and the fallback for any
 * string a translation doesn't have yet.
 *
 * What is NOT translated, on purpose:
 *  - SMS sent to emergency contacts: kept in English, the one language every
 *    contact and police officer is guaranteed to read.
 *  - Wake phrases: the offline recognizer is an English model, so phrases
 *    must be English words.
 *
 * Hausa, Yoruba and Igbo translations should be reviewed by native speakers
 * before a public / government release.
 */

export const LANGUAGES: { code: Language; name: string; native: string }[] = [
  { code: 'en', name: 'English', native: 'English' },
  { code: 'pcm', name: 'Pidgin', native: 'Naijá' },
  { code: 'ha', name: 'Hausa', native: 'Hausa' },
  { code: 'yo', name: 'Yoruba', native: 'Yorùbá' },
  { code: 'ig', name: 'Igbo', native: 'Igbo' },
];

export type T = (key: MessageKey, vars?: TranslateVars) => string;

/** `const t = useT(); t('home.protected')` — follows the language chosen in Settings. */
export function useT(): T {
  const { settings } = useResQ();
  const language = settings.language;
  return (key, vars) => translate(language, key, vars);
}

export { translate };
export type { Language, MessageKey, TranslateVars };
