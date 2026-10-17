import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Alert, Linking, StyleSheet, View } from 'react-native';

import { IncidentRow, incidentStatusKey } from '@/components/IncidentRow';
import { PrimaryButton } from '@/components/PrimaryButton';
import { RecordingPlayer } from '@/components/RecordingPlayer';
import { ThemedText } from '@/components/themed-text';
import { Screen } from '@/components/ui/Screen';
import { Sheet } from '@/components/ui/Sheet';
import { TextField } from '@/components/ui/TextField';
import { Radius, Shadows, Spacing } from '@/constants/theme';
import { useResQ } from '@/context/ResQProvider';
import { useTheme } from '@/hooks/use-theme';
import { useT, type T } from '@/i18n';
import { buildAlertMessage, sendViaComposer } from '@/services/alertService';
import { alertRecipients } from '@/services/contactsService';
import { locationMapsUrl } from '@/services/locationService';
import { sendPoliceReport } from '@/services/reportService';
import { Incident } from '@/types';

function dayLabel(ts: number, t: T): string {
  const d = new Date(ts);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return t('activity.today');
  if (d.toDateString() === yesterday.toDateString()) return t('activity.yesterday');
  return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

export default function HistoryScreen() {
  const theme = useTheme();
  const t = useT();
  const { incidents, contacts, settings, refreshIncidents, isRecording } = useResQ();
  const [openId, setOpenId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);

  const policeContacts = contacts.filter((c) => c.role === 'police');
  const open = incidents.find((i) => i.id === openId) ?? null;

  // Newest first, grouped by calendar day.
  const groups: { label: string; items: Incident[] }[] = [];
  for (const incident of incidents) {
    const label = dayLabel(incident.createdAt, t);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(incident);
    else groups.push({ label, items: [incident] });
  }

  const close = () => {
    setOpenId(null);
    setNote('');
  };

  /**
   * Alerts always go out automatically; this is the one deliberate, manual
   * fallback — for an alert that genuinely failed (no airtime, no data), the
   * person can push it out through their own messages app.
   */
  const resendByHand = async (incident: Incident) => {
    const recipients = alertRecipients(contacts);
    if (recipients.length === 0) {
      Alert.alert(t('activity.noContacts'), t('activity.noContactsBody'));
      return;
    }
    const outcome = await sendViaComposer(recipients, buildAlertMessage(incident.location, incident.note));
    if (outcome.status === 'sent') {
      await refreshIncidents();
    } else if (outcome.error) {
      Alert.alert(t('activity.couldNotSend'), outcome.error);
    }
  };

  const fileReport = async () => {
    if (!open) return;
    setSending(true);
    try {
      const outcome = await sendPoliceReport({
        incident: open,
        note,
        webhookUrl: settings.webhookUrl,
        policeEmail: settings.policeReportEmail,
        policeContacts,
        authToken: settings.authToken,
      });
      if (outcome.status === 'sent') {
        Alert.alert(t('activity.reportSent'), t('activity.reportSentBody'));
        close();
      } else {
        Alert.alert(t('activity.reportFailed'), outcome.error ?? '');
      }
      await refreshIncidents();
    } finally {
      setSending(false);
    }
  };

  const canReport = policeContacts.length > 0 || !!settings.webhookUrl || !!settings.policeReportEmail;

  return (
    <Screen
      title={t('activity.title')}
      subtitle={t('activity.subtitle')}
      overlay={
        <Sheet
          visible={!!open}
          onClose={close}
          title={open ? t(`incident.kind.${open.kind}`) : undefined}
          subtitle={open ? new Date(open.createdAt).toLocaleString() : undefined}>
          {open ? (
            <>
              <View style={[styles.statusPill, { backgroundColor: theme.surfaceSunken }]}>
                <ThemedText type="smallBold">{t(incidentStatusKey(open))}</ThemedText>
                <ThemedText type="caption" themeColor="textSecondary">
                  {' · '}
                  {t(`incident.via.${open.triggeredBy}`)}
                </ThemedText>
              </View>
              {open.resolvedAt ? (
                <ThemedText type="small" style={{ color: theme.safe }}>
                  {t('activity.resolvedAt', { time: new Date(open.resolvedAt).toLocaleTimeString() })}
                </ThemedText>
              ) : null}
              {open.error ? (
                <ThemedText type="small" style={{ color: theme.danger }}>
                  {open.error}
                </ThemedText>
              ) : null}
              {open.location ? (
                <PrimaryButton
                  label={t('activity.openMap')}
                  variant="outline"
                  icon="location"
                  onPress={() => Linking.openURL(locationMapsUrl(open.location!))}
                />
              ) : null}
              {open.kind === 'sos' && open.status === 'failed' ? (
                <PrimaryButton label={t('activity.resend')} variant="danger" icon="send" onPress={() => resendByHand(open)} />
              ) : null}
              {open.recordingUri ? (
                <RecordingPlayer
                  uri={open.recordingUri}
                  fallbackDurationMs={open.recordingDurationMs}
                  recordingInProgress={isRecording}
                />
              ) : null}

              <View style={[styles.divider, { backgroundColor: theme.hairline }]} />
              <ThemedText type="heading">{t('activity.reportTitle')}</ThemedText>
              <TextField
                value={note}
                onChangeText={setNote}
                placeholder={t('activity.reportPh')}
                multiline
                style={styles.multiline}
              />
              <PrimaryButton
                label={t('activity.sendReport')}
                variant="neutral"
                loading={sending}
                disabled={!canReport}
                onPress={fileReport}
              />
              {!canReport ? (
                <ThemedText type="caption" themeColor="textSecondary">
                  {t('activity.reportNeedsContact')}
                </ThemedText>
              ) : null}
            </>
          ) : null}
        </Sheet>
      }>
      {incidents.length === 0 ? (
        <View style={[styles.empty, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View style={[styles.emptyIcon, { backgroundColor: theme.surfaceSunken }]}>
            <Ionicons name="time-outline" size={26} color={theme.textSecondary} />
          </View>
          <ThemedText type="heading">{t('activity.emptyTitle')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
            {t('activity.emptyBody')}
          </ThemedText>
        </View>
      ) : (
        groups.map((group) => (
          <View key={group.label} style={styles.group}>
            <ThemedText type="label" themeColor="textTertiary" style={styles.groupLabel}>
              {group.label}
            </ThemedText>
            <View style={[styles.card, Shadows.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              {group.items.map((incident) => (
                <IncidentRow key={incident.id} incident={incident} onPress={() => setOpenId(incident.id)} />
              ))}
            </View>
          </View>
        ))
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: 'center' },
  empty: {
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.four,
    borderRadius: Radius.large,
    borderWidth: StyleSheet.hairlineWidth,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.one,
  },
  group: { gap: Spacing.two },
  groupLabel: { paddingHorizontal: Spacing.two },
  card: { borderRadius: Radius.large, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: Spacing.three },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Radius.pill,
  },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: Spacing.one },
  multiline: { minHeight: 80, textAlignVertical: 'top' },
});
