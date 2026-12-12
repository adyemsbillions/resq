import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState } from 'react-native';

import { Group, ListRow } from '@/components/ui/ListRow';
import { useTheme } from '@/hooks/use-theme';
import { useT, type MessageKey } from '@/i18n';
import {
  getPermissionStates,
  openAppSettings,
  PermKey,
  PermState,
  PermStates,
  requestPermission,
} from '@/services/permissionsService';

const ITEMS: { key: PermKey; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'location', icon: 'navigate' },
  { key: 'microphone', icon: 'mic' },
  { key: 'sms', icon: 'chatbubble-ellipses' },
  { key: 'notifications', icon: 'notifications' },
  { key: 'battery', icon: 'battery-charging' },
];

/**
 * Live status of everything RESQ needs, with one tap to fix each. Re-reads
 * when the person comes back from the system settings screen.
 */
export function PermissionCenter() {
  const theme = useTheme();
  const t = useT();
  const [states, setStates] = useState<PermStates | null>(null);
  const [busyKey, setBusyKey] = useState<PermKey | null>(null);

  const refresh = useCallback(async () => {
    setStates(await getPermissionStates());
  }, []);

  useEffect(() => {
    void refresh();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  const fix = async (key: PermKey, state: PermState) => {
    if (state === 'denied') {
      openAppSettings();
      return;
    }
    setBusyKey(key);
    try {
      const next = await requestPermission(key);
      setStates((prev) => (prev ? { ...prev, [key]: next } : prev));
      if (next === 'denied') openAppSettings();
    } finally {
      setBusyKey(null);
    }
  };

  const outstanding = states
    ? ITEMS.filter((i) => states[i.key] !== 'granted' && states[i.key] !== 'unsupported').length
    : 0;

  return (
    <Group
      label={t('perm.title')}
      footer={
        states == null
          ? t('perm.checking')
          : outstanding === 0
            ? t('perm.allGood')
            : t('perm.outstanding', { count: outstanding })
      }>
      {ITEMS.map((item) => {
        const state = states?.[item.key] ?? 'undetermined';
        const tone = state === 'granted' ? 'safe' : state === 'denied' ? 'danger' : state === 'unsupported' ? 'neutral' : 'warning';
        const value =
          busyKey === item.key
            ? undefined
            : state === 'granted'
              ? t('perm.on')
              : state === 'unsupported'
                ? t('perm.na')
                : state === 'denied'
                  ? t('perm.fix')
                  : t('perm.enable');
        return (
          <ListRow
            key={item.key}
            icon={item.icon}
            tone={tone}
            title={t(`perm.${item.key}` as MessageKey)}
            subtitle={t(`perm.${item.key}Why` as MessageKey)}
            value={value}
            disabled={state === 'unsupported'}
            onPress={state === 'granted' || state === 'unsupported' ? undefined : () => fix(item.key, state)}>
            {busyKey === item.key ? <ActivityIndicator color={theme.textSecondary} /> : null}
          </ListRow>
        );
      })}
    </Group>
  );
}
