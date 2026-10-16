/**
 * RESQ design system — white, black, green, red, on purpose:
 *  - green  = safe / armed / all-clear
 *  - red    = danger / SOS / recording live
 *  - black & white = the neutral chrome everything else sits on
 * No other hues are introduced anywhere in the app.
 *
 * The palette is layered: `background` is the page canvas, `surface` is a card
 * sitting on it, and `surfaceElevated` is a control lifted above the card. In
 * dark mode these step from near-black up through two greys so depth reads
 * without a single shadow — the detail that separates a premium product from a
 * flat template. Older token names (backgroundElement/backgroundSelected) are
 * kept as aliases so nothing that referenced them breaks.
 */

import '@/global.css';

import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#0B0B0C',
    textSecondary: '#5B5F66',
    textTertiary: '#8A8F97',

    background: '#F6F7F9',
    surface: '#FFFFFF',
    surfaceElevated: '#FFFFFF',
    surfaceSunken: '#EEF0F3',
    // Back-compat aliases
    backgroundElement: '#FFFFFF',
    backgroundSelected: '#E9EAEC',

    border: '#E4E6EA',
    borderStrong: '#D3D6DB',
    hairline: '#ECEEF1',

    safe: '#12A150',
    safeSoft: '#E3F6EC',
    safeStrong: '#0B7A3C',

    danger: '#E4152B',
    dangerSoft: '#FDE8EA',
    dangerStrong: '#B10D20',

    warning: '#B5730A',
    warningSoft: '#FBEFD9',

    onDanger: '#FFFFFF',
    onSafe: '#FFFFFF',

    overlay: 'rgba(11,11,12,0.45)',
    shadow: '#0B0B0C',
  },
  dark: {
    text: '#F6F7F8',
    textSecondary: '#9BA1A9',
    textTertiary: '#6C727B',

    background: '#0A0B0C',
    surface: '#141619',
    surfaceElevated: '#1C1F23',
    surfaceSunken: '#0E0F11',
    // Back-compat aliases
    backgroundElement: '#141619',
    backgroundSelected: '#262A30',

    border: '#262A30',
    borderStrong: '#343941',
    hairline: '#1E2126',

    safe: '#2FD27A',
    safeSoft: '#0F2A1C',
    safeStrong: '#38E089',

    danger: '#FF4D47',
    dangerSoft: '#2A1113',
    dangerStrong: '#FF6F6A',

    warning: '#E0A33B',
    warningSoft: '#2A2110',

    onDanger: '#FFFFFF',
    onSafe: '#04140C',

    overlay: 'rgba(0,0,0,0.6)',
    shadow: '#000000',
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
  medium: 14,
  large: 20,
  xlarge: 28,
  pill: 999,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;

/**
 * Elevation presets. iOS gets a real shadow; Android gets its elevation
 * equivalent (shadow* properties are silently ignored there). In dark mode a
 * black shadow mostly disappears, which is why the surfaces above are layered —
 * depth comes from the step in surface colour, not only the shadow.
 */
const isAndroid = Platform.OS === 'android';

export const Shadows = {
  none: {},
  card: isAndroid
    ? { elevation: 1 }
    : { shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.05, shadowRadius: 14 },
  button: isAndroid
    ? { elevation: 3 }
    : { shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.14, shadowRadius: 10 },
  buttonPressed: isAndroid
    ? { elevation: 1 }
    : { shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.08, shadowRadius: 3 },
  raised: isAndroid
    ? { elevation: 8 }
    : { shadowColor: '#000', shadowOffset: { width: 0, height: 16 }, shadowOpacity: 0.2, shadowRadius: 32 },
} as const;
