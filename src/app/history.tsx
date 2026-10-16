import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { IncidentRow } from '@/components/IncidentRow';
import { RecordingPlayer } from '@/components/RecordingPlayer';
import { PrimaryButton } from '@/components/PrimaryButton';
import { SectionCard } from '@/components/SectionCard';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Radius, Shadows, Spacing } from '@/constants/theme';
import { useResQ } from '@/context/ResQProvider';
import { useTheme } from '@/hooks/use-theme';
import { buildAlertMessage, sendViaComposer } from '@/services/alertService';
import { alertRecipients } from '@/services/contactsService';
import { sendPoliceReport } from '@/services/reportService';
import { Incident } from '@/types';

export default function HistoryScreen() {
  const theme = useTheme();
  const { incidents, contacts, settings, refreshIncidents, isRecording } = useResQ();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);

  const policeContacts = contacts.filter((c) => c.role === 'police');
  const expanded = incidents.find((i) => i.id === expandedId) ?? null;

  const toggleExpand = (incident: Incident) => {
    setExpandedId(expandedId === incident.id ? null : incident.id);
    setNote('');
  };

  /**
   * Alerts are always sent automatically by the RESQ server; the app never
   * opens the message app on its own. This is the one exception, and it is
   * never automatic: if an alert genuinely failed to deliver — no signal, or
   * the server was unreachable — the person can deliberately push it out
   * themselves from here rather than having no way to reach anyone.
   */
  const resendByHand = async (incident: Incident) => {
    const recipients = alertRecipients(contacts);
    if (recipients.length === 0) {
      Alert.alert('No contacts', 'Add an emergency contact first.');
      return;
    }
    const outcome = await sendViaComposer(
      recipients,
      buildAlertMessage(incident.location, incident.note),
    );
    if (outcome.status === 'sent') {
      await refreshIncidents();
    } else if (outcome.error) {
      Alert.alert('Could not send', outcome.error);
    }
  };

  const fileReport = async () => {
    if (!expanded) return;
    setSending(true);
    try {
      const outcome = await sendPoliceReport({
        incident: expanded,
        note,
        webhookUrl: settings.webhookUrl,
        policeEmail: settings.policeReportEmail,
        policeContacts,
        authToken: settings.authToken,
      });
      if (outcome.status === 'sent') {
        Alert.alert('Report sent', `Delivered via ${outcome.channel}.`);
        setExpandedId(null);
      } else {
        Alert.alert('Could not send report', outcome.error ?? 'Unknown error');
      }
      await refreshIncidents();
    } finally {
      setSending(false);
    }
  };

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <ScrollView
          style={styles.scrollFlex}
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}>
          <View style={styles.headerBlock}>
            <ThemedText type="title">Activity</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Every SOS, recording and report, logged on this device. Alerts go out to your contacts
              automatically — nothing here is waiting on you.
            </ThemedText>
          </View>

          <SectionCard>
            {incidents.length === 0 ? (
              <View style={styles.empty}>
                <View style={[styles.emptyIcon, { backgroundColor: theme.surfaceSunken }]}>
                  <Ionicons name="time-outline" size={24} color={theme.textSecondary} />
                </View>
                <ThemedText type="heading">Nothing logged yet</ThemedText>
                <ThemedText type="caption" themeColor="textSecondary" style={{ textAlign: 'center' }}>
                  Your SOS alerts, recordings and reports will appear here.
                </ThemedText>
              </View>
            ) : (
              incidents.map((incident) => (
                <View key={incident.id}>
                  <IncidentRow incident={incident} onPress={() => toggleExpand(incident)} />
                  {expandedId === incident.id ? (
                    <View style={[styles.detail, { borderColor: theme.border, backgroundColor: theme.background }]}>
                      {incident.error ? (
                        <ThemedText type="small" style={{ color: theme.danger }}>
                          {incident.error}
                        </ThemedText>
                      ) : null}
                      {incident.kind === 'sos' && incident.status === 'failed' ? (
                        <PrimaryButton
                          label="This one failed — send it yourself"
                          variant="outline"
                          onPress={() => resendByHand(incident)}
                        />
                      ) : null}
                      {incident.recordingUri ? (
                        <RecordingPlayer
                          uri={incident.recordingUri}
                          fallbackDurationMs={incident.recordingDurationMs}
                          recordingInProgress={isRecording}
                        />
                      ) : null}
                      <ThemedText type="smallBold">File a police report for this incident</ThemedText>
                      <TextInput
                        placeholder="Add details for the report (optional)"
                        placeholderTextColor={theme.textSecondary}
                        value={note}
                        onChangeText={setNote}
                        multiline
                        style={[styles.input, { color: theme.text, borderColor: theme.border }]}
                      />
                      <PrimaryButton label="Send report" variant="neutral" loading={sending} onPress={fileReport} />
                      {policeContacts.length === 0 && !settings.webhookUrl && !settings.policeReportEmail ? (
                        <ThemedText type="small" themeColor="textSecondary">
                          Add a police contact, or a report email/webhook in Settings, to send this.
                        </ThemedText>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              ))
            )}
          </SectionCard>
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: { flex: 1, alignItems: 'center' },
  // See the same field in index.tsx: the ScrollView's outer `style` must be
  // bounded, or a parent with alignItems:'center' lets it size off its own
  // unwrapped content and push text past the screen edge instead of wrapping.
  scrollFlex: { flex: 1, width: '100%' },
  scroll: {
    width: '100%',
    maxWidth: MaxContentWidth,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: BottomTabInset + Spacing.four,
    gap: Spacing.four,
  },
  headerBlock: { gap: Spacing.one },
  empty: { alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.three },
  emptyIcon: {
    width: 52,
    height: 52,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.one,
  },
  detail: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.medium,
    padding: Spacing.three,
    gap: Spacing.two,
    marginTop: Spacing.two,
    marginBottom: Spacing.three,
    ...Shadows.card,
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.medium,
    padding: Spacing.three,
    minHeight: 72,
    textAlignVertical: 'top',
  },
});
