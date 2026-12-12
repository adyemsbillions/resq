import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Switch, View } from 'react-native';

import { LoginSheet } from '@/components/LoginSheet';
import { OnboardingSheet } from '@/components/OnboardingSheet';
import { PrimaryButton } from '@/components/PrimaryButton';
import { SafeConfirmSheet } from '@/components/SafeConfirmSheet';
import { StatusRing } from '@/components/StatusRing';
import { ThemedText } from '@/components/themed-text';
import { Screen } from '@/components/ui/Screen';
import { Radius, Shadows, Spacing } from '@/constants/theme';
import { useResQ } from '@/context/ResQProvider';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';
import { promptToEnableLocation } from '@/services/locationService';

export default function HomeScreen() {
  const theme = useTheme();
  const t = useT();
  const {
    ready,
    settings,
    contacts,
    isListening,
    isRecording,
    listenerError,
    saveSettings,
    triggerSOS,
    toggleSilentRecording,
    sosActive,
  } = useResQ();
  const [sending, setSending] = useState(false);
  const [safeSheet, setSafeSheet] = useState(false);

  const armed = settings.wakeListeningEnabled;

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
      Alert.alert(t('home.needContactTitle'), t('home.needContactBody'));
      return;
    }
    // An SOS without a location is far less useful — if location services are
    // off, offer Android's one-tap "turn on location" dialog while arming.
    if (value) await promptToEnableLocation();
    await saveSettings({ wakeListeningEnabled: value });
  };

  const triggers: { icon: keyof typeof Ionicons.glyphMap; label: string; on: boolean }[] = [
    { icon: 'mic', label: t('home.trigger.voice'), on: armed },
    { icon: 'volume-high', label: t('home.trigger.buttons'), on: armed },
    { icon: 'phone-portrait', label: t('home.trigger.shake'), on: armed && !!settings.shakeToSos },
    { icon: 'car', label: t('home.trigger.crash'), on: armed && !!settings.crashDetection },
  ];

  return (
    <Screen
      overlay={
        <>
          <SafeConfirmSheet visible={safeSheet} onClose={() => setSafeSheet(false)} />
          <LoginSheet visible={ready && !settings.authToken} />
          <OnboardingSheet visible={ready && !!settings.authToken && !settings.onboardingComplete} onDone={() => {}} />
        </>
      }>
      {/* Brand */}
      <View style={styles.brandRow}>
        <View style={[styles.brandMark, { backgroundColor: theme.danger }]}>
          <Ionicons name="shield-half" size={18} color="#FFFFFF" />
        </View>
        <ThemedText type="heading" style={styles.brandText}>
          RESQ
        </ThemedText>
      </View>

      {/* Active SOS — stays until the person confirms they're safe */}
      {sosActive ? (
        <View style={[styles.sosCard, { backgroundColor: theme.dangerSoft, borderColor: theme.danger }]}>
          <View style={styles.rowCenter}>
            <View style={[styles.pulseDot, { backgroundColor: theme.danger }]} />
            <ThemedText type="heading" style={{ color: theme.danger, flex: 1 }}>
              {t('home.sosActive')}
            </ThemedText>
          </View>
          <ThemedText type="small" themeColor="textSecondary">
            {t('home.sosActiveBody')}
          </ThemedText>
          <PrimaryButton label={t('home.imSafe')} variant="safe" icon="shield-checkmark" onPress={() => setSafeSheet(true)} />
        </View>
      ) : null}

      {/* Protection status */}
      <View
        style={[
          styles.statusCard,
          Shadows.card,
          { backgroundColor: theme.surface, borderColor: armed ? theme.safe : theme.border },
        ]}>
        <View style={styles.rowCenter}>
          <View style={[styles.statusIcon, { backgroundColor: armed ? theme.safeSoft : theme.surfaceSunken }]}>
            <Ionicons name={armed ? 'shield-checkmark' : 'shield-outline'} size={24} color={armed ? theme.safe : theme.textSecondary} />
          </View>
          <View style={styles.flex}>
            <ThemedText type="subtitle">{armed ? t('home.protected') : t('home.notProtected')}</ThemedText>
            <ThemedText type="caption" themeColor="textSecondary">
              {armed ? (isListening ? t('home.listening') : t('home.starting')) : t('home.turnOnHint')}
            </ThemedText>
          </View>
          <Switch
            value={armed}
            onValueChange={toggleArmed}
            accessibilityLabel={t('home.armSwitch')}
            trackColor={{ true: theme.safe, false: theme.backgroundSelected }}
            thumbColor="#FFFFFF"
          />
        </View>
        <View style={styles.chips}>
          {triggers.map((tr) => (
            <View
              key={tr.label}
              style={[
                styles.chip,
                { backgroundColor: tr.on ? theme.safeSoft : theme.surfaceSunken },
              ]}>
              <Ionicons name={tr.icon} size={13} color={tr.on ? theme.safe : theme.textTertiary} />
              <ThemedText type="caption" style={{ color: tr.on ? theme.safe : theme.textTertiary, fontWeight: '700' }}>
                {tr.label}
              </ThemedText>
            </View>
          ))}
        </View>
      </View>

      {listenerError && armed ? (
        <View style={[styles.banner, { backgroundColor: theme.warningSoft, borderColor: theme.warning }]}>
          <Ionicons name="warning-outline" size={16} color={theme.warning} />
          <ThemedText type="caption" style={{ color: theme.warning, flex: 1 }}>
            {listenerError}
          </ThemedText>
        </View>
      ) : null}

      {/* SOS */}
      <View style={styles.ringWrap}>
        <StatusRing onTrigger={handleTrigger} busy={sending} />
        <ThemedText type="caption" themeColor="textTertiary" style={styles.ringHint}>
          {t('home.holdHint')}
        </ThemedText>
      </View>

      {/* Quick actions */}
      <View style={styles.grid}>
        <Tile
          icon={isRecording ? 'stop-circle' : 'mic'}
          tone={isRecording ? 'danger' : 'neutral'}
          title={isRecording ? t('home.recordingNow') : t('home.record')}
          subtitle={isRecording ? t('home.tapToSave') : t('home.recordSub')}
          onPress={() => toggleSilentRecording('manual')}
        />
        <Tile
          icon="call"
          tone="danger"
          title={t('home.call112')}
          subtitle={t('home.call112Sub')}
          onPress={() => Linking.openURL('tel:112')}
        />
        <Tile
          icon="people"
          tone={contacts.length > 0 ? 'safe' : 'warning'}
          title={t('home.contactsCount', { count: contacts.length })}
          subtitle={contacts.length > 0 ? t('home.contactsSub') : t('home.contactsNone')}
          onPress={() => router.navigate('/explore')}
        />
        <Tile
          icon="keypad"
          tone={settings.safetyPin ? 'safe' : 'warning'}
          title={t('home.pin')}
          subtitle={settings.safetyPin ? t('home.pinSet') : t('home.pinNotSet')}
          onPress={() => router.navigate('/settings')}
        />
      </View>

      {/* How to call for help */}
      <View style={[styles.howCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <ThemedText type="label" themeColor="textTertiary">
          {t('home.waysTitle')}
        </ThemedText>
        <Way icon="mic" text={t('home.waySay', { phrase: settings.sosPhrase })} />
        <Way icon="volume-high" text={t('home.wayButtons')} />
        <Way icon="radio-button-on" text={t('home.wayHold')} />
        {settings.shakeToSos ? <Way icon="phone-portrait" text={t('home.wayShake')} /> : null}
      </View>
    </Screen>
  );
}

function Tile({
  icon,
  tone,
  title,
  subtitle,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  tone: 'neutral' | 'safe' | 'danger' | 'warning';
  title: string;
  subtitle: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  const color = { neutral: theme.text, safe: theme.safe, danger: theme.danger, warning: theme.warning }[tone];
  const soft = { neutral: theme.surfaceSunken, safe: theme.safeSoft, danger: theme.dangerSoft, warning: theme.warningSoft }[tone];
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.tile,
        Shadows.card,
        { backgroundColor: theme.surface, borderColor: theme.border, opacity: pressed ? 0.75 : 1 },
      ]}>
      <View style={[styles.tileIcon, { backgroundColor: soft }]}>
        <Ionicons name={icon} size={20} color={color} />
      </View>
      <ThemedText type="smallBold" numberOfLines={1}>
        {title}
      </ThemedText>
      <ThemedText type="caption" themeColor="textSecondary" numberOfLines={2}>
        {subtitle}
      </ThemedText>
    </Pressable>
  );
}

function Way({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  const theme = useTheme();
  return (
    <View style={styles.way}>
      <Ionicons name={icon} size={16} color={theme.textSecondary} style={styles.wayIcon} />
      <ThemedText type="small" themeColor="textSecondary" style={styles.flex}>
        {text}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  rowCenter: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, marginTop: Spacing.one },
  brandMark: { width: 32, height: 32, borderRadius: Radius.small, alignItems: 'center', justifyContent: 'center' },
  brandText: { fontSize: 20, fontWeight: '800', letterSpacing: 0.5 },
  sosCard: { gap: Spacing.three, padding: Spacing.three + 4, borderRadius: Radius.large, borderWidth: 1.5 },
  pulseDot: { width: 10, height: 10, borderRadius: 5 },
  statusCard: { gap: Spacing.three, padding: Spacing.three + 4, borderRadius: Radius.large, borderWidth: 1 },
  statusIcon: { width: 48, height: 48, borderRadius: Radius.medium, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: 5,
    borderRadius: Radius.pill,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Radius.medium,
    borderWidth: StyleSheet.hairlineWidth,
  },
  ringWrap: { alignItems: 'center', paddingVertical: Spacing.three, gap: Spacing.three },
  ringHint: { textAlign: 'center', maxWidth: 260 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three },
  tile: {
    flexGrow: 1,
    flexBasis: '45%',
    gap: 4,
    padding: Spacing.three,
    borderRadius: Radius.large,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tileIcon: {
    width: 40,
    height: 40,
    borderRadius: Radius.medium,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.one,
  },
  howCard: { gap: Spacing.two + 2, padding: Spacing.three + 4, borderRadius: Radius.large, borderWidth: StyleSheet.hairlineWidth },
  way: { flexDirection: 'row', gap: Spacing.two + 2 },
  wayIcon: { marginTop: 2 },
});
