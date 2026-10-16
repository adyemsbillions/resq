import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PermissionCenter } from '@/components/PermissionCenter';
import { PrimaryButton } from '@/components/PrimaryButton';
import { SectionCard } from '@/components/SectionCard';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { useResQ } from '@/context/ResQProvider';
import { useTheme } from '@/hooks/use-theme';
import { clearIncidents } from '@/services/incidentService';

import type { AppSettings } from '@/types';

const SENSITIVITY_LEVELS: { key: AppSettings['phraseSensitivity']; label: string; hint: string }[] = [
  {
    key: 'strict',
    label: 'Strict',
    hint: 'Fires only when the phrase is heard almost exactly. Fewest accidental triggers, but you may need to repeat yourself.',
  },
  {
    key: 'balanced',
    label: 'Balanced',
    hint: 'Catches most mishearings while staying cautious. A good choice if you talk near your phone a lot.',
  },
  {
    key: 'sensitive',
    label: 'Sensitive',
    hint: 'Catches the most mishearings, so the phrase rarely needs repeating. Recommended for an emergency app.',
  },
];

export default function SettingsScreen() {
  const theme = useTheme();
  const { settings, saveSettings, incidents, refreshIncidents } = useResQ();
  const [sosPhrase, setSosPhrase] = useState(settings.sosPhrase);
  const [recordPhrase, setRecordPhrase] = useState(settings.recordPhrase);
  const [stopPhrase, setStopPhrase] = useState(settings.stopPhrase);
  const [webhookUrl, setWebhookUrl] = useState(settings.webhookUrl);
  const [policeEmail, setPoliceEmail] = useState(settings.policeReportEmail);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setSosPhrase(settings.sosPhrase);
    setRecordPhrase(settings.recordPhrase);
    setStopPhrase(settings.stopPhrase);
    setWebhookUrl(settings.webhookUrl);
    setPoliceEmail(settings.policeReportEmail);
  }, [settings]);

  const save = async () => {
    await saveSettings({
      sosPhrase: sosPhrase.trim() || settings.sosPhrase,
      recordPhrase: recordPhrase.trim() || settings.recordPhrase,
      stopPhrase: stopPhrase.trim() || settings.stopPhrase,
      webhookUrl: webhookUrl.trim(),
      policeReportEmail: policeEmail.trim(),
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const wipeHistory = () => {
    Alert.alert(
      'Clear history',
      `This deletes all ${incidents.length} entries from this phone, including any saved recordings' references. It cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: async () => {
            await clearIncidents();
            await refreshIncidents();
          },
        },
      ],
    );
  };

  const signOut = () => {
    Alert.alert('Sign out', 'You will need to verify your phone number again to use RESQ.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () => saveSettings({ authToken: undefined, phone: undefined }),
      },
    ]);
  };

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <ScrollView
          style={styles.scrollFlex}
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}>
          <View style={styles.headerBlock}>
            <ThemedText type="title">Settings</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Your account, phrases, and how alerts get delivered.
            </ThemedText>
          </View>

          <PermissionCenter />

          <SectionCard icon="person-circle" title="Account" subtitle={settings.phone ? `Signed in as ${settings.phone}` : 'Not signed in'}>
            <PrimaryButton label="Sign out" variant="outline" onPress={signOut} />
          </SectionCard>

          <SectionCard icon="radio" title="Wake-phrase listening">
            <View style={styles.switchRow}>
              <ThemedText type="small" themeColor="textSecondary" style={{ flex: 1 }}>
                Listen for your wake phrase while RESQ is open
              </ThemedText>
              <Switch
                value={settings.wakeListeningEnabled}
                onValueChange={(v) => saveSettings({ wakeListeningEnabled: v })}
                trackColor={{ true: theme.safe, false: theme.backgroundSelected }}
              />
            </View>
            <View style={styles.switchRow}>
              <ThemedText type="small" themeColor="textSecondary" style={{ flex: 1 }}>
                Automatically start a silent recording when SOS fires
              </ThemedText>
              <Switch
                value={settings.autoRecordOnSos}
                onValueChange={(v) => saveSettings({ autoRecordOnSos: v })}
                trackColor={{ true: theme.safe, false: theme.backgroundSelected }}
              />
            </View>
          </SectionCard>

          <SectionCard icon="chatbubble-ellipses" title="Phrases" subtitle="Use a short, distinctive multi-word phrase to avoid accidental triggers. Keep the three clearly different from each other.">
            <Field
              label="SOS phrase — alerts your contacts and starts recording"
              value={sosPhrase}
              onChangeText={setSosPhrase}
              theme={theme}
            />
            <Field
              label="Start-recording phrase — records to this phone only"
              value={recordPhrase}
              onChangeText={setRecordPhrase}
              theme={theme}
            />
            <Field
              label="Stop-recording phrase — ends and saves the recording"
              value={stopPhrase}
              onChangeText={setStopPhrase}
              theme={theme}
            />
          </SectionCard>

          <SectionCard
            icon="options"
            title="How closely to listen"
            subtitle="Speech recognition often mishears — “resq” comes through as “rescue” or “risk”. Higher sensitivity catches more of those. Your SOS phrase is always held a little stricter than the recording phrases, so ordinary conversation doesn’t text your contacts.">
            <View style={styles.levelRow}>
              {SENSITIVITY_LEVELS.map((level) => {
                const active = settings.phraseSensitivity === level.key;
                return (
                  <Pressable
                    key={level.key}
                    onPress={() => saveSettings({ phraseSensitivity: level.key })}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                    style={({ pressed }) => [
                      styles.levelChip,
                      {
                        borderColor: active ? 'transparent' : theme.border,
                        backgroundColor: active ? theme.text : 'transparent',
                        opacity: pressed ? 0.8 : 1,
                      },
                    ]}>
                    <ThemedText type="smallBold" style={{ color: active ? theme.background : theme.text }}>
                      {level.label}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </View>
            <ThemedText type="small" themeColor="textSecondary">
              {SENSITIVITY_LEVELS.find((l) => l.key === settings.phraseSensitivity)?.hint}
            </ThemedText>
          </SectionCard>

          <SectionCard
            icon="cloud-upload"
            title="Delivery server"
            subtitle="Where RESQ sends your alerts so they go out automatically. This is filled in for you when you sign in — only change it if you are running your own server.">
            <Field
              label="Server URL"
              value={webhookUrl}
              onChangeText={setWebhookUrl}
              theme={theme}
              placeholder="https://your-backend.example.com/relay.php"
              autoCapitalize="none"
            />
          </SectionCard>

          <SectionCard icon="shield-checkmark" title="Police reporting" subtitle="Used for formal reports you file from an incident in History.">
            <Field
              label="Report email"
              value={policeEmail}
              onChangeText={setPoliceEmail}
              theme={theme}
              placeholder="reports@your-local-authority.example"
              autoCapitalize="none"
              keyboardType="email-address"
            />
          </SectionCard>

          <PrimaryButton label={saved ? 'Saved' : 'Save changes'} variant="safe" onPress={save} />

          <SectionCard icon="information-circle" title="How your alerts are sent">
            <ThemedText type="small" themeColor="textSecondary">
              Your contacts are texted automatically — you never open your message app and never tap send.
              Android and iOS both block apps from sending SMS on their own, so RESQ does the one thing
              that is allowed silently: it posts the alert to the RESQ server over the internet, and that
              server sends the real text messages through eBulkSMS on your behalf. That is why RESQ needs a
              connection at the moment an alert fires, and why a failed alert is recorded in History rather
              than quietly disappearing.
            </ThemedText>
          </SectionCard>

          <SectionCard
            icon="time"
            title="History"
            subtitle={
              incidents.length > 0
                ? `${incidents.length} entries stored on this phone. Entries written by an older version of RESQ can describe behaviour the app no longer has — clearing gives you a clean slate.`
                : 'Nothing logged on this phone yet.'
            }>
            <PrimaryButton
              label="Clear history"
              variant="outline"
              disabled={incidents.length === 0}
              onPress={wipeHistory}
            />
          </SectionCard>

          <SectionCard icon="sparkles" title="Welcome walkthrough" subtitle="Replays the intro screens shown on first launch.">
            <PrimaryButton
              label="Preview onboarding"
              variant="outline"
              onPress={() => saveSettings({ onboardingComplete: false })}
            />
          </SectionCard>
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

function Field({
  label,
  value,
  onChangeText,
  theme,
  placeholder,
  autoCapitalize,
  keyboardType,
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  theme: ReturnType<typeof useTheme>;
  placeholder?: string;
  autoCapitalize?: 'none' | 'sentences';
  keyboardType?: 'default' | 'email-address';
}) {
  return (
    <View style={styles.field}>
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={theme.textSecondary}
        autoCapitalize={autoCapitalize ?? 'none'}
        keyboardType={keyboardType ?? 'default'}
        style={[styles.input, { color: theme.text, borderColor: theme.border }]}
      />
    </View>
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
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  levelRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  levelChip: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one + 2,
  },
  field: { gap: Spacing.one },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.medium,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 16,
  },
});
