import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Shadows, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { Incident } from '@/types';
import { locationMapsUrl } from '@/services/locationService';
import * as Linking from 'expo-linking';

const KIND_ICON: Record<Incident['kind'], keyof typeof Ionicons.glyphMap> = {
  sos: 'warning',
  recording: 'mic',
  report: 'document-text',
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
  const statusColor =
    incident.status === 'sent' || incident.status === 'saved'
      ? theme.safe
      : incident.status === 'failed'
        ? theme.danger
        : theme.textSecondary;

  return (
    <Pressable onPress={onPress} style={[styles.row, { borderColor: theme.border }]}>
      <View style={[styles.iconWrap, { backgroundColor: theme.dangerSoft }]}>
        <Ionicons name={KIND_ICON[incident.kind]} size={18} color={theme.danger} />
      </View>
      <View style={styles.info}>
        <ThemedText type="smallBold" numberOfLines={1} ellipsizeMode="tail">
          {incident.kind === 'sos' ? 'SOS alert' : incident.kind === 'recording' ? 'Silent recording' : 'Police report'}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1} ellipsizeMode="tail">
          {new Date(incident.createdAt).toLocaleString()} · via {incident.triggeredBy}
        </ThemedText>
        <ThemedText type="small" numberOfLines={1} style={{ color: statusColor }}>
          {statusLabel(incident)}
        </ThemedText>
      </View>
      {incident.location ? (
        <Pressable
          hitSlop={10}
          onPress={() => Linking.openURL(locationMapsUrl(incident.location!))}
          style={styles.mapButton}>
          <Ionicons name="location-outline" size={20} color={theme.text} />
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
    width: 38,
    height: 38,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadows.card,
  },
  info: {
    flex: 1,
    gap: 2,
  },
  mapButton: {
    padding: Spacing.one,
  },
});
