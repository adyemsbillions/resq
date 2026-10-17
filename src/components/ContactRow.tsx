import { Ionicons } from '@expo/vector-icons';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';
import { EmergencyContact } from '@/types';

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function ContactRow({ contact, onRemove }: { contact: EmergencyContact; onRemove: () => void }) {
  const theme = useTheme();
  const t = useT();

  const tone = contact.role === 'primary' ? theme.danger : contact.role === 'police' ? theme.safe : theme.text;
  const toneSoft =
    contact.role === 'primary' ? theme.dangerSoft : contact.role === 'police' ? theme.safeSoft : theme.surfaceSunken;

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
        <View style={styles.nameRow}>
          <ThemedText type="smallBold" numberOfLines={1} style={styles.name}>
            {contact.name}
          </ThemedText>
          <View style={[styles.badge, { backgroundColor: toneSoft }]}>
            <ThemedText type="caption" style={{ color: tone, fontWeight: '700', fontSize: 11 }}>
              {t(`contacts.role.${contact.role}`)}
            </ThemedText>
          </View>
        </View>
        <ThemedText type="caption" themeColor="textSecondary" numberOfLines={1}>
          {contact.phone || contact.email || t('contacts.noNumber')}
        </ThemedText>
      </View>
      {contact.phone ? (
        <Pressable
          onPress={() => Linking.openURL(`tel:${contact.phone}`)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t('contacts.callName', { name: contact.name })}
          style={[styles.action, { backgroundColor: theme.surfaceSunken }]}>
          <Ionicons name="call" size={16} color={theme.text} />
        </Pressable>
      ) : null}
      <Pressable
        onPress={onRemove}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={t('contacts.removeName', { name: contact.name })}
        style={styles.action}>
        <Ionicons name="trash-outline" size={18} color={theme.textTertiary} />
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
  avatar: { width: 42, height: 42, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center' },
  info: { flex: 1, minWidth: 0, gap: 2 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  name: { flexShrink: 1 },
  badge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: Radius.pill },
  action: { width: 34, height: 34, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center' },
});
