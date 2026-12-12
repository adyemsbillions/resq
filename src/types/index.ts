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
  /**
   * While RESQ is armed, bounce anyone out of the phone's Settings app — so a
   * thief can't open App info → Force stop, turn off the accessibility guard,
   * or flip data/location off. Needs the same accessibility guard enabled. Off
   * by default. Only the system Settings app is blocked (never RESQ's own
   * screens); the owner reaches Settings again by disarming.
   */
  blockSettingsWhileArmed?: boolean;
  /**
   * Find-my-phone over SMS: while on, the phone replies to the owner's secret
   * "RESQ FIND <code>" text with its location, even with mobile data off.
   * Needs RECEIVE_SMS + SEND_SMS. Off by default. See findMyPhoneService.ts.
   */
  findMyPhoneEnabled?: boolean;
  /**
   * The secret locate code the owner texts to find this phone. Required before
   * find-my-phone can be turned on. Anyone who knows it can locate this phone.
   * TODO(security phase): move to SecureStore alongside the PINs.
   */
  findPin?: string;
  /**
   * SIM-change alert: if the SIM is swapped (usually after a theft), text the
   * emergency contacts the new SIM's details and the phone's location. Needs
   * READ_PHONE_STATE + SEND_SMS and at least one contact. Off by default.
   * See SimWatch and findMyPhoneService.ts.
   */
  simChangeAlert?: boolean;
  /**
   * Theft-moment alert: while armed, text the emergency contacts a location the
   * instant the phone is switched off or a SIM is pulled — reacting in the
   * seconds before it goes dark. Needs SEND_SMS, location and at least one
   * contact. Off by default. See ResqAntiTheft.
   */
  theftMomentAlert?: boolean;
  /**
   * Hardened mode: allow the remote "RESQ WIPE <code>" SMS command to factory-
   * reset this phone. Irreversible, so off by default and only works when RESQ
   * is an active device admin. See ResqAdmin / hardenedService.ts.
   */
  remoteWipeAllowed?: boolean;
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
