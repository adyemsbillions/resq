import { Ionicons } from '@expo/vector-icons';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { File } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/**
 * Plays and exports a saved recording.
 *
 * Recordings are written to the app's private storage
 * (…/com.craviifoods.resQ/files/resq-recordings/), which Android keeps hidden
 * from the Files app and the gallery. That is the right place for them — no
 * other app can read your evidence — but it also meant there was no way at
 * all to listen to one or get it off the phone. This is that way: play it
 * here, or hand it to the system share sheet to send it to WhatsApp, email,
 * Google Drive, or save a copy into Files.
 */

const MIME_BY_EXTENSION: Record<string, { mime: string; uti: string }> = {
  m4a: { mime: 'audio/mp4', uti: 'public.mpeg-4-audio' },
  mp4: { mime: 'audio/mp4', uti: 'public.mpeg-4-audio' },
  aac: { mime: 'audio/aac', uti: 'public.aac-audio' },
  mp3: { mime: 'audio/mpeg', uti: 'public.mp3' },
  wav: { mime: 'audio/wav', uti: 'com.microsoft.waveform-audio' },
  '3gp': { mime: 'audio/3gpp', uti: 'public.3gpp' },
};

function typeFor(uri: string) {
  const ext = uri.split('?')[0].split('.').pop()?.toLowerCase() ?? '';
  return MIME_BY_EXTENSION[ext] ?? MIME_BY_EXTENSION.m4a;
}

function clock(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}

interface Props {
  uri: string;
  /** Length recorded at capture time, shown before the player has loaded the file. */
  fallbackDurationMs?: number;
  /** Playback is blocked while the microphone is live, so the two never fight over audio. */
  recordingInProgress?: boolean;
}

export function RecordingPlayer({ uri, fallbackDurationMs, recordingInProgress }: Props) {
  const theme = useTheme();
  const [sharing, setSharing] = useState(false);

  // A cache-directory fallback recording can be cleared by the OS, and an
  // incident can outlive its file. Check before handing it to the player.
  const exists = useMemo(() => {
    try {
      return new File(uri).exists;
    } catch {
      return false;
    }
  }, [uri]);

  const player = useAudioPlayer(exists ? { uri } : null);
  const status = useAudioPlayerStatus(player);

  // Rewind at the end so the button reads "play" again and starts from zero.
  useEffect(() => {
    if (status.didJustFinish) {
      player.seekTo(0).catch(() => {});
    }
  }, [status.didJustFinish, player]);

  const duration = status.duration > 0 ? status.duration : (fallbackDurationMs ?? 0) / 1000;
  const progress = duration > 0 ? Math.min(1, status.currentTime / duration) : 0;

  const togglePlayback = async () => {
    if (status.playing) {
      player.pause();
      return;
    }
    if (recordingInProgress) {
      Alert.alert('Recording in progress', 'Stop the current recording before playing this one back.');
      return;
    }
    try {
      // Recording switches the session into record mode, which on iOS routes
      // playback to the quiet earpiece. Switch back so it plays out loud.
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    } catch {
      // Not fatal — worst case it plays quietly.
    }
    player.play();
  };

  const share = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert('Sharing unavailable', 'This device does not support sharing files.');
        return;
      }
      const { mime, uti } = typeFor(uri);
      await Sharing.shareAsync(uri, {
        mimeType: mime,
        UTI: uti,
        dialogTitle: 'Share RESQ recording',
      });
    } catch (error) {
      console.warn('[recording] share failed', error);
      Alert.alert('Could not share', 'The recording could not be opened for sharing.');
    } finally {
      setSharing(false);
    }
  };

  if (!exists) {
    return (
      <View style={[styles.wrap, { borderColor: theme.border }]}>
        <Ionicons name="alert-circle-outline" size={18} color={theme.textSecondary} />
        <ThemedText type="small" themeColor="textSecondary" style={styles.flex}>
          This recording's file is no longer on the phone.
        </ThemedText>
      </View>
    );
  }

  return (
    <View style={[styles.wrap, { borderColor: theme.border, backgroundColor: theme.background }]}>
      <Pressable
        onPress={togglePlayback}
        accessibilityRole="button"
        accessibilityLabel={status.playing ? 'Pause recording' : 'Play recording'}
        hitSlop={8}
        style={({ pressed }) => [
          styles.play,
          { backgroundColor: theme.safe, opacity: pressed ? 0.85 : 1 },
        ]}>
        <Ionicons name={status.playing ? 'pause' : 'play'} size={18} color={theme.onSafe} />
      </Pressable>

      <View style={styles.flex}>
        <View style={[styles.track, { backgroundColor: theme.backgroundSelected }]}>
          <View style={[styles.fill, { width: `${progress * 100}%`, backgroundColor: theme.safe }]} />
        </View>
        <ThemedText type="small" themeColor="textSecondary" style={styles.time}>
          {clock(status.currentTime)} / {clock(duration)}
        </ThemedText>
      </View>

      <Pressable
        onPress={share}
        disabled={sharing}
        accessibilityRole="button"
        accessibilityLabel="Share or save this recording"
        hitSlop={8}
        style={({ pressed }) => [
          styles.share,
          { borderColor: theme.border, opacity: sharing ? 0.5 : pressed ? 0.7 : 1 },
        ]}>
        <Ionicons name="share-outline" size={18} color={theme.text} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.two,
    borderRadius: Radius.medium,
    borderWidth: StyleSheet.hairlineWidth,
  },
  flex: { flex: 1, minWidth: 0 },
  play: {
    width: 40,
    height: 40,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2 },
  time: { marginTop: 4 },
  share: {
    width: 40,
    height: 40,
    borderRadius: Radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
