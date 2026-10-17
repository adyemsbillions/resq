import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useT, type MessageKey } from '@/i18n';
import { Incident } from '@/types';

const KIND_ICON: Record<Incident['kind'], keyof typeof Ionicons.glyphMap> = {
  sos: 'alert',
  recording: 'mic',
  report: 'document-text',
};

/**
 * Status wording depends on the kind of incident: "Sending…" describes an SOS,
 * not a recording that's still running.
 */
export function incidentStatusKey(incident: Incident): MessageKey {
  const { kind, status } = incident;
  if (kind === 'sos' && incident.resolvedAt) return 'incident.status.sos.resolved';
  return `incident.status.${kind}.${status}`;
}

export function IncidentRow({ incident, onPress }: { incident: Incident; onPress?: () => void }) {
  const theme = useTheme();
  const t = useT();

  const isSos = incident.kind === 'sos';
  const failed = incident.status === 'failed';
  const ok = incident.status === 'sent' || incident.status === 'saved';
  const statusColor = ok ? theme.safe : failed ? theme.danger : theme.textSecondary;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.row, { borderColor: theme.hairline, opacity: pressed ? 0.6 : 1 }]}>
      <View style={[styles.iconWrap, { backgroundColor: isSos ? theme.dangerSoft : theme.surfaceSunken }]}>
        <Ionicons name={KIND_ICON[incident.kind]} size={18} color={isSos ? theme.danger : theme.text} />
      </View>
      <View style={styles.info}>
        <ThemedText type="smallBold" numberOfLines={1}>
          {t(`incident.kind.${incident.kind}`)}
        </ThemedText>
        <ThemedText type="caption" themeColor="textSecondary" numberOfLines={1}>
          {new Date(incident.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} ·{' '}
          {t(`incident.via.${incident.triggeredBy}`)}
        </ThemedText>
      </View>
      <View style={styles.right}>
        <ThemedText type="caption" numberOfLines={1} style={{ color: statusColor, fontWeight: '700' }}>
          {t(incidentStatusKey(incident))}
        </ThemedText>
        <Ionicons name="chevron-forward" size={16} color={theme.textTertiary} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconWrap: { width: 40, height: 40, borderRadius: Radius.medium, alignItems: 'center', justifyContent: 'center' },
  info: { flex: 1, minWidth: 0, gap: 2 },
  right: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '45%' },
});
