import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LoginSheet } from '@/components/LoginSheet';
import { OnboardingSheet } from '@/components/OnboardingSheet';
import { PrimaryButton } from '@/components/PrimaryButton';
import { SectionCard } from '@/components/SectionCard';
import { StatusRing } from '@/components/StatusRing';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Radius, Shadows, Spacing } from '@/constants/theme';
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
  const statusTone = armed ? theme.safe : theme.textSecondary;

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
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.brandRow}>
              <View style={[styles.brandMark, { backgroundColor: theme.danger }]}>
                <Ionicons name="shield-half" size={18} color="#FFFFFF" />
              </View>
              <ThemedText type="heading" style={styles.brandText}>
                RESQ
              </ThemedText>
            </View>
            <ThemedText type="label" themeColor="textTertiary">
              {armed ? 'Protected' : 'Standby'}
            </ThemedText>
          </View>

          {/* Arm control */}
          <Pressable
            onPress={() => toggleArmed(!armed)}
            style={[
              styles.armCard,
              Shadows.card,
              {
                backgroundColor: theme.surface,
                borderColor: armed ? theme.safe : theme.border,
              },
            ]}>
            <View style={[styles.armDotWrap, { backgroundColor: armed ? theme.safeSoft : theme.surfaceSunken }]}>
              <View style={[styles.armDot, { backgroundColor: statusTone }]} />
            </View>
            <View style={styles.armText}>
              <ThemedText type="smallBold">
                {armed ? (isListening ? 'Armed · listening' : 'Armed · starting…') : 'Disarmed'}
              </ThemedText>
              <ThemedText type="caption" themeColor="textSecondary">
                {armed
                  ? 'Listening for your wake phrase'
                  : 'Turn on to listen for your wake phrase'}
              </ThemedText>
            </View>
            <Switch
              value={armed}
              onValueChange={toggleArmed}
              trackColor={{ true: theme.safe, false: theme.backgroundSelected }}
              thumbColor="#FFFFFF"
            />
          </Pressable>

          {/* SOS */}
          <View style={styles.ringWrap}>
            <StatusRing onTrigger={handleTrigger} busy={sending} />
            <ThemedText type="caption" themeColor="textTertiary" style={styles.ringHint}>
              Hold the ring to alert your contacts with your location
            </ThemedText>
          </View>

          {listenerError ? (
            <View style={[styles.banner, { backgroundColor: theme.dangerSoft, borderColor: theme.danger }]}>
              <Ionicons name="warning-outline" size={16} color={theme.danger} />
              <ThemedText type="caption" style={{ color: theme.danger, flex: 1 }}>
                {listenerError}
              </ThemedText>
            </View>
          ) : null}

          {/* Status strip */}
          <View style={styles.statRow}>
            <StatTile
              icon="people"
              label="Contacts"
              value={String(contacts.length)}
              tone={contacts.length > 0 ? theme.safe : theme.danger}
            />
            <StatTile
              icon="navigate"
              label="Location"
              value={settings.locationGrantedAt ? 'On' : 'Ask'}
              tone={settings.locationGrantedAt ? theme.safe : theme.textSecondary}
            />
            <StatTile
              icon="time"
              label="Last alert"
              value={lastIncident ? new Date(lastIncident.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '—'}
              tone={theme.text}
            />
          </View>

          {/* Silent recording */}
          <SectionCard
            icon={isRecording ? 'radio-button-on' : 'mic'}
            iconColor={isRecording ? theme.danger : theme.text}
            iconBackground={isRecording ? theme.dangerSoft : theme.surfaceSunken}
            title={isRecording ? 'Recording now' : 'Silent recording'}
            subtitle={
              isRecording
                ? `Say “${settings.stopPhrase}”, or tap below, to stop and save.`
                : `Records audio to this phone only. Say “${settings.recordPhrase}” hands-free.`
            }>
            <PrimaryButton
              label={isRecording ? 'Stop and save recording' : 'Start silent recording'}
              variant={isRecording ? 'danger' : 'outline'}
              icon={isRecording ? 'stop' : 'mic-outline'}
              onPress={() => toggleSilentRecording('manual')}
            />
          </SectionCard>

          {/* Phrases */}
          <SectionCard icon="chatbubble-ellipses" title="Your phrases" subtitle="Change these any time in Settings.">
            <PhraseLine color={theme.danger} phrase={settings.sosPhrase} desc="Texts your contacts your location and starts recording — automatically, no tap." />
            <View style={[styles.divider, { backgroundColor: theme.hairline }]} />
            <PhraseLine color={theme.safe} phrase={settings.recordPhrase} desc="Starts a recording saved to this phone only." />
            <View style={[styles.divider, { backgroundColor: theme.hairline }]} />
            <PhraseLine color={theme.safe} phrase={settings.stopPhrase} desc="Ends the recording and saves it to History." />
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

function StatTile({
  icon,
  label,
  value,
  tone,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  tone: string;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.statTile, { backgroundColor: theme.surface, borderColor: theme.border }, Shadows.card]}>
      <Ionicons name={icon} size={16} color={tone} />
      <ThemedText type="subtitle" numberOfLines={1} adjustsFontSizeToFit style={{ color: tone, marginTop: 2 }}>
        {value}
      </ThemedText>
      <ThemedText type="caption" themeColor="textSecondary" numberOfLines={1}>
        {label}
      </ThemedText>
    </View>
  );
}

function PhraseLine({ color, phrase, desc }: { color: string; phrase: string; desc: string }) {
  return (
    <View style={styles.phraseRow}>
      <ThemedText type="smallBold" style={{ color }}>
        “{phrase}”
      </ThemedText>
      <ThemedText type="caption" themeColor="textSecondary">
        {desc}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: { flex: 1, alignItems: 'center' },
  scrollFlex: { flex: 1, width: '100%' },
  scroll: {
    width: '100%',
    maxWidth: MaxContentWidth,
    paddingHorizontal: Spacing.four,
    paddingBottom: BottomTabInset + Spacing.four,
    gap: Spacing.three,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: Spacing.three,
    marginBottom: Spacing.one,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  brandMark: {
    width: 32,
    height: 32,
    borderRadius: Radius.small,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandText: { fontSize: 20, fontWeight: '800', letterSpacing: 0.5 },
  armCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: Radius.large,
    borderWidth: StyleSheet.hairlineWidth,
  },
  armDotWrap: {
    width: 40,
    height: 40,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  armDot: { width: 12, height: 12, borderRadius: 6 },
  armText: { flex: 1, minWidth: 0, gap: 1 },
  ringWrap: { alignItems: 'center', paddingTop: Spacing.four, paddingBottom: Spacing.two, gap: Spacing.three },
  ringHint: { textAlign: 'center', maxWidth: 240 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Radius.medium,
    borderWidth: StyleSheet.hairlineWidth,
  },
  statRow: { flexDirection: 'row', gap: Spacing.two },
  statTile: {
    flex: 1,
    minWidth: 0,
    alignItems: 'flex-start',
    gap: 2,
    padding: Spacing.three,
    borderRadius: Radius.medium,
    borderWidth: StyleSheet.hairlineWidth,
  },
  phraseRow: { gap: 3 },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: Spacing.one },
});
