import { en, type MessageKey } from './en';
import { ha } from './ha';
import { ig } from './ig';
import { pcm } from './pcm';
import { yo } from './yo';

/**
 * Plain translation, usable outside React (engine, notifications). Kept apart
 * from the hook in index.ts so the provider can use it without an import cycle.
 */

export type Language = 'en' | 'pcm' | 'ha' | 'yo' | 'ig';

export type Messages = Partial<Record<MessageKey, string>>;

const DICTIONARIES: Record<Language, Messages> = { en, pcm, ha, yo, ig };

export type TranslateVars = Record<string, string | number>;

/** `{name}` placeholders are filled from vars. Falls back to English per string. */
export function translate(language: Language | undefined, key: MessageKey, vars?: TranslateVars): string {
  const text = DICTIONARIES[language ?? 'en']?.[key] ?? en[key];
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
}

export type { MessageKey };
