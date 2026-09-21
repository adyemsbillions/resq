import { useCallback, useMemo, useRef, useState } from 'react';
import { requestRecordingPermissionsAsync, RecordingPresets, setAudioModeAsync, useAudioRecorder } from 'expo-audio';

import { pulseFailed, pulseRecordingSaved, pulseRecordingStarted } from '@/services/feedbackService';
import { persistRecording } from '@/services/recordingService';

export function useSilentRecorder() {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [isRecording, setIsRecording] = useState(false);
  const startedAtRef = useRef<number | null>(null);

  const start = useCallback(async (): Promise<boolean> => {
    const { granted } = await requestRecordingPermissionsAsync();
    if (!granted) return false;
    try {
      // Required by expo-audio — without explicitly enabling the recording
      // audio mode first, prepareToRecordAsync()/record() can silently no-op
      // (no thrown error, but no audio is actually captured), which is what
      // made both the manual button and the voice trigger look like they
      // "did nothing" even though the rest of the flow ran fine.
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      startedAtRef.current = Date.now();
      setIsRecording(true);
      // Two taps: the phrase was heard and the microphone is live. Often the
      // only confirmation available when the phone is out of sight.
      void pulseRecordingStarted();
      return true;
    } catch (error) {
      console.warn('[recorder] failed to start', error);
      setIsRecording(false);
      pulseFailed();
      return false;
    }
  }, [recorder]);

  const stop = useCallback(async (incidentId: string): Promise<{ uri: string; durationMs: number } | null> => {
    // Don't gate this on our own `isRecording` React state — it's set from
    // the closure captured when `stop` was last memoized, and if that ever
    // lags a render behind reality, this early-returned null and the Stop
    // button did visibly nothing. Just try to stop the real recorder
    // directly; if nothing was actually recording, expo-audio's own
    // rejection is caught below and we fall through cleanly.
    // Read the uri BEFORE stopping as well as after. expo-audio types it as
    // `string | null`, and which side of stop() it is populated on varies —
    // on some platforms it is set while recording and cleared on stop, on
    // others it only appears once stop() resolves. Relying on the post-stop
    // value alone meant a perfectly good recording was thrown away as
    // "Failed", because this returned null and the caller marked the
    // incident failed. Taking whichever one is non-null covers both.
    const uriBeforeStop = recorder.uri;

    try {
      await recorder.stop();
    } catch (error) {
      console.warn('[recorder] stop() threw (nothing was recording?)', error);
    }
    setIsRecording(false);
    const durationMs = startedAtRef.current ? Date.now() - startedAtRef.current : 0;
    startedAtRef.current = null;

    const cacheUri = recorder.uri ?? uriBeforeStop;
    if (!cacheUri) {
      console.warn('[recorder] stopped but no file uri was available before or after stop()');
      pulseFailed();
      return null;
    }

    try {
      const persistedUri = await persistRecording(cacheUri, incidentId);
      pulseRecordingSaved();
      return { uri: persistedUri, durationMs };
    } catch (error) {
      // Copying into durable storage failed — but the audio itself is still
      // sitting in the cache directory. Handing back the cache URI keeps a
      // usable recording (until the OS reclaims it) instead of discarding
      // evidence outright, which is what returning null here used to do.
      console.warn('[recorder] could not move the recording into app storage', error);
      pulseRecordingSaved();
      return { uri: cacheUri, durationMs };
    }
  }, [recorder]);

  return useMemo(() => ({ isRecording, start, stop }), [isRecording, start, stop]);
}
