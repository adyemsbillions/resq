import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View, ViewProps } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Shadows, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

interface Props extends ViewProps {
  title?: string;
  subtitle?: string;
  /** Optional leading icon shown in a tinted chip next to the title. */
  icon?: keyof typeof Ionicons.glyphMap;
  /** Tint for the icon chip. Defaults to the neutral surface. */
  iconColor?: string;
  iconBackground?: string;
  /** Flush removes the inner padding, for cards that host their own rows. */
  flush?: boolean;
}

export function SectionCard({
  title,
  subtitle,
  icon,
  iconColor,
  iconBackground,
  flush,
  style,
  children,
  ...rest
}: Props) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.card,
        Shadows.card,
        {
          backgroundColor: theme.surface,
          borderColor: theme.border,
          padding: flush ? 0 : Spacing.four,
          gap: flush ? 0 : Spacing.three,
        },
        style,
      ]}
      {...rest}>
      {title ? (
        <View style={[styles.headerRow, flush && styles.headerFlush]}>
          {icon ? (
            <View
              style={[
                styles.iconChip,
                { backgroundColor: iconBackground ?? theme.surfaceSunken },
              ]}>
              <Ionicons name={icon} size={18} color={iconColor ?? theme.text} />
            </View>
          ) : null}
          <View style={styles.headerText}>
            <ThemedText type="heading">{title}</ThemedText>
            {subtitle ? (
              <ThemedText type="caption" themeColor="textSecondary" style={styles.subtitle}>
                {subtitle}
              </ThemedText>
            ) : null}
          </View>
        </View>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: Radius.large,
    borderWidth: StyleSheet.hairlineWidth,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 2,
  },
  headerFlush: {
    padding: Spacing.four,
    paddingBottom: Spacing.two,
  },
  iconChip: {
    width: 36,
    height: 36,
    borderRadius: Radius.medium,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: { flex: 1, minWidth: 0, gap: 2 },
  subtitle: { lineHeight: 17 },
});
