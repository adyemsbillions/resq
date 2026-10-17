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
import { LANGUAGES, useT } from '@/i18n';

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
}

// Text for each step lives in the translation files: onb.<key>.title / .body / .cta
const STEPS: StepDef[] = [
  { key: 'welcome', icon: 'shield-checkmark', accent: 'safe' },
  { key: 'permissions', icon: 'key', accent: 'safe' },
  { key: 'contacts', icon: 'people', accent: 'danger' },
  { key: 'limits', icon: 'information-circle', accent: 'safe' },
];

export function OnboardingSheet({ visible, onDone }: { visible: boolean; onDone: () => void }) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const t = useT();
  const { settings, saveSettings } = useResQ();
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
                  {t('onb.skip')}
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
              {t(`onb.${current.key}.title`)}
            </ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.subtitle}>
              {t(`onb.${current.key}.body`)}
            </ThemedText>

            {/* Language first — before anyone has to read the rest. */}
            {current.key === 'welcome' ? (
              <View style={styles.langRow}>
                {LANGUAGES.map((l) => {
                  const active = (settings.language ?? 'en') === l.code;
                  return (
                    <Pressable
                      key={l.code}
                      onPress={() => saveSettings({ language: l.code })}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: active }}
                      style={[
                        styles.langChip,
                        { borderColor: active ? theme.safe : theme.border, backgroundColor: active ? theme.safeSoft : 'transparent' },
                      ]}>
                      <ThemedText type="smallBold" style={{ color: active ? theme.safe : theme.text }}>
                        {l.native}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            {current.key === 'permissions' ? (
              <View style={styles.permissionsBlock}>
                <PrimaryButton
                  label={granting ? t('onb.requesting') : t('onb.grantAll')}
                  variant="outline"
                  loading={granting}
                  onPress={requestAll}
                />
                <View style={styles.grantList}>
                  <GrantLine ok={grants.location} label={t('perm.location')} />
                  <GrantLine ok={grants.mic} label={t('perm.microphone')} />
                  <GrantLine ok={grants.speech} label={t('onb.speech')} />
                  <GrantLine ok={grants.notifications} label={t('perm.notifications')} />
                  {isDirectSmsSupported ? <GrantLine ok={grants.sms} label={t('perm.sms')} /> : null}
                </View>
                {!isWakeWordSupported ? (
                  <ThemedText type="small" themeColor="textSecondary" style={styles.note}>
                    {t('onb.expoGo')}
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
              label={t(`onb.${current.key}.cta`)}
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
  langRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: Spacing.two, marginTop: Spacing.three },
  langChip: { borderWidth: 1.5, borderRadius: Radius.pill, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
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
