import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PrimaryButton } from '@/components/PrimaryButton';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Radius, Shadows, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { isWakeWordSupported } from '@/services/wakeListener';
import { ensureNotificationPermission } from '@/services/notificationService';
import { ensureSendSmsPermission, isDirectSmsSupported } from '@/services/directSmsService';
import { useResQ } from '@/context/ResQProvider';

// Same lazy-load-and-tolerate-failure approach as services/wakeListener.ts —
// see the comment there for why this can't be a plain static import.
type SpeechRecognitionModule = typeof import('expo-speech-recognition');
let SpeechRecognition: SpeechRecognitionModule | null = null;
if (isWakeWordSupported) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    SpeechRecognition = require('expo-speech-recognition') as SpeechRecognitionModule;
  } catch {
    SpeechRecognition = null;
  }
}

type Grants = { location: boolean; mic: boolean; speech: boolean; notifications: boolean; sms: boolean };

type StepKey = 'welcome' | 'permissions' | 'contacts' | 'limits';

interface StepDef {
  key: StepKey;
  icon: keyof typeof Ionicons.glyphMap;
  accent: 'safe' | 'danger';
  title: string;
  subtitle: string;
  cta: string;
}

const STEPS: StepDef[] = [
  {
    key: 'welcome',
    icon: 'shield-checkmark',
    accent: 'safe',
    title: 'Stay Protected,\nAlways',
    subtitle:
      'RESQ listens for your wake phrase and can silently alert your emergency contacts with your location — hands-free, without touching your phone.',
    cta: 'Continue',
  },
  {
    key: 'permissions',
    icon: 'key',
    accent: 'safe',
    title: 'Grant\nPermissions',
    subtitle: 'Location, microphone, speech recognition and notifications are all required for RESQ to work.',
    cta: 'Continue',
  },
  {
    key: 'contacts',
    icon: 'people',
    accent: 'danger',
    title: 'Add Your\nCircle',
    subtitle:
      'Add at least one primary contact so an SOS has somewhere to go — do this now from the Contacts tab, or after setup. Add a police contact too if you want to file formal reports from RESQ.',
    cta: 'Continue',
  },
  {
    key: 'limits',
    icon: 'information-circle',
    accent: 'safe',
    title: 'Know the\nLimits',
    subtitle:
      'Your alerts are sent for you. RESQ passes them to its own server, which texts every contact automatically — you never have to open your message app or tap send. Voice detection only runs while RESQ is open on screen, so use the notification’s action button, or the hold-to-send button on Home, any other time.',
    cta: 'Get Started',
  },
];

export function OnboardingSheet({ visible, onDone }: { visible: boolean; onDone: () => void }) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const { saveSettings } = useResQ();
  const [step, setStep] = useState(0);
  const [granting, setGranting] = useState(false);
  const [grants, setGrants] = useState<Grants>({ location: false, mic: false, speech: false, notifications: false, sms: false });

  const heroSize = Math.round(Math.min(200, Math.max(140, width * 0.5)));
  const isLast = step === STEPS.length - 1;
  const current = STEPS[step];

  const requestAll = async () => {
    setGranting(true);
    const location = await Location.requestForegroundPermissionsAsync();
    const mic = await requestRecordingPermissionsAsync();
    const speech = SpeechRecognition ? await SpeechRecognition.ExpoSpeechRecognitionModule.requestPermissionsAsync() : null;
    const notif = await ensureNotificationPermission();
    const sms = isDirectSmsSupported ? await ensureSendSmsPermission() : false;
    setGrants({
      location: !!location.granted,
      mic: !!mic.granted,
      speech: !!speech?.granted,
      notifications: notif,
      sms,
    });
    setGranting(false);
  };

  const finish = async () => {
    await saveSettings({ onboardingComplete: true });
    onDone();
  };

  const handleNext = () => {
    if (isLast) {
      finish();
    } else {
      setStep((s) => Math.min(s + 1, STEPS.length - 1));
    }
  };

  const accentColor = current.accent === 'safe' ? theme.safe : theme.danger;
  const accentSoft = current.accent === 'safe' ? theme.safeSoft : theme.dangerSoft;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet">
      <ThemedView style={styles.flex}>
        <SafeAreaView style={styles.flex}>
          <View style={styles.topBar}>
            {step > 0 ? (
              <Pressable onPress={() => setStep((s) => Math.max(0, s - 1))} hitSlop={12} style={styles.topBarBtn}>
                <Ionicons name="chevron-back" size={22} color={theme.text} />
              </Pressable>
            ) : (
              <View style={styles.topBarBtn} />
            )}
            {!isLast ? (
              <Pressable onPress={finish} hitSlop={12} style={styles.topBarBtn}>
                <ThemedText type="small" themeColor="textSecondary">
                  Skip
                </ThemedText>
              </Pressable>
            ) : (
              <View style={styles.topBarBtn} />
            )}
          </View>

          <ScrollView
            style={styles.scrollFlex}
            contentContainerStyle={styles.scroll}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled">
            <View style={styles.heroOuter}>
              <Hero size={heroSize} icon={current.icon} accent={accentColor} accentSoft={accentSoft} theme={theme} />
            </View>

            <ThemedText type="title" style={styles.title} numberOfLines={2}>
              {current.title}
            </ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.subtitle}>
              {current.subtitle}
            </ThemedText>

            {current.key === 'permissions' ? (
              <View style={styles.permissionsBlock}>
                <PrimaryButton
                  label={granting ? 'Requesting…' : 'Grant all permissions'}
                  variant="outline"
                  loading={granting}
                  onPress={requestAll}
                />
                <View style={styles.grantList}>
                  <GrantLine ok={grants.location} label="Location" />
                  <GrantLine ok={grants.mic} label="Microphone" />
                  <GrantLine ok={grants.speech} label="Speech recognition" />
                  <GrantLine ok={grants.notifications} label="Notifications" />
                  {isDirectSmsSupported ? <GrantLine ok={grants.sms} label="Send emergency SMS from your phone" /> : null}
                </View>
                {!isWakeWordSupported ? (
                  <ThemedText type="small" themeColor="textSecondary" style={styles.note}>
                    Speech recognition is greyed out because this is running in Expo Go — build a dev
                    client (see the README) to turn on wake-phrase detection. Everything else works fine
                    in Expo Go.
                  </ThemedText>
                ) : null}
              </View>
            ) : null}
          </ScrollView>

          <View style={styles.footer}>
            <View style={styles.dotsRow}>
              {STEPS.map((s, i) => (
                <View
                  key={s.key}
                  style={[
                    styles.dot,
                    {
                      width: i === step ? 22 : 7,
                      backgroundColor: i === step ? theme.safe : theme.border,
                    },
                  ]}
                />
              ))}
            </View>
            <PrimaryButton
              label={current.cta}
              variant="safe"
              icon="arrow-forward"
              onPress={handleNext}
              style={styles.cta}
            />
          </View>
        </SafeAreaView>
      </ThemedView>
    </Modal>
  );
}

function Hero({
  size,
  icon,
  accent,
  accentSoft,
  theme,
}: {
  size: number;
  icon: keyof typeof Ionicons.glyphMap;
  accent: string;
  accentSoft: string;
  theme: ReturnType<typeof useTheme>;
}) {
  const wrap = size + 56;
  return (
    <View style={{ width: wrap, height: wrap, alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={[
          styles.heroRing,
          { width: wrap, height: wrap, borderRadius: wrap / 2, borderColor: theme.border },
        ]}
      />
      <View
        style={[
          styles.heroCircle,
          Shadows.raised,
          { width: size, height: size, borderRadius: size / 2, backgroundColor: accentSoft, shadowColor: accent },
        ]}>
        <Ionicons name={icon} size={size * 0.42} color={accent} />
      </View>
      <View style={[styles.badgeDot, { top: 4, right: 10, backgroundColor: theme.danger }]} />
      <View style={[styles.badgeDot, { bottom: 10, left: 2, backgroundColor: theme.text }]} />
      <View style={[styles.badgeRing, { top: '18%', left: -4, borderColor: theme.safe }]} />
    </View>
  );
}

function GrantLine({ ok, label }: { ok: boolean; label: string }) {
  const theme = useTheme();
  return (
    <View style={styles.grantLine}>
      <Ionicons
        name={ok ? 'checkmark-circle' : 'ellipse-outline'}
        size={16}
        color={ok ? theme.safe : theme.textSecondary}
      />
      <ThemedText type="small" style={{ color: ok ? theme.safe : theme.textSecondary }}>
        {label}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.one,
  },
  topBarBtn: {
    minWidth: 40,
    minHeight: 32,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  // See index.tsx for why this must be bounded on the ScrollView's outer
  // `style`, not just contentContainerStyle: otherwise a parent with
  // alignItems:'center' lets the ScrollView size off its own unwrapped
  // content and pushes text past the screen edge instead of wrapping it.
  scrollFlex: { flex: 1, width: '100%' },
  scroll: {
    flexGrow: 1,
    alignItems: 'center',
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.four,
  },
  heroOuter: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.four,
  },
  heroRing: {
    position: 'absolute',
    borderWidth: StyleSheet.hairlineWidth,
    borderStyle: 'dashed',
  },
  heroCircle: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeDot: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderRadius: 7,
  },
  badgeRing: {
    position: 'absolute',
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 3,
  },
  title: {
    fontSize: 28,
    lineHeight: 34,
    textAlign: 'center',
  },
  subtitle: {
    textAlign: 'center',
    marginTop: Spacing.two,
    maxWidth: 340,
  },
  permissionsBlock: {
    width: '100%',
    maxWidth: 340,
    marginTop: Spacing.four,
    gap: Spacing.three,
  },
  grantList: {
    gap: Spacing.two,
  },
  grantLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  note: {
    marginTop: Spacing.one,
  },
  footer: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.two,
    gap: Spacing.three,
  },
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.one,
  },
  dot: {
    height: 7,
    borderRadius: 4,
  },
  cta: {
    width: '100%',
  },
});
