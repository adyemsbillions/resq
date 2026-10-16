import React, { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { listContacts } from '@/services/contactsService';
import { listIncidents } from '@/services/incidentService';
import { registerPushToken } from '@/services/pushService';
import {
  configureListener,
  getEngineState,
  setArmed,
  startSilentRecording,
  stopSilentRecording,
  subscribeEngine,
  toggleSilentRecording,
  triggerSOS,
  type TriggerSource,
} from '@/services/resqEngine';
import { getSettings, updateSettings } from '@/services/settingsService';
import { AppSettings, DEFAULT_SETTINGS, EmergencyContact, Incident } from '@/types';

interface ResQContextValue {
  ready: boolean;
  settings: AppSettings;
  contacts: EmergencyContact[];
  incidents: Incident[];
  isListening: boolean;
  isRecording: boolean;
  listenerError: string | null;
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

  useEffect(() => {
    if (!ready) return;
    setArmed(settings.wakeListeningEnabled, settings.authToken);
  }, [ready, settings.wakeListeningEnabled, settings.authToken]);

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
