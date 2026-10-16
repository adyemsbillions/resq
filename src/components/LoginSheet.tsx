import { Ionicons } from '@expo/vector-icons';
import { useRef, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PrimaryButton } from '@/components/PrimaryButton';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Radius, Shadows, Spacing } from '@/constants/theme';
import { useResQ } from '@/context/ResQProvider';
import { useTheme } from '@/hooks/use-theme';
import { requestOtp, RESQ_RELAY_URL, verifyOtp } from '@/services/authService';

type Step = 'phone' | 'code';

/**
 * TEST-BUILD ONLY. Lets you into the app without a working SMS/OTP round-trip,
 * so the UI can be reviewed on a device while the SMS provider is still being
 * sorted. It sets a placeholder session token — authenticated backend calls
 * (SOS relay, push, heartbeat) will fail by design in this mode. MUST be set to
 * false before any Play Store build. Remove this and the button below then.
 */
const DEV_PREVIEW_LOGIN = true;

/**
 * Gates the app behind phone-number verification — no passwords, just a
 * code sent by SMS via the RESQ backend (backend/php in this repo). Shown
 * whenever settings.authToken is missing; once verify() succeeds it saves
 * the token straight into shared settings, which makes this sheet's own
 * `visible` prop (driven by !!settings.authToken from the caller) go false
 * on its own — no separate onDone callback needed.
 */
export function LoginSheet({ visible }: { visible: boolean }) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const { settings, saveSettings } = useResQ();
  const [step, setStep] = useState<Step>('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const cooldownTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const heroSize = Math.round(Math.min(160, Math.max(120, width * 0.4)));

  const startCooldown = () => {
    setCooldown(30);
    if (cooldownTimer.current) clearInterval(cooldownTimer.current);
    cooldownTimer.current = setInterval(() => {
      setCooldown((c) => {
        if (c <= 1) {
          if (cooldownTimer.current) clearInterval(cooldownTimer.current);
          return 0;
        }
        return c - 1;
      });
    }, 1000);
  };

  const sendCode = async () => {
    if (!phone.trim()) {
      setError('Enter your phone number.');
      return;
    }
    setSending(true);
    setError(null);
    const result = await requestOtp(phone.trim());
    setSending(false);
    if (!result.ok) {
      setError(result.error ?? 'Could not send the code.');
      return;
    }
    setStep('code');
    startCooldown();
  };

  const resend = async () => {
    if (cooldown > 0 || sending) return;
    setSending(true);
    setError(null);
    const result = await requestOtp(phone.trim());
    setSending(false);
    if (!result.ok) {
      setError(result.error ?? 'Could not send the code.');
      return;
    }
    startCooldown();
  };

  const verify = async () => {
    if (!code.trim()) {
      setError('Enter the code we sent you.');
      return;
    }
    setVerifying(true);
    setError(null);
    const result = await verifyOtp(phone.trim(), code.trim());
    setVerifying(false);
    if (!result.ok || !result.token) {
      setError(result.error ?? 'Incorrect code.');
      return;
    }
    await saveSettings({
      authToken: result.token,
      phone: result.phone ?? phone.trim(),
      // Only set this on first sign-in — never overwrite a webhook the
      // person already customized (e.g. a self-hosted alternative).
      webhookUrl: settings.webhookUrl?.trim() ? settings.webhookUrl : RESQ_RELAY_URL,
    });
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet">
      <ThemedView style={styles.flex}>
        <SafeAreaView style={styles.flex}>
          <ScrollView
            style={styles.scrollFlex}
            contentContainerStyle={styles.scroll}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled">
            {/* The wordmark carries the brand here so the headline below can
                stay about the task ("verify your phone number") rather than
                doubling as the logo. */}
            <Image
              // Relative rather than the @/assets alias: the alias is declared
              // in tsconfig but nothing else imports through it, and a Metro
              // resolution failure would only show up at build time.
              source={require('../../assets/images/logo-wordmark.png')}
              style={styles.wordmark}
              resizeMode="contain"
              accessibilityRole="image"
              accessibilityLabel="RESQ"
            />

            <View style={styles.heroWrap}>
              <View
                style={[
                  styles.heroCircle,
                  Shadows.raised,
                  {
                    width: heroSize,
                    height: heroSize,
                    borderRadius: heroSize / 2,
                    backgroundColor: theme.safeSoft,
                    shadowColor: theme.safe,
                  },
                ]}>
                <Ionicons
                  name={step === 'phone' ? 'call' : 'shield-checkmark'}
                  size={heroSize * 0.4}
                  color={theme.safe}
                />
              </View>
            </View>

            <ThemedText type="title" style={styles.title} numberOfLines={2}>
              {step === 'phone' ? 'Verify your\nphone number' : 'Enter the\ncode'}
            </ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.subtitle}>
              {step === 'phone'
                ? 'RESQ signs you in with your phone number and no password. We only use it to send your SOS alerts and to text you a one-time code.'
                : `We sent a code by SMS to ${phone.trim()}.`}
            </ThemedText>

            {step === 'phone' ? (
              <View style={styles.form}>
                <TextInput
                  value={phone}
                  onChangeText={setPhone}
                  placeholder="e.g. 08012345678"
                  placeholderTextColor={theme.textSecondary}
                  keyboardType="phone-pad"
                  autoFocus
                  style={[styles.input, { color: theme.text, borderColor: theme.border }]}
                />
              </View>
            ) : (
              <View style={styles.form}>
                <TextInput
                  value={code}
                  onChangeText={setCode}
                  placeholder="6-digit code"
                  placeholderTextColor={theme.textSecondary}
                  keyboardType="number-pad"
                  autoFocus
                  maxLength={8}
                  style={[styles.input, styles.codeInput, { color: theme.text, borderColor: theme.border }]}
                />
                <Pressable onPress={resend} disabled={cooldown > 0 || sending} hitSlop={8}>
                  <ThemedText type="small" style={{ color: cooldown > 0 ? theme.textSecondary : theme.safe }}>
                    {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend code'}
                  </ThemedText>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setStep('phone');
                    setCode('');
                    setError(null);
                  }}
                  hitSlop={8}>
                  <ThemedText type="small" themeColor="textSecondary">
                    Change phone number
                  </ThemedText>
                </Pressable>
              </View>
            )}

            {error ? (
              <ThemedText type="small" numberOfLines={3} style={[styles.error, { color: theme.danger }]}>
                {error}
              </ThemedText>
            ) : null}
          </ScrollView>

          <View style={styles.footer}>
            <PrimaryButton
              label={
                step === 'phone'
                  ? sending
                    ? 'Sending…'
                    : 'Send code'
                  : verifying
                    ? 'Verifying…'
                    : 'Verify & continue'
              }
              variant="safe"
              icon="arrow-forward"
              loading={step === 'phone' ? sending : verifying}
              onPress={step === 'phone' ? sendCode : verify}
              style={styles.cta}
            />
            {DEV_PREVIEW_LOGIN ? (
              <Pressable
                onPress={() =>
                  saveSettings({
                    authToken: 'preview-mode',
                    phone: 'Preview mode',
                    webhookUrl: settings.webhookUrl?.trim() ? settings.webhookUrl : RESQ_RELAY_URL,
                  })
                }
                hitSlop={8}
                style={styles.preview}>
                <Ionicons name="eye-outline" size={15} color={theme.textSecondary} />
                <ThemedText type="caption" themeColor="textSecondary">
                  Preview the app without signing in (test build)
                </ThemedText>
              </Pressable>
            ) : null}
          </View>
        </SafeAreaView>
      </ThemedView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scrollFlex: { flex: 1, width: '100%' },
  scroll: {
    flexGrow: 1,
    alignItems: 'center',
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.four,
    paddingBottom: Spacing.four,
  },
  // Sized by width with height auto-derived from the asset's own ratio, so it
  // never distorts on a narrow phone.
  wordmark: { width: 150, height: 34, marginBottom: Spacing.five, alignSelf: 'center' },
  heroWrap: { alignItems: 'center', marginBottom: Spacing.four },
  heroCircle: { alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 28, lineHeight: 34, textAlign: 'center' },
  subtitle: { textAlign: 'center', marginTop: Spacing.two, maxWidth: 340 },
  form: { width: '100%', maxWidth: 340, marginTop: Spacing.four, gap: Spacing.three },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.medium,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    fontSize: 18,
    textAlign: 'center',
  },
  codeInput: { letterSpacing: 6 },
  error: { marginTop: Spacing.two, textAlign: 'center' },
  footer: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.two,
  },
  cta: { width: '100%' },
  preview: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
    paddingVertical: Spacing.three,
  },
});
