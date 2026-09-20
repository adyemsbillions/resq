import * as Haptics from 'expo-haptics';

/**
 * Short vibrations that confirm something happened without making a sound.
 *
 * This matters more than usual in RESQ: the whole point is that a person can
 * trigger help without looking at the screen — often with the phone in a
 * pocket or held out of sight. A small pulse is the only feedback they get
 * that the phrase was heard and the alert is on its way.
 *
 * Every call is fire-and-forget and swallows its own errors. Haptics are
 * unavailable on some devices and in emulators, and a missing vibrator must
 * never interrupt an SOS.
 */

function impact(style: Haptics.ImpactFeedbackStyle): void {
  Haptics.impactAsync(style).catch(() => {});
}

function notify(type: Haptics.NotificationFeedbackType): void {
  Haptics.notificationAsync(type).catch(() => {});
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Two quick taps — recording has started. */
export async function pulseRecordingStarted(): Promise<void> {
  impact(Haptics.ImpactFeedbackStyle.Medium);
  await wait(140);
  impact(Haptics.ImpactFeedbackStyle.Medium);
}

/** One soft tap plus a success pattern — recording stopped and saved. */
export function pulseRecordingSaved(): void {
  notify(Haptics.NotificationFeedbackType.Success);
}

/**
 * Three firm pulses as the SOS goes out. Deliberately the strongest pattern
 * in the app, and deliberately distinct from the recording ones, so it can be
 * told apart by feel alone.
 */
export async function pulseSosTriggered(): Promise<void> {
  for (let i = 0; i < 3; i += 1) {
    impact(Haptics.ImpactFeedbackStyle.Heavy);
    if (i < 2) await wait(120);
  }
}

/** The alert reached your contacts. */
export function pulseSosDelivered(): void {
  notify(Haptics.NotificationFeedbackType.Success);
}

/** Something didn't go through — worth feeling, since nobody may be looking. */
export function pulseFailed(): void {
  notify(Haptics.NotificationFeedbackType.Error);
}
