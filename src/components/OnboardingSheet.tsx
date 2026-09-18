import * as Location from 'expo-location';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { useState } from 'react';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PrimaryButton } from '@/components/PrimaryButton';
import { SectionCard } from '@/components/SectionCard';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ensureNotificationPermission } from '@/services/notificationService';
import { useResQ } from '@/context/ResQProvider';

export function OnboardingSheet({ visible, onDone }: { visible: boolean; onDone: () => void }) {
  const theme = useTheme();
  const { saveSettings } = useResQ();
  const [granting, setGranting] = useState(false);
  const [grants, setGrants] = useState({ location: false, mic: false, speech: false, notifications: false });

  const requestAll = async () => {
    setGranting(true);
    const location = await Location.requestForegroundPermissionsAsync();
    const mic = await requestRecordingPermissionsAsync();
    const speech = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    const notif = await ensureNotificationPermission();
    setGrants({
      location: !!location.granted,
      mic: !!mic.granted,
      speech: !!speech.granted,
      notifications: notif,
    });
    setGranting(false);
  };

  const finish = async () => {
    await saveSettings({ onboardingComplete: true });
    onDone();
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet">
      <ThemedView style={styles.flex}>
        <SafeAreaView style={styles.flex}>
          <ScrollView contentContainerStyle={styles.content}>
            <ThemedText type="title" style={styles.title}>
              Welcome to RESQ
            </ThemedText>
            <ThemedText themeColor="textSecondary">
              RESQ listens for a wake phrase and can silently alert your emergency contacts with your
              location, start a silent recording, or notify the police — all without touching your phone.
            </ThemedText>

            <SectionCard
              title="1. Grant permissions"
              subtitle="Location, microphone, speech recognition and notifications are all required for RESQ to work.">
              <PrimaryButton
                label={granting ? 'Requesting…' : 'Grant all permissions'}
                variant="safe"
                loading={granting}
                onPress={requestAll}
              />
              <View style={styles.grantList}>
                <GrantLine ok={grants.location} label="Location" />
                <GrantLine ok={grants.mic} label="Microphone" />
                <GrantLine ok={grants.speech} label="Speech recognition" />
                <GrantLine ok={grants.notifications} label="Notifications" />
              </View>
            </SectionCard>

            <SectionCard
              title="2. Add emergency contacts"
              subtitle="You can do this now from the Contacts tab, or after setup.">
              <ThemedText type="small" themeColor="textSecondary">
                Add at least one primary contact so an SOS has somewhere to go. Add a police / authority
                contact if you want to file formal reports from RESQ.
              </ThemedText>
            </SectionCard>

            <SectionCard
              title="3. Know the limits"
              subtitle="Read this once — it explains why some things need a tap.">
              <ThemedText type="small" themeColor="textSecondary">
                Neither iOS nor Android lets an app send SMS with zero user interaction unless it talks to
                a backend server. RESQ does this silently when you set a webhook URL in Settings connected
                to your own SMS provider; otherwise it opens the message app pre-filled and you tap send
                once. Voice detection only runs while RESQ is open on screen — use the notification's
                "Send SOS now" button, or the hold-to-send button on Home, any other time.
              </ThemedText>
            </SectionCard>

            <PrimaryButton label="Get started" variant="danger" onPress={finish} style={{ marginTop: Spacing.two }} />
          </ScrollView>
        </SafeAreaView>
      </ThemedView>
    </Modal>
  );
}

function GrantLine({ ok, label }: { ok: boolean; label: string }) {
  const theme = useTheme();
  return (
    <ThemedText type="small" style={{ color: ok ? theme.safe : theme.textSecondary }}>
      {ok ? '✓' : '—'} {label}
    </ThemedText>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: Spacing.four, gap: Spacing.four },
  title: { fontSize: 32, lineHeight: 38 },
  grantList: { gap: Spacing.one, marginTop: Spacing.two },
});
