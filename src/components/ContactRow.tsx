import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { EmergencyContact } from '@/types';

const ROLE_BADGE: Record<EmergencyContact['role'], string> = {
  primary: 'Primary',
  contact: 'Contact',
  police: 'Police',
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function ContactRow({ contact, onRemove }: { contact: EmergencyContact; onRemove: () => void }) {
  const theme = useTheme();

  const tone =
    contact.role === 'primary' ? theme.danger : contact.role === 'police' ? theme.safe : theme.text;
  const toneSoft =
    contact.role === 'primary'
      ? theme.dangerSoft
      : contact.role === 'police'
        ? theme.safeSoft
        : theme.surfaceSunken;

  return (
    <View style={[styles.row, { borderColor: theme.hairline }]}>
      <View style={[styles.avatar, { backgroundColor: toneSoft }]}>
        {contact.role === 'police' ? (
          <Ionicons name="shield-checkmark" size={18} color={tone} />
        ) : (
          <ThemedText type="smallBold" style={{ color: tone }}>
            {initials(contact.name)}
          </ThemedText>
        )}
      </View>
      <View style={styles.info}>
        <ThemedText type="smallBold" numberOfLines={1} ellipsizeMode="tail">
          {contact.name}
        </ThemedText>
        <ThemedText type="caption" themeColor="textSecondary" numberOfLines={1} ellipsizeMode="tail">
          {contact.phone || contact.email || 'No number'}
        </ThemedText>
      </View>
      <View style={[styles.badge, { backgroundColor: toneSoft }]}>
        <ThemedText type="caption" style={{ color: tone, fontWeight: '700' }}>
          {ROLE_BADGE[contact.role]}
        </ThemedText>
      </View>
      <Pressable onPress={onRemove} hitSlop={12} style={styles.remove}>
        <Ionicons name="trash-outline" size={18} color={theme.textSecondary} />
      </Pressable>
    </View>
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
  avatar: {
    width: 40,
    height: 40,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: { flex: 1, minWidth: 0, gap: 2 },
  badge: {
    paddingHorizontal: Spacing.two,
    paddingVertical: 3,
    borderRadius: Radius.pill,
  },
  remove: { padding: Spacing.one },
});
