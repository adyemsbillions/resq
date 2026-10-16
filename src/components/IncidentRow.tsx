import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { Incident } from '@/types';
import { locationMapsUrl } from '@/services/locationService';
import * as Linking from 'expo-linking';

const KIND_ICON: Record<Incident['kind'], keyof typeof Ionicons.glyphMap> = {
  sos: 'alert',
  recording: 'mic',
  report: 'document-text',
};

const KIND_LABEL: Record<Incident['kind'], string> = {
  sos: 'SOS alert',
  recording: 'Silent recording',
  report: 'Police report',
};

/**
 * Status wording depends on what kind of incident it is. A recording that is
 * still running was reading "Sending…" and a recording whose file could not be
 * found read "Failed — logged locally", both of which describe an SOS, not a
 * recording — and neither told you what had actually gone wrong.
 */
function statusLabel(incident: Incident): string {
  const { kind, status } = incident;

  if (kind === 'recording') {
    switch (status) {
      case 'pending': return 'Recording now…';
      case 'saved': return 'Saved to this phone';
      case 'sent': return 'Saved to this phone';
      case 'partial': return 'Saved, with problems';
      case 'failed': return 'Recording failed';
    }
  }

  if (kind === 'report') {
    switch (status) {
      case 'pending': return 'Sending report…';
      case 'sent': return 'Report sent';
      case 'partial': return 'Report partly sent';
      case 'saved': return 'Report saved';
      case 'failed': return 'Report not sent';
    }
  }

  switch (status) {
    case 'pending': return 'Sending…';
    case 'sent': return 'Delivered to your contacts';
    case 'partial': return 'Partly delivered';
    case 'saved': return 'Saved';
    case 'failed': return 'Not delivered';
  }
}

export function IncidentRow({ incident, onPress }: { incident: Incident; onPress?: () => void }) {
  const theme = useTheme();

  const isSos = incident.kind === 'sos';
  const iconTone = isSos ? theme.danger : theme.text;
  const iconBg = isSos ? theme.dangerSoft : theme.surfaceSunken;

  const statusColor =
    incident.status === 'sent' || incident.status === 'saved'
      ? theme.safe
      : incident.status === 'failed'
        ? theme.danger
        : theme.textSecondary;

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, { borderColor: theme.hairline, opacity: pressed ? 0.6 : 1 }]}>
      <View style={[styles.iconWrap, { backgroundColor: iconBg }]}>
        <Ionicons name={KIND_ICON[incident.kind]} size={18} color={iconTone} />
      </View>
      <View style={styles.info}>
        <ThemedText type="smallBold" numberOfLines={1} ellipsizeMode="tail">
          {KIND_LABEL[incident.kind]}
        </ThemedText>
        <ThemedText type="caption" themeColor="textSecondary" numberOfLines={1} ellipsizeMode="tail">
          {new Date(incident.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · {incident.triggeredBy}
        </ThemedText>
        <ThemedText type="caption" numberOfLines={1} style={{ color: statusColor, fontWeight: '700' }}>
          {statusLabel(incident)}
        </ThemedText>
      </View>
      {incident.location ? (
        <Pressable
          hitSlop={10}
          onPress={() => Linking.openURL(locationMapsUrl(incident.location!))}
          style={[styles.mapButton, { backgroundColor: theme.surfaceSunken }]}>
          <Ionicons name="location" size={18} color={theme.text} />
        </Pressable>
      ) : null}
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
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: Radius.medium,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: { flex: 1, minWidth: 0, gap: 2 },
  mapButton: {
    width: 36,
    height: 36,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
