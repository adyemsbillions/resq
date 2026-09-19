import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PrimaryButton } from '@/components/PrimaryButton';
import { SectionCard } from '@/components/SectionCard';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { useResQ } from '@/context/ResQProvider';
import { useTheme } from '@/hooks/use-theme';

export default function SettingsScreen() {
  const theme = useTheme();
  const { settings, saveSettings } = useResQ();
  const [sosPhrase, setSosPhrase] = useState(settings.sosPhrase);
  const [recordPhrase, setRecordPhrase] = useState(settings.recordPhrase);
  const [webhookUrl, setWebhookUrl] = useState(settings.webhookUrl);
  const [policeEmail, setPoliceEmail] = useState(settings.policeReportEmail);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setSosPhrase(settings.sosPhrase);
    setRecordPhrase(settings.recordPhrase);
    setWebhookUrl(settings.webhookUrl);
    setPoliceEmail(settings.policeReportEmail);
  }, [settings]);

  const save = async () => {
    await saveSettings({
      sosPhrase: sosPhrase.trim() || settings.sosPhrase,
      recordPhrase: recordPhrase.trim() || settings.recordPhrase,
      webhookUrl: webhookUrl.trim(),
      policeReportEmail: policeEmail.trim(),
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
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
          <ThemedText type="title">Settings</ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.headerSubtitle}>
            Your account, phrases, and how alerts get delivered.
          </ThemedText>

          <SectionCard title="Account" subtitle={settings.phone ? `Signed in as ${settings.phone}` : 'Not signed in'}>
            <PrimaryButton label="Sign out" variant="outline" onPress={signOut} />
          </SectionCard>

          <SectionCard title="Wake-phrase listening">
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

          <SectionCard title="Phrases" subtitle="Use a short, distinctive multi-word phrase to avoid accidental triggers.">
            <Field label="SOS phrase" value={sosPhrase} onChangeText={setSosPhrase} theme={theme} />
            <Field label="Recording phrase" value={recordPhrase} onChangeText={setRecordPhrase} theme={theme} />
          </SectionCard>

          <SectionCard
            title="Silent delivery webhook"
            subtitle="A backend endpoint RESQ POSTs to for a truly silent alert (no tap required). Leave blank to fall back to the SMS composer.">
            <Field
              label="Webhook URL"
              value={webhookUrl}
              onChangeText={setWebhookUrl}
              theme={theme}
              placeholder="https://your-backend.example.com/resq-alert"
              autoCapitalize="none"
            />
          </SectionCard>

          <SectionCard title="Police reporting" subtitle="Used when no webhook is set, or the webhook fails.">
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

          <SectionCard title="How silent alerts actually work">
            <ThemedText type="small" themeColor="textSecondary">
              Apple and Google both block third-party apps from sending SMS with zero user interaction —
              that restriction exists to stop exactly the kind of spam a "silent SMS" API would enable, so
              there is no setting that unlocks it. The honest way around it is the webhook above: RESQ
              posts the alert to your own backend over the network (which is allowed silently), and that
              backend relays it through an SMS API such as Termii or Twilio. Without a webhook, RESQ falls
              back to opening the message app pre-filled to every contact — one tap sends it. See the
              /backend folder in this project for a starting server you can deploy.
            </ThemedText>
          </SectionCard>

          <SectionCard title="Welcome walkthrough" subtitle="Replays the intro screens shown on first launch.">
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
  headerSubtitle: { marginTop: -Spacing.three },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  field: { gap: Spacing.one },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.medium,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 16,
  },
});
