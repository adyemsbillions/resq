import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LoginSheet } from '@/components/LoginSheet';
import { OnboardingSheet } from '@/components/OnboardingSheet';
import { PrimaryButton } from '@/components/PrimaryButton';
import { SectionCard } from '@/components/SectionCard';
import { StatusRing } from '@/components/StatusRing';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Shadows, Spacing } from '@/constants/theme';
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
    toggleSilentRecording,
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
        <ScrollView
          style={styles.scrollFlex}
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}>
          <View style={styles.headerRow}>
            <View style={styles.headerText}>
              <ThemedText type="title" numberOfLines={1}>
                RESQ
              </ThemedText>
              <ThemedText themeColor="textSecondary" numberOfLines={2}>
                {armed ? 'Armed — listening for your wake phrase' : 'Disarmed'}
              </ThemedText>
            </View>
            <View
              style={[
                styles.pill,
                { backgroundColor: armed ? theme.safeSoft : theme.backgroundElement, borderColor: theme.border },
              ]}>
              <View style={[styles.dot, { backgroundColor: armed ? theme.safe : theme.textSecondary }]} />
              <ThemedText
                type="small"
                numberOfLines={1}
                style={{ color: armed ? theme.safeStrong : theme.textSecondary }}>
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

          <SectionCard
            title="Silent recording"
            subtitle={
              isRecording
                ? `Recording now — say “${settings.stopPhrase}”, or tap below, to stop and save.`
                : `Say “${settings.recordPhrase}” to start recording hands-free.`
            }>
            <PrimaryButton
              label={isRecording ? 'Stop and save recording' : 'Start silent recording'}
              variant={isRecording ? 'danger' : 'outline'}
              onPress={() => toggleSilentRecording('manual')}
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

          <SectionCard title="Your phrases" subtitle="Change these any time in Settings.">
            <View style={styles.phraseRow}>
              <ThemedText type="smallBold" style={{ color: theme.danger }}>
                “{settings.sosPhrase}”
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Texts your contacts your location and starts recording. Sent automatically — you never
                tap anything. Your phone buzzes to confirm.
              </ThemedText>
            </View>
            <View style={styles.phraseRow}>
              <ThemedText type="smallBold" style={{ color: theme.safe }}>
                “{settings.recordPhrase}”
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Starts a recording saved to this phone only.
              </ThemedText>
            </View>
            <View style={styles.phraseRow}>
              <ThemedText type="smallBold" style={{ color: theme.safe }}>
                “{settings.stopPhrase}”
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Ends the recording and saves it to History.
              </ThemedText>
            </View>
          </SectionCard>
        </ScrollView>
      </SafeAreaView>
      <LoginSheet visible={ready && !settings.authToken} />
      <OnboardingSheet
        visible={ready && !!settings.authToken && !settings.onboardingComplete}
        onDone={() => {}}
      />
    </ThemedView>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <ThemedText type="subtitle" style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
        {label}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: { flex: 1, alignItems: 'center' },
  // The ScrollView's outer `style` (not just contentContainerStyle) must be
  // explicitly bounded to 100% width. Without it, sitting inside a parent
  // that uses alignItems:'center' (shrink-to-content on the cross axis)
  // lets the ScrollView size itself off its own unwrapped content instead of
  // the screen — which is what was pushing long paragraphs and rows past
  // the right edge of the device instead of wrapping them.
  scrollFlex: { flex: 1, width: '100%' },
  scroll: {
    width: '100%',
    maxWidth: MaxContentWidth,
    paddingHorizontal: Spacing.four,
    paddingBottom: BottomTabInset + Spacing.four,
    gap: Spacing.four,
  },
  headerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginTop: Spacing.three,
    gap: Spacing.two,
  },
  headerText: { flexShrink: 1, minWidth: 0, flexBasis: 140 },
  pill: {
    flexDirection: 'row',
    flexShrink: 0,
    alignItems: 'center',
    gap: Spacing.one,
    paddingVertical: Spacing.one,
    paddingHorizontal: Spacing.two,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    ...Shadows.card,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  phraseRow: { gap: 2 },
  ringWrap: { alignItems: 'center', paddingVertical: Spacing.five },
  statsRow: { flexDirection: 'row' },
  stat: { flex: 1, alignItems: 'center', gap: 2, minWidth: 0, paddingHorizontal: Spacing.one },
  statValue: { fontSize: 26, lineHeight: 30, fontWeight: 800 },
});
