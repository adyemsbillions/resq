import * as Notifications from 'expo-notifications';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { useSilentRecorder } from '@/hooks/useSilentRecorder';
import { useWakeWordListener } from '@/hooks/useWakeWordListener';
import { sendSilentAlert, buildAlertMessage } from '@/services/alertService';
import { alertRecipients, listContacts } from '@/services/contactsService';
import { createIncident, listIncidents, updateIncident } from '@/services/incidentService';
import { captureLocation } from '@/services/locationService';
import {
  ACTION_RECORD,
  ACTION_SOS,
  dismissListeningNotification,
  showListeningNotification,
} from '@/services/notificationService';
import { getSettings, updateSettings } from '@/services/settingsService';
import { AppSettings, DEFAULT_SETTINGS, EmergencyContact, Incident } from '@/types';

type TriggerSource = 'voice' | 'manual' | 'notification';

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
}

const ResQContext = createContext<ResQContextValue | null>(null);

export function ResQProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [contacts, setContacts] = useState<EmergencyContact[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const activeRecordingIncidentId = useRef<string | null>(null);
  const recorder = useSilentRecorder();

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

  const saveSettings = useCallback(async (patch: Partial<AppSettings>) => {
    const next = await updateSettings(patch);
    setSettings(next);
  }, []);

  const startSilentRecordingInternal = useCallback(
    async (source: TriggerSource, existingIncidentId?: string) => {
      const incidentId =
        existingIncidentId ??
        (
          await createIncident({
            kind: 'recording',
            triggeredBy: source,
            location: await captureLocation(),
            notifiedContactIds: [],
            status: 'pending',
          })
        ).id;
      activeRecordingIncidentId.current = incidentId;
      const started = await recorder.start();
      if (!started) {
        await updateIncident(incidentId, { status: 'failed', error: 'Microphone permission denied.' });
        await refreshIncidents();
        activeRecordingIncidentId.current = null;
        return;
      }
      await refreshIncidents();
    },
    [recorder, refreshIncidents],
  );

  const triggerSOS = useCallback(
    async (source: TriggerSource, note?: string) => {
      const location = await captureLocation();
      const recipients = alertRecipients(contacts);

      const incident = await createIncident({
        kind: 'sos',
        triggeredBy: source,
        location,
        note,
        notifiedContactIds: recipients.map((c) => c.id),
        status: 'pending',
      });

      const message = buildAlertMessage(location, note);
      const outcome = await sendSilentAlert({
        webhookUrl: settings.webhookUrl,
        recipients,
        message,
        location,
        incidentId: incident.id,
      });

      await updateIncident(incident.id, {
        status: outcome.status,
        channel: outcome.channel,
        error: outcome.error,
      });
      await refreshIncidents();

      if (settings.autoRecordOnSos && !recorder.isRecording) {
        await startSilentRecordingInternal(source, incident.id);
      }
    },
    [contacts, settings, recorder.isRecording, refreshIncidents, startSilentRecordingInternal],
  );

  const startSilentRecording = useCallback(
    (source: TriggerSource) => startSilentRecordingInternal(source),
    [startSilentRecordingInternal],
  );

  const stopSilentRecording = useCallback(async () => {
    const incidentId = activeRecordingIncidentId.current;
    if (!incidentId) return;
    const result = await recorder.stop(incidentId);
    if (result) {
      await updateIncident(incidentId, {
        status: 'saved',
        recordingUri: result.uri,
        recordingDurationMs: result.durationMs,
      });
    } else {
      await updateIncident(incidentId, { status: 'failed', error: 'Recording could not be saved.' });
    }
    activeRecordingIncidentId.current = null;
    await refreshIncidents();
  }, [recorder, refreshIncidents]);

  const { isListening, error: listenerError } = useWakeWordListener({
    enabled: settings.wakeListeningEnabled,
    sosPhrase: settings.sosPhrase,
    recordPhrase: settings.recordPhrase,
    onSosPhrase: () => triggerSOS('voice'),
    onRecordPhrase: () => startSilentRecording('voice'),
  });

  // Keep the "RESQ is listening" notification (with manual-trigger action
  // buttons) in sync with whether wake-word listening is turned on.
  useEffect(() => {
    if (settings.wakeListeningEnabled) {
      showListeningNotification();
    } else {
      dismissListeningNotification();
    }
  }, [settings.wakeListeningEnabled]);

  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const action = response.actionIdentifier;
      if (action === ACTION_SOS) {
        triggerSOS('notification');
      } else if (action === ACTION_RECORD) {
        startSilentRecording('notification');
      }
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [triggerSOS, startSilentRecording]);

  const value = useMemo<ResQContextValue>(
    () => ({
      ready,
      settings,
      contacts,
      incidents,
      isListening,
      isRecording: recorder.isRecording,
      listenerError,
      refreshContacts,
      refreshIncidents,
      saveSettings,
      triggerSOS,
      startSilentRecording,
      stopSilentRecording,
    }),
    [
      ready,
      settings,
      contacts,
      incidents,
      isListening,
      recorder.isRecording,
      listenerError,
      refreshContacts,
      refreshIncidents,
      saveSettings,
      triggerSOS,
      startSilentRecording,
      stopSilentRecording,
    ],
  );

  return <ResQContext.Provider value={value}>{children}</ResQContext.Provider>;
}

export function useResQ(): ResQContextValue {
  const ctx = useContext(ResQContext);
  if (!ctx) throw new Error('useResQ must be used within a ResQProvider');
  return ctx;
}
