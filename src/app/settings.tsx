import { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, View, StyleSheet } from 'react-native';

import { PermissionCenter } from '@/components/PermissionCenter';
import { PrimaryButton } from '@/components/PrimaryButton';
import { SafeConfirmSheet } from '@/components/SafeConfirmSheet';
import { SafetyPinForm } from '@/components/SafetyPinCard';
import { ThemedText } from '@/components/themed-text';
import { Group, ListRow } from '@/components/ui/ListRow';
import { Screen } from '@/components/ui/Screen';
import { Segmented } from '@/components/ui/Segmented';
import { Sheet } from '@/components/ui/Sheet';
import { TextField } from '@/components/ui/TextField';
import { Spacing } from '@/constants/theme';
import { useResQ } from '@/context/ResQProvider';
import { LANGUAGES, useT } from '@/i18n';
import { clearIncidents } from '@/services/incidentService';
import {
  isSosLockdownSupported,
  openAccessibilitySettings,
  isHardenedSupported,
  isDeviceAdminActive,
  isDeviceOwner,
  requestDeviceAdmin,
} from '@/services/listenerService';
import { isFindMyPhoneSupported, requestFinderPermissions, requestSimAlertPermissions } from '@/services/findMyPhoneService';
import { promptToEnableLocation } from '@/services/locationService';
import type { AppSettings } from '@/types';

type SheetKey = 'phrases' | 'pin' | 'language' | 'advanced' | 'findCode' | null;

export default function SettingsScreen() {
  const t = useT();
  const { settings, saveSettings, incidents, refreshIncidents, contacts } = useResQ();
  const [sheet, setSheet] = useState<SheetKey>(null);
  const [endAlert, setEndAlert] = useState(false);
  const [admin, setAdmin] = useState(false);
  const [owner, setOwner] = useState(false);

  const refreshHardened = useCallback(async () => {
    if (!isHardenedSupported) return;
    setAdmin(await isDeviceAdminActive());
    setOwner(await isDeviceOwner());
  }, []);

  useEffect(() => {
    void refreshHardened();
  }, [refreshHardened]);

  // Sheet drafts — copied from settings when a sheet opens.
  const [sosPhrase, setSosPhrase] = useState('');
  const [recordPhrase, setRecordPhrase] = useState('');
  const [stopPhrase, setStopPhrase] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [policeEmail, setPoliceEmail] = useState('');
  const [findCode, setFindCode] = useState('');

  const openSheet = (key: SheetKey) => {
    setSosPhrase(settings.sosPhrase);
    setRecordPhrase(settings.recordPhrase);
    setStopPhrase(settings.stopPhrase);
    setWebhookUrl(settings.webhookUrl);
    setPoliceEmail(settings.policeReportEmail);
    setFindCode(settings.findPin ?? '');
    setSheet(key);
  };

  const savePhrases = async () => {
    await saveSettings({
      sosPhrase: sosPhrase.trim() || settings.sosPhrase,
      recordPhrase: recordPhrase.trim() || settings.recordPhrase,
      stopPhrase: stopPhrase.trim() || settings.stopPhrase,
    });
    setSheet(null);
  };

  const saveAdvanced = async () => {
    await saveSettings({ webhookUrl: webhookUrl.trim(), policeReportEmail: policeEmail.trim() });
    setSheet(null);
  };

  const setArmed = async (value: boolean) => {
    if (value && contacts.length === 0) {
      Alert.alert(t('home.needContactTitle'), t('home.needContactBody'));
      return;
    }
    if (value) await promptToEnableLocation();
    await saveSettings({ wakeListeningEnabled: value });
  };

  const setDisguise = (value: boolean) => {
    if (!value) {
      void saveSettings({ disguise: false });
      return;
    }
    if (!settings.safetyPin) {
      Alert.alert(t('disguise.needPinTitle'), t('disguise.needPinBody'), [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('disguise.setPin'), onPress: () => openSheet('pin') },
      ]);
      return;
    }
    Alert.alert(t('disguise.confirmTitle'), t('disguise.confirmBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('disguise.turnOn'), onPress: () => void saveSettings({ disguise: true }) },
    ]);
  };

  const setLockdown = async (value: boolean) => {
    if (!value) {
      await saveSettings({ lockdownDuringSos: false });
      return;
    }
    if (!isSosLockdownSupported) {
      Alert.alert(t('lockdown.unsupportedTitle'), t('lockdown.unsupportedBody'));
      return;
    }
    // The guard needs the accessibility service, which only the user can turn
    // on by hand. Explain plainly, then take them there.
    Alert.alert(t('lockdown.enableTitle'), t('lockdown.enableBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('lockdown.openSettings'),
        onPress: async () => {
          await saveSettings({ lockdownDuringSos: true });
          await openAccessibilitySettings();
        },
      },
    ]);
  };

  const setBlockSettings = async (value: boolean) => {
    if (!value) {
      await saveSettings({ blockSettingsWhileArmed: false });
      return;
    }
    if (!isSosLockdownSupported) {
      Alert.alert(t('lockdown.unsupportedTitle'), t('lockdown.unsupportedBody'));
      return;
    }
    // Same accessibility guard as the SOS lockdown — explain, then take them there.
    Alert.alert(t('blockSettings.enableTitle'), t('blockSettings.enableBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('lockdown.openSettings'),
        onPress: async () => {
          await saveSettings({ blockSettingsWhileArmed: true });
          await openAccessibilitySettings();
        },
      },
    ]);
  };

  const setFindMyPhone = async (value: boolean) => {
    if (!value) {
      await saveSettings({ findMyPhoneEnabled: false });
      return;
    }
    if (!isFindMyPhoneSupported) {
      Alert.alert(t('find.unsupportedTitle'), t('find.unsupportedBody'));
      return;
    }
    if (!settings.findPin) {
      Alert.alert(t('find.needCodeTitle'), t('find.needCodeBody'), [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('find.setCode'), onPress: () => openSheet('findCode') },
      ]);
      return;
    }
    const perms = await requestFinderPermissions();
    await saveSettings({ findMyPhoneEnabled: true });
    if (!perms.receive || !perms.send) {
      Alert.alert(t('find.permTitle'), t('find.permBody'));
    }
  };

  const saveFindCode = async () => {
    const code = findCode.trim();
    if (code.length < 3) {
      Alert.alert(t('find.codeShortTitle'), t('find.codeShortBody'));
      return;
    }
    await saveSettings({ findPin: code });
    setSheet(null);
  };

  const showFindHelp = () => {
    Alert.alert(
      t('find.helpTitle'),
      t('find.helpBody', { code: settings.findPin || '••••', phone: settings.phone || t('find.thisPhone') }),
    );
  };

  const composeFind = () => {
    Linking.openURL('sms:?body=' + encodeURIComponent('RESQ FIND ')).catch(() => {});
  };

  const setSimAlertSetting = async (value: boolean) => {
    if (!value) {
      await saveSettings({ simChangeAlert: false });
      return;
    }
    if (!isFindMyPhoneSupported) {
      Alert.alert(t('find.unsupportedTitle'), t('find.unsupportedBody'));
      return;
    }
    if (contacts.length === 0) {
      Alert.alert(t('sim.needContactTitle'), t('sim.needContactBody'));
      return;
    }
    const ok = await requestSimAlertPermissions();
    await saveSettings({ simChangeAlert: true });
    if (!ok) Alert.alert(t('sim.permTitle'), t('sim.permBody'));
  };

  const setTheftAlertSetting = async (value: boolean) => {
    if (!value) {
      await saveSettings({ theftMomentAlert: false });
      return;
    }
    if (!isFindMyPhoneSupported) {
      Alert.alert(t('find.unsupportedTitle'), t('find.unsupportedBody'));
      return;
    }
    if (contacts.length === 0) {
      Alert.alert(t('sim.needContactTitle'), t('sim.needContactBody'));
      return;
    }
    const ok = await requestSimAlertPermissions();
    await saveSettings({ theftMomentAlert: true });
    if (!ok) Alert.alert(t('sim.permTitle'), t('sim.permBody'));
  };

  const enableAdmin = async () => {
    await requestDeviceAdmin();
    // The approval happens on a system screen; re-read when the user is back.
    setTimeout(() => void refreshHardened(), 1500);
  };

  const setRemoteWipe = (value: boolean) => {
    if (!value) {
      void saveSettings({ remoteWipeAllowed: false });
      return;
    }
    Alert.alert(t('hard.wipeConfirmTitle'), t('hard.wipeConfirmBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('hard.wipeEnable'), style: 'destructive', onPress: () => void saveSettings({ remoteWipeAllowed: true }) },
    ]);
  };

  const showCommands = () => {
    Alert.alert(t('hard.commands'), t('hard.commandsBody', { code: settings.findPin || '<code>' }));
  };

  const showHardenedSetup = () => {
    Alert.alert(t('hard.setupTitle'), t('hard.setupBody'));
  };

  const signOut = () => {
    Alert.alert(t('settings.signOutTitle'), t('settings.signOutBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('settings.signOut'), style: 'destructive', onPress: () => saveSettings({ authToken: undefined, phone: undefined }) },
    ]);
  };

  const wipeHistory = () => {
    Alert.alert(t('settings.clearTitle'), t('settings.clearBody', { count: incidents.length }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('settings.clear'),
        style: 'destructive',
        onPress: async () => {
          await clearIncidents();
          await refreshIncidents();
        },
      },
    ]);
  };

  const sensitivity: { key: AppSettings['phraseSensitivity']; label: string }[] = [
    { key: 'strict', label: t('settings.sens.strict') },
    { key: 'balanced', label: t('settings.sens.balanced') },
    { key: 'sensitive', label: t('settings.sens.sensitive') },
  ];
  const language = LANGUAGES.find((l) => l.code === (settings.language ?? 'en')) ?? LANGUAGES[0];

  return (
    <Screen
      title={t('settings.title')}
      subtitle={t('settings.subtitle')}
      overlay={
        <>
          <SafeConfirmSheet visible={endAlert} onClose={() => setEndAlert(false)} />

          <Sheet visible={sheet === 'phrases'} onClose={() => setSheet(null)} title={t('settings.phrasesTitle')} subtitle={t('settings.phrasesHint')}>
            <TextField label={t('settings.phrase.sos')} value={sosPhrase} onChangeText={setSosPhrase} autoCapitalize="none" />
            <TextField label={t('settings.phrase.record')} value={recordPhrase} onChangeText={setRecordPhrase} autoCapitalize="none" />
            <TextField label={t('settings.phrase.stop')} value={stopPhrase} onChangeText={setStopPhrase} autoCapitalize="none" />
            <ThemedText type="caption" themeColor="textTertiary">
              {t('settings.phrasesEnglish')}
            </ThemedText>
            <PrimaryButton label={t('common.save')} variant="safe" icon="checkmark" onPress={savePhrases} />
          </Sheet>

          <Sheet visible={sheet === 'pin'} onClose={() => setSheet(null)} title={t('pin.title')} subtitle={t('pin.subtitle')}>
            <SafetyPinForm onSaved={() => setSheet(null)} />
          </Sheet>

          <Sheet visible={sheet === 'language'} onClose={() => setSheet(null)} title={t('settings.language')}>
            <Group>
              {LANGUAGES.map((l) => (
                <ListRow
                  key={l.code}
                  title={l.native}
                  subtitle={l.native !== l.name ? l.name : undefined}
                  icon={l.code === language.code ? 'checkmark-circle' : 'ellipse-outline'}
                  tone={l.code === language.code ? 'safe' : 'neutral'}
                  onPress={() => {
                    void saveSettings({ language: l.code });
                    setSheet(null);
                  }}
                />
              ))}
            </Group>
            <ThemedText type="caption" themeColor="textTertiary">
              {t('settings.languageNote')}
            </ThemedText>
          </Sheet>

          <Sheet visible={sheet === 'findCode'} onClose={() => setSheet(null)} title={t('find.title')} subtitle={t('find.sheetSub')}>
            <TextField label={t('find.codeLabel')} value={findCode} onChangeText={setFindCode} autoCapitalize="none" />
            <PrimaryButton label={t('common.save')} variant="safe" icon="checkmark" onPress={saveFindCode} />
          </Sheet>

          <Sheet visible={sheet === 'advanced'} onClose={() => setSheet(null)} title={t('settings.advanced')}>
            <TextField
              label={t('settings.server')}
              hint={t('settings.serverHint')}
              value={webhookUrl}
              onChangeText={setWebhookUrl}
              autoCapitalize="none"
              placeholder="https://…/relay.php"
            />
            <TextField
              label={t('settings.policeEmail')}
              hint={t('settings.policeEmailHint')}
              value={policeEmail}
              onChangeText={setPoliceEmail}
              autoCapitalize="none"
              keyboardType="email-address"
            />
            <PrimaryButton label={t('common.save')} variant="safe" icon="checkmark" onPress={saveAdvanced} />
          </Sheet>
        </>
      }>
      <Group label={t('settings.protection')} footer={t('settings.protectionFooter')}>
        <ListRow
          icon="shield-checkmark"
          tone={settings.wakeListeningEnabled ? 'safe' : 'neutral'}
          title={t('settings.armed')}
          subtitle={t('settings.armedSub')}
          switchValue={settings.wakeListeningEnabled}
          onSwitch={setArmed}
        />
        <ListRow
          icon="radio-button-on"
          title={t('settings.autoRecord')}
          subtitle={t('settings.autoRecordSub')}
          switchValue={settings.autoRecordOnSos}
          onSwitch={(v) => saveSettings({ autoRecordOnSos: v })}
        />
        <ListRow
          icon="phone-portrait"
          title={t('settings.shake')}
          subtitle={t('settings.shakeSub')}
          switchValue={!!settings.shakeToSos}
          onSwitch={(v) => saveSettings({ shakeToSos: v })}
        />
        <ListRow
          icon="car"
          title={t('settings.crash')}
          subtitle={t('settings.crashSub')}
          switchValue={!!settings.crashDetection}
          onSwitch={(v) => saveSettings({ crashDetection: v })}
        />
      </Group>

      <Group label={t('settings.voice')}>
        <ListRow
          icon="chatbubble-ellipses"
          title={t('settings.phrasesTitle')}
          subtitle={`“${settings.sosPhrase}”`}
          chevron
          onPress={() => openSheet('phrases')}
        />
        <ListRow icon="options" title={t('settings.sensitivity')} subtitle={t(`settings.sensHint.${settings.phraseSensitivity}`)}>
          <Segmented
            options={sensitivity}
            value={settings.phraseSensitivity}
            onChange={(v) => saveSettings({ phraseSensitivity: v })}
          />
        </ListRow>
      </Group>

      <Group label={t('settings.safety')}>
        <ListRow
          icon="keypad"
          tone={settings.safetyPin ? 'safe' : 'warning'}
          title={t('pin.title')}
          value={settings.safetyPin ? t('common.on') : t('common.notSet')}
          subtitle={settings.duressPin ? t('pin.withDuress') : undefined}
          chevron
          onPress={() => openSheet('pin')}
        />
        <ListRow
          icon="calculator"
          title={t('disguise.title')}
          subtitle={t('disguise.sub')}
          switchValue={!!settings.disguise}
          onSwitch={setDisguise}
        />
        <ListRow
          icon="lock-closed"
          tone="warning"
          title={t('settings.lockdown')}
          subtitle={t('settings.lockdownSub')}
          switchValue={!!settings.lockdownDuringSos}
          onSwitch={setLockdown}
        />
        <ListRow
          icon="settings"
          tone="warning"
          title={t('settings.blockSettings')}
          subtitle={t('settings.blockSettingsSub')}
          switchValue={!!settings.blockSettingsWhileArmed}
          onSwitch={setBlockSettings}
        />
        <ListRow icon="shield-checkmark-outline" title={t('settings.endAlert')} subtitle={t('settings.endAlertSub')} chevron onPress={() => setEndAlert(true)} />
      </Group>

      <Group label={t('settings.findGroup')} footer={t('settings.findGroupFooter')}>
        <ListRow
          icon="location"
          tone={settings.findMyPhoneEnabled ? 'safe' : 'neutral'}
          title={t('settings.findEnable')}
          subtitle={t('settings.findEnableSub')}
          switchValue={!!settings.findMyPhoneEnabled}
          onSwitch={setFindMyPhone}
        />
        <ListRow
          icon="keypad"
          tone={settings.findPin ? 'safe' : 'warning'}
          title={t('settings.findCode')}
          value={settings.findPin ? t('common.on') : t('common.notSet')}
          chevron
          onPress={() => openSheet('findCode')}
        />
        <ListRow
          icon="swap-horizontal"
          tone={settings.simChangeAlert ? 'safe' : 'neutral'}
          title={t('settings.simAlert')}
          subtitle={t('settings.simAlertSub')}
          switchValue={!!settings.simChangeAlert}
          onSwitch={setSimAlertSetting}
        />
        <ListRow
          icon="power"
          tone={settings.theftMomentAlert ? 'safe' : 'neutral'}
          title={t('settings.theftAlert')}
          subtitle={t('settings.theftAlertSub')}
          switchValue={!!settings.theftMomentAlert}
          onSwitch={setTheftAlertSetting}
        />
        <ListRow
          icon="help-circle"
          title={t('settings.findHelp')}
          subtitle={t('settings.findHelpSub')}
          chevron
          onPress={showFindHelp}
        />
        <ListRow
          icon="send"
          title={t('settings.findCompose')}
          subtitle={t('settings.findComposeSub')}
          chevron
          onPress={composeFind}
        />
      </Group>

      {isHardenedSupported ? (
        <Group label={t('hard.group')} footer={t('hard.groupFooter')}>
          <ListRow
            icon="shield"
            tone={admin ? 'safe' : 'warning'}
            title={t('hard.admin')}
            subtitle={admin ? t('hard.adminSubOn') : t('hard.adminSubOff')}
            value={admin ? t('common.on') : t('common.notSet')}
            chevron={!admin}
            onPress={admin ? undefined : enableAdmin}
          />
          <ListRow
            icon="hardware-chip"
            tone={owner ? 'safe' : 'neutral'}
            title={t('hard.owner')}
            subtitle={t('hard.ownerSub')}
            value={owner ? t('common.on') : t('hard.ownerNo')}
            chevron
            onPress={showHardenedSetup}
          />
          <ListRow
            icon="trash"
            tone="warning"
            title={t('hard.wipe')}
            subtitle={t('hard.wipeSub')}
            switchValue={!!settings.remoteWipeAllowed}
            onSwitch={setRemoteWipe}
          />
          <ListRow
            icon="list"
            title={t('hard.commands')}
            subtitle={t('hard.commandsSub')}
            chevron
            onPress={showCommands}
          />
        </Group>
      ) : null}

      <Group label={t('settings.general')}>
        <ListRow icon="language" title={t('settings.language')} value={language.native} chevron onPress={() => setSheet('language')} />
      </Group>

      <PermissionCenter />

      <Group label={t('settings.account')}>
        <ListRow icon="person-circle" title={settings.phone ?? t('settings.notSignedIn')} subtitle={t('settings.signedInAs')} />
        <ListRow icon="log-out-outline" title={t('settings.signOut')} destructive onPress={signOut} />
      </Group>

      <Group label={t('settings.more')}>
        <ListRow icon="construct" title={t('settings.advanced')} subtitle={t('settings.advancedSub')} chevron onPress={() => openSheet('advanced')} />
        <ListRow icon="sparkles" title={t('settings.replayIntro')} chevron onPress={() => saveSettings({ onboardingComplete: false })} />
        <ListRow
          icon="trash-outline"
          title={t('settings.clearTitle')}
          value={String(incidents.length)}
          destructive
          disabled={incidents.length === 0}
          onPress={wipeHistory}
        />
      </Group>

      <View style={styles.footer}>
        <ThemedText type="caption" themeColor="textTertiary" style={styles.center}>
          RESQ · {t('settings.footer')}
        </ThemedText>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  footer: { paddingVertical: Spacing.three },
  center: { textAlign: 'center' },
});
