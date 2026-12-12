import React, { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { listContacts } from '@/services/contactsService';
import { listIncidents } from '@/services/incidentService';
import { registerPushToken } from '@/services/pushService';
import {
  cancelCrashCountdown,
  confirmSafe,
  configureLockdown,
  configureSettingsBlock,
  configureMotionTriggers,
  configureListener,
  getEngineState,
  setArmed,
  startSilentRecording,
  stopSilentRecording,
  subscribeEngine,
  toggleSilentRecording,
  triggerSOS,
  type SafeResult,
  type TriggerSource,
} from '@/services/resqEngine';
import { getSettings, updateSettings } from '@/services/settingsService';
import {
  setDisguise,
  setServiceNotificationText,
  setFinderConfig,
  setFinderNumbers,
  setSimAlert,
  setTheftAlert,
  checkSimChange,
  setRemoteWipeAllowed,
} from '@/services/listenerService';
import { translate } from '@/i18n/translate';
import { AppSettings, DEFAULT_SETTINGS, EmergencyContact, Incident } from '@/types';

interface ResQContextValue {
  ready: boolean;
  settings: AppSettings;
  contacts: EmergencyContact[];
  incidents: Incident[];
  isListening: boolean;
  isRecording: boolean;
  listenerError: string | null;
  /** An SOS is active and waiting for "I'm safe". */
  sosActive: boolean;
  /** Ends an active SOS. 'wrong-pin' if the safety PIN didn't match. */
  confirmSafe: (pin: string) => Promise<SafeResult>;
  /** Seconds left before a crash-detected SOS, or null. */
  crashCountdown: number | null;
  /** "I'm OK" — cancels a crash countdown. */
  cancelCrashCountdown: () => void;
  refreshContacts: () => Promise<void>;
  refreshIncidents: () => Promise<void>;
  saveSettings: (patch: Partial<AppSettings>) => Promise<void>;
  triggerSOS: (source: TriggerSource, note?: string) => Promise<void>;
  startSilentRecording: (source: TriggerSource) => Promise<void>;
  stopSilentRecording: () => Promise<void>;
  /** Start if idle, stop-and-save if already recording — what the record phrase does. */
  toggleSilentRecording: (source: TriggerSource) => Promise<void>;
}

const ResQContext = createContext<ResQContextValue | null>(null);

/**
 * The UI's view onto RESQ. The actual work — wake phrase, SOS, recording,
 * arming — lives in services/resqEngine.ts, outside React, so it survives the
 * component tree being unmounted when the app is swiped away. This provider
 * only loads data for the screens, feeds settings into the engine and
 * re-renders on engine state changes. Nothing here stops on unmount.
 */
export function ResQProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [contacts, setContacts] = useState<EmergencyContact[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const engine = useSyncExternalStore(subscribeEngine, getEngineState);

  const refreshContacts = useCallback(async () => setContacts(await listContacts()), []);
  const refreshIncidents = useCallback(async () => setIncidents(await listIncidents()), []);

  useEffect(() => {
    (async () => {
      const [loadedSettings, loadedContacts, loadedIncidents] = await Promise.all([
        getSettings(),
        listContacts(),
        listIncidents(),
      ]);
      setSettings(loadedSettings);
      setContacts(loadedContacts);
      setIncidents(loadedIncidents);
      setReady(true);
    })();
  }, []);

  // The engine bumps this whenever it writes an incident — including from the
  // background, before this provider even existed.
  useEffect(() => {
    if (ready) void refreshIncidents();
  }, [ready, engine.incidentsVersion, refreshIncidents]);

  const saveSettings = useCallback(async (patch: Partial<AppSettings>) => {
    const next = await updateSettings(patch);
    setSettings(next);
  }, []);

  // Feed settings into the engine. Both calls are idempotent, so re-running
  // them when the UI remounts after a swipe-away changes nothing.
  useEffect(() => {
    if (!ready) return;
    configureListener({
      enabled: settings.wakeListeningEnabled,
      sosPhrase: settings.sosPhrase,
      recordPhrase: settings.recordPhrase,
      stopPhrase: settings.stopPhrase,
      sensitivity: settings.phraseSensitivity,
    });
  }, [
    ready,
    settings.wakeListeningEnabled,
    settings.sosPhrase,
    settings.recordPhrase,
    settings.stopPhrase,
    settings.phraseSensitivity,
  ]);

  // The permanent background notification, in the person's language. Declared
  // before the arming effect so the service starts with the right text.
  useEffect(() => {
    if (!ready) return;
    setServiceNotificationText(
      translate(settings.language, 'service.title'),
      translate(settings.language, 'service.body'),
    );
  }, [ready, settings.language]);

  // Disguise: launcher icon/name + a plain notification with no SOS buttons.
  useEffect(() => {
    if (!ready) return;
    void setDisguise(
      !!settings.disguise,
      translate(settings.language, 'disguise.notifTitle'),
      translate(settings.language, 'disguise.notifBody'),
    );
  }, [ready, settings.disguise, settings.language]);

  useEffect(() => {
    if (!ready) return;
    setArmed(settings.wakeListeningEnabled, settings.authToken);
  }, [ready, settings.wakeListeningEnabled, settings.authToken]);

  // Shake-to-SOS and crash detection run natively inside the background
  // service, so they work with the screen off; the switches are persisted there.
  useEffect(() => {
    if (!ready) return;
    configureMotionTriggers(!!settings.shakeToSos, !!settings.crashDetection);
  }, [ready, settings.shakeToSos, settings.crashDetection]);

  useEffect(() => {
    if (!ready) return;
    configureLockdown(!!settings.lockdownDuringSos);
  }, [ready, settings.lockdownDuringSos]);

  useEffect(() => {
    if (!ready) return;
    configureSettingsBlock(!!settings.blockSettingsWhileArmed);
  }, [ready, settings.blockSettingsWhileArmed]);

  // Find-my-phone over SMS: keep the native receiver's config in step with
  // settings. Permissions are requested in Settings when turning it on, not here.
  useEffect(() => {
    if (!ready) return;
    void setFinderConfig(!!settings.findMyPhoneEnabled, settings.findPin ?? '');
  }, [ready, settings.findMyPhoneEnabled, settings.findPin]);

  // SIM-change alert: keep native in step with the switch, push the contacts it
  // should text (read by the boot receiver with no running app), and check once
  // on launch as a backup to the boot-time check.
  useEffect(() => {
    if (!ready) return;
    void setSimAlert(!!settings.simChangeAlert);
  }, [ready, settings.simChangeAlert]);

  // Theft-moment alert: keep native in step with the switch. The burst itself
  // fires from the armed foreground service (on shutdown / SIM pull).
  useEffect(() => {
    if (!ready) return;
    void setTheftAlert(!!settings.theftMomentAlert);
  }, [ready, settings.theftMomentAlert]);

  useEffect(() => {
    if (!ready) return;
    void setFinderNumbers(contacts.map((c) => c.phone).filter(Boolean));
  }, [ready, contacts]);

  useEffect(() => {
    if (!ready) return;
    void checkSimChange();
  }, [ready]);

  // Hardened mode: keep the remote-wipe opt-in in step with native.
  useEffect(() => {
    if (!ready) return;
    void setRemoteWipeAllowed(!!settings.remoteWipeAllowed);
  }, [ready, settings.remoteWipeAllowed]);

  // Hand this device's push token to the backend once the person is signed
  // in, so an admin has somewhere to send notifications. Re-runs if the
  // token changes (a fresh sign-in), and is safe to repeat — the endpoint
  // upserts on the token. Entirely best-effort: it never blocks or reports.
  useEffect(() => {
    if (!ready || !settings.authToken) return;
    registerPushToken(settings.authToken).catch(() => {});
  }, [ready, settings.authToken]);

  const value = useMemo<ResQContextValue>(
    () => ({
      ready,
      settings,
      contacts,
      incidents,
      isListening: engine.isListening,
      isRecording: engine.isRecording,
      listenerError: engine.listenerError,
      sosActive: engine.sosActive,
      confirmSafe,
      crashCountdown: engine.crashCountdown,
      cancelCrashCountdown,
      refreshContacts,
      refreshIncidents,
      saveSettings,
      triggerSOS,
      startSilentRecording,
      stopSilentRecording,
      toggleSilentRecording,
    }),
    [
      ready,
      settings,
      contacts,
      incidents,
      engine.isListening,
      engine.isRecording,
      engine.listenerError,
      engine.sosActive,
      engine.crashCountdown,
      refreshContacts,
      refreshIncidents,
      saveSettings,
    ],
  );

  return <ResQContext.Provider value={value}>{children}</ResQContext.Provider>;
}

export function useResQ(): ResQContextValue {
  const ctx = useContext(ResQContext);
  if (!ctx) throw new Error('useResQ must be used within a ResQProvider');
  return ctx;
}
