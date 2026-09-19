import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Shadows, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { EmergencyContact } from '@/types';

const ROLE_LABEL: Record<EmergencyContact['role'], string> = {
  primary: 'Primary contact',
  contact: 'Emergency contact',
  police: 'Police / authority',
};

export function ContactRow({ contact, onRemove }: { contact: EmergencyContact; onRemove: () => void }) {
  const theme = useTheme();
  const accent = contact.role === 'police' ? theme.text : theme.safe;

  return (
    <View style={[styles.row, { borderColor: theme.border }]}>
      <View style={[styles.avatar, { backgroundColor: theme.backgroundSelected }]}>
        <Ionicons
          name={contact.role === 'police' ? 'shield-checkmark' : 'person'}
          size={18}
          color={accent}
        />
      </View>
      <View style={styles.info}>
        <ThemedText type="smallBold" numberOfLines={1} ellipsizeMode="tail">
          {contact.name}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1} ellipsizeMode="tail">
          {ROLE_LABEL[contact.role]} · {contact.phone}
        </ThemedText>
      </View>
      <Pressable onPress={onRemove} hitSlop={12} style={styles.remove}>
        <Ionicons name="trash-outline" size={18} color={theme.danger} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  avatar: {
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
  remove: {
    padding: Spacing.one,
  },
});
