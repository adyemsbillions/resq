import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OnboardingSheet } from '@/components/OnboardingSheet';
import { PrimaryButton } from '@/components/PrimaryButton';
import { SectionCard } from '@/components/SectionCard';
import { StatusRing } from '@/components/StatusRing';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useResQ } from '@/context/ResQProvider';
import { useTheme } from '@/hooks/use-theme';

export default function HomeScreen() {
  const theme = useTheme();
  const {
    ready,
    settings,
    contacts,
    incidents,
    isListening,
    isRecording,
    listenerError,
    saveSettings,
    triggerSOS,
    startSilentRecording,
    stopSilentRecording,
  } = useResQ();
  const [sending, setSending] = useState(false);

  const armed = settings.wakeListeningEnabled;
  const lastIncident = incidents[0];

  const handleTrigger = async () => {
    setSending(true);
    try {
      await triggerSOS('manual');
    } finally {
      setSending(false);
    }
  };

  const toggleArmed = async (value: boolean) => {
    if (value && contacts.length === 0) {
      Alert.alert(
        'Add a contact first',
        'RESQ needs at least one emergency contact before it can arm wake-phrase listening.',
      );
      return;
    }
    await saveSettings({ wakeListeningEnabled: value });
  };

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <View style={styles.headerRow}>
            <View>
              <ThemedText type="title" style={styles.title}>
                RESQ
              </ThemedText>
              <ThemedText themeColor="textSecondary">
                {armed ? 'Armed — listening for your wake phrase' : 'Disarmed'}
              </ThemedText>
            </View>
            <View
              style={[
                styles.pill,
                { backgroundColor: armed ? theme.safeSoft : theme.backgroundElement, borderColor: theme.border },
              ]}>
              <View style={[styles.dot, { backgroundColor: armed ? theme.safe : theme.textSecondary }]} />
              <ThemedText type="small" style={{ color: armed ? theme.safeStrong : theme.textSecondary }}>
                {armed ? (isListening ? 'Listening' : 'Starting…') : 'Off'}
              </ThemedText>
              <Switch
                value={armed}
                onValueChange={toggleArmed}
                trackColor={{ true: theme.safe, false: theme.backgroundSelected }}
              />
            </View>
          </View>

          <View style={styles.ringWrap}>
            <StatusRing onTrigger={handleTrigger} busy={sending} />
          </View>

          {listenerError ? (
            <SectionCard style={{ borderColor: theme.danger }}>
              <ThemedText type="small" style={{ color: theme.danger }}>
                Wake-phrase listener: {listenerError}
              </ThemedText>
            </SectionCard>
          ) : null}

          <SectionCard title="Silent recording" subtitle={settings.recordPhrase}>
            <PrimaryButton
              label={isRecording ? 'Stop recording' : 'Start silent recording'}
              variant={isRecording ? 'danger' : 'outline'}
              onPress={() => (isRecording ? stopSilentRecording() : startSilentRecording('manual'))}
            />
          </SectionCard>

          <SectionCard title="At a glance">
            <View style={styles.statsRow}>
              <Stat label="Contacts" value={String(contacts.length)} />
              <Stat label="Incidents" value={String(incidents.length)} />
              <Stat
                label="Last alert"
                value={lastIncident ? new Date(lastIncident.createdAt).toLocaleDateString() : '—'}
              />
            </View>
          </SectionCard>

          <SectionCard title="Wake phrases" subtitle="Change these any time in Settings.">
            <ThemedText type="small" themeColor="textSecondary">
              SOS: “{settings.sosPhrase}”
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Recording: “{settings.recordPhrase}”
            </ThemedText>
          </SectionCard>
        </ScrollView>
      </SafeAreaView>
      <OnboardingSheet visible={ready && !settings.onboardingComplete} onDone={() => {}} />
    </ThemedView>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <ThemedText type="subtitle" style={styles.statValue}>
        {value}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: { flex: 1, alignItems: 'center' },
  scroll: {
    width: '100%',
    maxWidth: MaxContentWidth,
    paddingHorizontal: Spacing.four,
    paddingBottom: BottomTabInset + Spacing.four,
    gap: Spacing.four,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginTop: Spacing.three,
    gap: Spacing.two,
  },
  title: { fontSize: 34, lineHeight: 38 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    paddingVertical: Spacing.one,
    paddingHorizontal: Spacing.two,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  ringWrap: { alignItems: 'center', paddingVertical: Spacing.four },
  statsRow: { flexDirection: 'row', justifyContent: 'space-between' },
  stat: { alignItems: 'center', gap: 2 },
  statValue: { fontSize: 24, lineHeight: 28 },
});
