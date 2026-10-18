export type ContactRole = 'primary' | 'contact' | 'police';

export interface EmergencyContact {
  id: string;
  name: string;
  phone: string;
  email?: string;
  role: ContactRole;
  createdAt: number;
}

export interface IncidentLocation {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  capturedAt: number;
}

export type IncidentKind = 'sos' | 'recording' | 'report';
export type IncidentStatus = 'pending' | 'sent' | 'partial' | 'failed' | 'saved';
export type AlertChannel = 'device-sms' | 'webhook' | 'sms-composer' | 'local-only';

export interface Incident {
  id: string;
  kind: IncidentKind;
  createdAt: number;
  triggeredBy: 'voice' | 'manual' | 'notification' | 'volume' | 'shake' | 'crash';
  location: IncidentLocation | null;
  note?: string;
  recordingUri?: string;
  recordingDurationMs?: number;
  notifiedContactIds: string[];
  status: IncidentStatus;
  channel?: AlertChannel;
  error?: string;
  /** SOS only: when the person confirmed they were safe (with their real PIN). */
  resolvedAt?: number;
}

export interface AppSettings {
  sosPhrase: string;
  recordPhrase: string;
  /** Spoken phrase that ends an in-progress recording and saves it. */
  stopPhrase: string;
  /**
   * How close a spoken phrase has to be to count. 'sensitive' catches the most
   * mishearings; 'strict' fires only on a near-exact match. The SOS phrase is
   * always held a little stricter than the recording phrases, since a false
   * SOS texts your contacts and a false recording just saves some audio.
   */
  phraseSensitivity: 'strict' | 'balanced' | 'sensitive';
  wakeListeningEnabled: boolean;
  autoRecordOnSos: boolean;
  webhookUrl: string;
  policeReportEmail: string;
  onboardingComplete: boolean;
  locationGrantedAt?: number;
  /** Set once the phone number is verified via SMS code — see authService.ts. */
  authToken?: string;
  phone?: string;
  /**
   * Ends an active SOS ("I'm safe"). Without one, ending an SOS only needs a
   * confirmation tap — which anyone holding the phone could give.
   * TODO(security phase): move both PINs to SecureStore.
   */
  safetyPin?: string;
  /**
   * Entered instead of the safety PIN when someone is forcing you to cancel.
   * The app looks like it cancelled, but the SOS secretly stays active and
   * your contacts are told the cancel was forced.
   */
  duressPin?: string;
  /** Shake the phone hard (6 jolts in 2 s) to send an SOS. Off by default. */
  shakeToSos?: boolean;
  /** Ask "are you OK?" after a violent impact, then SOS if no answer. Off by default. */
  crashDetection?: boolean;
  /**
   * During an active SOS, resist the power menu and quick-settings shade
   * (needs the accessibility guard enabled). Off by default. Stops on the
   * safety PIN, and never fights the hardware force-restart.
   */
  lockdownDuringSos?: boolean;
  /** App language — see src/i18n. Defaults to English. */
  language?: 'en' | 'pcm' | 'ha' | 'yo' | 'ig';
  /**
   * Disguise mode: the home-screen icon becomes "Calculator", the app opens
   * to a working calculator, and the safety PIN followed by "=" opens RESQ.
   * Requires a safety PIN.
   */
  disguise?: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  sosPhrase: 'help me resq',
  recordPhrase: 'resq start recording',
  stopPhrase: 'resq stop recording',
  phraseSensitivity: 'sensitive',
  wakeListeningEnabled: false,
  autoRecordOnSos: true,
  webhookUrl: '',
  policeReportEmail: '',
  onboardingComplete: false,
};
