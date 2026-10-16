import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, StyleSheet, View } from 'react-native';

import { SectionCard } from '@/components/SectionCard';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  getPermissionStates,
  openAppSettings,
  PermKey,
  PermState,
  PermStates,
  requestPermission,
} from '@/services/permissionsService';

interface ItemDef {
  key: PermKey;
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  why: string;
}

const ITEMS: ItemDef[] = [
  { key: 'location', icon: 'navigate', label: 'Location', why: 'Shared with your contacts in an SOS.' },
  { key: 'notifications', icon: 'notifications', label: 'Notifications', why: 'Tells you an alert sent, and warns you of tampering.' },
  { key: 'microphone', icon: 'mic', label: 'Microphone', why: 'Hears your phrase, and records audio during an incident.' },
  { key: 'sms', icon: 'chatbubble-ellipses', label: 'Emergency SMS', why: 'Sends your SOS from your own phone — works with no internet.' },
  { key: 'battery', icon: 'battery-charging', label: 'Battery: unrestricted', why: 'Stops your phone from shutting RESQ down in the background.' },
];

const PENDING: PermStates = {
  location: 'undetermined',
  notifications: 'undetermined',
  microphone: 'undetermined',
  sms: 'undetermined',
  battery: 'undetermined',
};

export function PermissionCenter() {
  const [states, setStates] = useState<PermStates | null>(null);
  const [busyKey, setBusyKey] = useState<PermKey | null>(null);

  const refresh = useCallback(async () => {
    setStates(await getPermissionStates());
  }, []);

  useEffect(() => {
    void refresh();
    // Re-read when the user comes back from the system settings screen.
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  const handlePress = async (item: ItemDef, state: PermState) => {
    if (state === 'denied') {
      openAppSettings();
      return;
    }
    setBusyKey(item.key);
    try {
      const next = await requestPermission(item.key);
      setStates((prev) => (prev ? { ...prev, [item.key]: next } : prev));
      // If the OS silently declined (still not granted and can't ask), nudge to settings.
      if (next === 'denied') openAppSettings();
    } finally {
      setBusyKey(null);
    }
  };

  const current = states ?? PENDING;
  const outstanding = ITEMS.filter((i) => current[i.key] !== 'granted' && current[i.key] !== 'unsupported').length;

  return (
    <SectionCard
      flush
      icon="shield-checkmark"
      title="Safety setup"
      subtitle={
        states == null
          ? 'Checking what RESQ can access…'
          : outstanding === 0
            ? 'Everything RESQ needs is enabled.'
            : `${outstanding} ${outstanding === 1 ? 'item needs' : 'items need'} your attention.`
      }>
      <View style={styles.list}>
        {ITEMS.map((item, i) => (
          <Row
            key={item.key}
            item={item}
            state={current[item.key]}
            busy={busyKey === item.key}
            last={i === ITEMS.length - 1}
            onPress={() => handlePress(item, current[item.key])}
          />
        ))}
      </View>
    </SectionCard>
  );
}

function Row({
  item,
  state,
  busy,
  last,
  onPress,
}: {
  item: ItemDef;
  state: PermState;
  busy: boolean;
  last: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();

  const tone =
    state === 'granted' ? theme.safe : state === 'denied' ? theme.danger : state === 'unsupported' ? theme.textTertiary : theme.warning;
  const toneSoft =
    state === 'granted' ? theme.safeSoft : state === 'denied' ? theme.dangerSoft : state === 'unsupported' ? theme.surfaceSunken : theme.warningSoft;

  return (
    <View style={[styles.row, { borderColor: theme.hairline }, last && styles.rowLast]}>
      <View style={[styles.iconChip, { backgroundColor: toneSoft }]}>
        <Ionicons name={item.icon} size={18} color={tone} />
      </View>
      <View style={styles.info}>
        <ThemedText type="smallBold">{item.label}</ThemedText>
        <ThemedText type="caption" themeColor="textSecondary">
          {item.why}
        </ThemedText>
      </View>
      {busy ? (
        <ActivityIndicator color={theme.textSecondary} />
      ) : state === 'granted' ? (
        <Ionicons name="checkmark-circle" size={22} color={theme.safe} />
      ) : state === 'unsupported' ? (
        <ThemedText type="caption" themeColor="textTertiary">
          N/A
        </ThemedText>
      ) : (
        <Pressable
          onPress={onPress}
          style={({ pressed }) => [styles.action, { backgroundColor: toneSoft, opacity: pressed ? 0.7 : 1 }]}>
          <ThemedText type="caption" style={{ color: tone, fontWeight: '700' }}>
            {state === 'denied' ? 'Fix' : 'Enable'}
          </ThemedText>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: Spacing.four, paddingBottom: Spacing.two },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowLast: { borderBottomWidth: 0 },
  iconChip: {
    width: 36,
    height: 36,
    borderRadius: Radius.medium,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: { flex: 1, minWidth: 0, gap: 2 },
  action: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one + 2,
    borderRadius: Radius.pill,
  },
});
