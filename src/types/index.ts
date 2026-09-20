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
export type AlertChannel = 'webhook' | 'sms-composer' | 'local-only';

export interface Incident {
  id: string;
  kind: IncidentKind;
  createdAt: number;
  triggeredBy: 'voice' | 'manual' | 'notification';
  location: IncidentLocation | null;
  note?: string;
  recordingUri?: string;
  recordingDurationMs?: number;
  notifiedContactIds: string[];
  status: IncidentStatus;
  channel?: AlertChannel;
  error?: string;
}

export interface AppSettings {
  sosPhrase: string;
  recordPhrase: string;
  /** Spoken phrase that ends an in-progress recording and saves it. */
  stopPhrase: string;
  wakeListeningEnabled: boolean;
  autoRecordOnSos: boolean;
  webhookUrl: string;
  policeReportEmail: string;
  onboardingComplete: boolean;
  locationGrantedAt?: number;
  /** Set once the phone number is verified via SMS code — see authService.ts. */
  authToken?: string;
  phone?: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  sosPhrase: 'help me resq',
  recordPhrase: 'resq start recording',
  stopPhrase: 'resq stop recording',
  wakeListeningEnabled: false,
  autoRecordOnSos: true,
  webhookUrl: '',
  policeReportEmail: '',
  onboardingComplete: false,
};
