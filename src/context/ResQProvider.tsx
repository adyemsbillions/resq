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
  addNotificationActionListener,
  dismissListeningNotification,
  showListeningNotification,
} from '@/services/notificationService';
import { pulseFailed, pulseSosDelivered, pulseSosTriggered } from '@/services/feedbackService';
import { registerPushToken } from '@/services/pushService';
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
  /** Start if idle, stop-and-save if already recording — what the record phrase does. */
  toggleSilentRecording: (source: TriggerSource) => Promise<void>;
}

const ResQContext = createContext<ResQContextValue | null>(null);

export function ResQProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [contacts, setContacts] = useState<EmergencyContact[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const activeRecordingIncidentId = useRef<string | null>(null);
  // true when the current recording is attached to an existing incident
  // (auto-record-on-SOS) rather than being its own standalone recording —
  // see stopSilentRecording below for why this matters.
  const activeRecordingIsAttached = useRef(false);
  // Guards against one spoken phrase firing several overlapping SOS sends.
  const sosInFlight = useRef(false);
  const recordToggleInFlight = useRef(false);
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
      const attached = !!existingIncidentId;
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
      activeRecordingIsAttached.current = attached;
      const started = await recorder.start();
      if (!started) {
        if (!attached) {
          await updateIncident(incidentId, {
            status: 'failed',
            error: 'The microphone could not be opened. Check that RESQ still has microphone permission, and that no other app is using it.',
          });
        }
        await refreshIncidents();
        activeRecordingIncidentId.current = null;
        activeRecordingIsAttached.current = false;
        return;
      }
      await refreshIncidents();
    },
    [recorder, refreshIncidents],
  );

  const triggerSOS = useCallback(
    async (source: TriggerSource, note?: string) => {
      // The wake phrase can match on several interim transcripts in a row.
      // Without this guard each one starts its own SOS, so contacts get a
      // burst of duplicate texts off a single spoken sentence.
      if (sosInFlight.current) {
        console.warn('[resq] SOS already in flight — ignoring duplicate trigger');
        return;
      }
      sosInFlight.current = true;

      // Fire immediately, before any network or GPS work — this is the
      // confirmation that the phrase registered, and it has to arrive while
      // the person is still wondering whether it worked.
      void pulseSosTriggered();

      try {
        const recipients = alertRecipients(contacts);

        // Log the incident before anything that can block, so a crash or a
        // dead network still leaves a record of the attempt.
        const incident = await createIncident({
          kind: 'sos',
          triggeredBy: source,
          location: null,
          note,
          notifiedContactIds: recipients.map((c) => c.id),
          status: 'pending',
        });
        await refreshIncidents();

        // Start recording and fetch the location CONCURRENTLY. Recording
        // used to wait until after the alert had been sent, which meant a
        // slow GPS fix cost us the first several seconds of audio — exactly
        // the seconds that matter most.
        const recordingStarted =
          settings.autoRecordOnSos && !recorder.isRecording
            ? startSilentRecordingInternal(source, incident.id)
            : Promise.resolve();

        const location = await captureLocation();
        if (location) await updateIncident(incident.id, { location });

        const message = buildAlertMessage(location, note);
        const outcome = await sendSilentAlert({
          webhookUrl: settings.webhookUrl,
          recipients,
          message,
          location,
          incidentId: incident.id,
          authToken: settings.authToken,
        });

        await updateIncident(incident.id, {
          status: outcome.status,
          channel: outcome.channel,
          error: outcome.error,
        });

        // Distinct second buzz once the outcome is known, so the person can
        // tell "sent" from "failed" without unlocking the phone.
        if (outcome.status === 'sent') {
          pulseSosDelivered();
        } else {
          pulseFailed();
        }

        await recordingStarted;
        await refreshIncidents();
      } finally {
        sosInFlight.current = false;
      }
    },
    [
      contacts,
      settings,
      recorder.isRecording,
      refreshIncidents,
      startSilentRecordingInternal,
    ],
  );

  const startSilentRecording = useCallback(
    (source: TriggerSource) => startSilentRecordingInternal(source),
    [startSilentRecordingInternal],
  );

  const stopSilentRecording = useCallback(async () => {
    const incidentId = activeRecordingIncidentId.current;
    if (!incidentId) return;
    const attached = activeRecordingIsAttached.current;
    const result = await recorder.stop(incidentId);
    if (result) {
      // When this recording is attached to an existing SOS incident, only
      // add the recording fields — overwriting `status` here used to stomp
      // the SOS's own delivery outcome (sent/failed/partial) with 'saved',
      // silently losing whether the alert itself actually went out.
      await updateIncident(
        incidentId,
        attached
          ? { recordingUri: result.uri, recordingDurationMs: result.durationMs }
          : { status: 'saved', recordingUri: result.uri, recordingDurationMs: result.durationMs },
      );
    } else if (!attached) {
      await updateIncident(incidentId, {
        status: 'failed',
        error: 'The recording stopped but no audio file was produced, so there was nothing to save.',
      });
    }
    activeRecordingIncidentId.current = null;
    activeRecordingIsAttached.current = false;
    await refreshIncidents();
  }, [recorder, refreshIncidents]);

  /**
   * What the record phrase actually does. Saying it once starts a silent
   * recording; saying it again stops and saves that recording. Previously
   * the phrase only ever *started* one, so saying it a second time abandoned
   * the in-progress recording and opened a second incident on top of it —
   * there was no spoken way to finish a recording at all.
   */
  const toggleSilentRecording = useCallback(
    async (source: TriggerSource) => {
      if (recordToggleInFlight.current) return;
      recordToggleInFlight.current = true;
      try {
        if (activeRecordingIncidentId.current) {
          await stopSilentRecording();
        } else {
          await startSilentRecordingInternal(source);
        }
      } finally {
        recordToggleInFlight.current = false;
      }
    },
    [startSilentRecordingInternal, stopSilentRecording],
  );

  // The speech-recognition event handlers capture their callbacks once, so
  // they're dispatched through a ref that's refreshed every render. Passing
  // the functions directly meant the listener kept calling whichever version
  // existed on first render — closed over empty contacts and default
  // settings, since both load asynchronously after mount.
  // Synced in an effect, not assigned during render — writing a ref mid-render
  // is an impure render, and this app builds with React Compiler enabled.
  const phraseActions = useRef({
    triggerSOS,
    toggleSilentRecording,
    startSilentRecording,
    stopSilentRecording,
  });
  useEffect(() => {
    phraseActions.current = {
      triggerSOS,
      toggleSilentRecording,
      startSilentRecording,
      stopSilentRecording,
    };
  });

  const handleSosPhrase = useCallback(() => {
    phraseActions.current.triggerSOS('voice');
  }, []);

  // The record phrase only ever starts, and the stop phrase only ever stops.
  // Two distinct phrases beat one toggle here: under stress you shouldn't
  // have to remember whether you're currently recording to know what saying
  // the phrase will do.
  const handleRecordPhrase = useCallback(() => {
    if (activeRecordingIncidentId.current) return;
    phraseActions.current.startSilentRecording('voice');
  }, []);

  const handleStopPhrase = useCallback(() => {
    if (!activeRecordingIncidentId.current) return;
    phraseActions.current.stopSilentRecording();
  }, []);

  const { isListening, error: listenerError } = useWakeWordListener({
    enabled: settings.wakeListeningEnabled,
    sosPhrase: settings.sosPhrase,
    recordPhrase: settings.recordPhrase,
    stopPhrase: settings.stopPhrase,
    sensitivity: settings.phraseSensitivity,
    onSosPhrase: handleSosPhrase,
    onRecordPhrase: handleRecordPhrase,
    onStopPhrase: handleStopPhrase,
  });

  // Hand this device's push token to the backend once the person is signed
  // in, so an admin has somewhere to send notifications. Re-runs if the
  // token changes (a fresh sign-in), and is safe to repeat — the endpoint
  // upserts on the token. Entirely best-effort: it never blocks or reports.
  useEffect(() => {
    if (!ready || !settings.authToken) return;
    registerPushToken(settings.authToken).catch(() => {});
  }, [ready, settings.authToken]);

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
    const unsubscribe = addNotificationActionListener((action) => {
      if (action === ACTION_SOS) {
        phraseActions.current.triggerSOS('notification');
      } else if (action === ACTION_RECORD) {
        // Same toggle semantics as the spoken phrase, so the notification
        // button can also stop a recording it started.
        phraseActions.current.toggleSilentRecording('notification');
      }
    });
    return unsubscribe;
  }, []);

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
      toggleSilentRecording,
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
      toggleSilentRecording,
    ],
  );

  return <ResQContext.Provider value={value}>{children}</ResQContext.Provider>;
}

export function useResQ(): ResQContextValue {
  const ctx = useContext(ResQContext);
  if (!ctx) throw new Error('useResQ must be used within a ResQProvider');
  return ctx;
}
