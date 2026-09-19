/**
 * RESQ brand palette — white, black, green, red, on purpose:
 *  - green  = safe / armed / all-clear
 *  - red    = danger / SOS / recording live
 *  - black & white = the neutral chrome everything else sits on
 * No other hues are introduced anywhere in the app.
 */

import '@/global.css';

import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#0B0B0C',
    textSecondary: '#5B5F66',
    background: '#FFFFFF',
    backgroundElement: '#F4F5F6',
    backgroundSelected: '#E9EAEC',
    border: '#E3E4E7',

    safe: '#1AA260',
    safeSoft: '#E4F6ED',
    safeStrong: '#12784A',

    danger: '#E11D2E',
    dangerSoft: '#FDE7E9',
    dangerStrong: '#B3101F',

    onDanger: '#FFFFFF',
    onSafe: '#FFFFFF',
  },
  dark: {
    text: '#FFFFFF',
    textSecondary: '#A6ABB3',
    background: '#000000',
    backgroundElement: '#17181A',
    backgroundSelected: '#232427',
    border: '#2A2C30',

    safe: '#2ECC71',
    safeSoft: '#0F2A1C',
    safeStrong: '#34D399',

    danger: '#FF453A',
    dangerSoft: '#3A1315',
    dangerStrong: '#FF6961',

    onDanger: '#FFFFFF',
    onSafe: '#04140C',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const Radius = {
  small: 10,
  medium: 16,
  large: 24,
  pill: 999,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;

/**
 * Elevation presets — the one piece of visual depth this app was missing.
 * Every card, button and floating control used a flat fill + hairline
 * border and nothing else, which is what reads as "generic/AI-generated"
 * at a glance. iOS gets a real shadow; Android gets its elevation
 * equivalent (shadow* properties are silently ignored there).
 */
const isAndroid = Platform.OS === 'android';

export const Shadows = {
  none: {},
  card: isAndroid
    ? { elevation: 2 }
    : { shadowColor: '#000', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.06, shadowRadius: 16 },
  button: isAndroid
    ? { elevation: 4 }
    : { shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.16, shadowRadius: 10 },
  buttonPressed: isAndroid
    ? { elevation: 1 }
    : { shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.08, shadowRadius: 3 },
  raised: isAndroid
    ? { elevation: 10 }
    : { shadowColor: '#000', shadowOffset: { width: 0, height: 14 }, shadowOpacity: 0.18, shadowRadius: 30 },
} as const;
