import { Ionicons } from '@expo/vector-icons';
import { Children, isValidElement, type ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Shadows, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Tone = 'neutral' | 'safe' | 'danger' | 'warning';

/**
 * A titled group of rows on one card — the settings-list pattern people know
 * from their phone's own Settings app. Dividers are drawn between rows only.
 */
export function Group({ label, footer, children }: { label?: string; footer?: string; children: ReactNode }) {
  const theme = useTheme();
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={styles.group}>
      {label ? (
        <ThemedText type="label" themeColor="textTertiary" style={styles.groupLabel}>
          {label}
        </ThemedText>
      ) : null}
      <View style={[styles.card, Shadows.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        {rows.map((row, i) => (
          <View key={row.key ?? i}>
            {i > 0 ? <View style={[styles.divider, { backgroundColor: theme.hairline }]} /> : null}
            {row}
          </View>
        ))}
      </View>
      {footer ? (
        <ThemedText type="caption" themeColor="textTertiary" style={styles.groupFooter}>
          {footer}
        </ThemedText>
      ) : null}
    </View>
  );
}

/**
 * One row: tinted icon, title + optional subtitle, and one trailing accessory —
 * a switch, a value, or a chevron when it navigates.
 */
export function ListRow({
  icon,
  tone = 'neutral',
  title,
  subtitle,
  value,
  switchValue,
  onSwitch,
  onPress,
  chevron,
  destructive,
  disabled,
  children,
}: {
  icon?: keyof typeof Ionicons.glyphMap;
  tone?: Tone;
  title: string;
  subtitle?: string;
  value?: string;
  switchValue?: boolean;
  onSwitch?: (value: boolean) => void;
  onPress?: () => void;
  chevron?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  /** Extra content under the text (e.g. a field), full width. */
  children?: ReactNode;
}) {
  const theme = useTheme();
  const toneColor = {
    neutral: theme.text,
    safe: theme.safe,
    danger: theme.danger,
    warning: theme.warning,
  }[tone];
  const toneSoft = {
    neutral: theme.surfaceSunken,
    safe: theme.safeSoft,
    danger: theme.dangerSoft,
    warning: theme.warningSoft,
  }[tone];

  const hasSwitch = onSwitch !== undefined;
  const pressHandler = hasSwitch ? () => onSwitch?.(!switchValue) : onPress;

  return (
    <Pressable
      onPress={pressHandler}
      disabled={disabled || !pressHandler}
      accessibilityRole={hasSwitch ? 'switch' : onPress ? 'button' : undefined}
      accessibilityState={hasSwitch ? { checked: !!switchValue, disabled } : { disabled }}
      style={({ pressed }) => [
        styles.row,
        { opacity: disabled ? 0.45 : 1, backgroundColor: pressed && pressHandler ? theme.surfaceSunken : 'transparent' },
      ]}>
      <View style={styles.rowMain}>
        {icon ? (
          <View style={[styles.icon, { backgroundColor: toneSoft }]}>
            <Ionicons name={icon} size={18} color={toneColor} />
          </View>
        ) : null}
        <View style={styles.text}>
          <ThemedText type="smallBold" style={destructive ? { color: theme.danger } : undefined}>
            {title}
          </ThemedText>
          {subtitle ? (
            <ThemedText type="caption" themeColor="textSecondary" style={styles.subtitle}>
              {subtitle}
            </ThemedText>
          ) : null}
        </View>
        {value ? (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1} style={styles.value}>
            {value}
          </ThemedText>
        ) : null}
        {hasSwitch ? (
          <Switch
            value={!!switchValue}
            onValueChange={onSwitch}
            disabled={disabled}
            trackColor={{ true: theme.safe, false: theme.backgroundSelected }}
            thumbColor="#FFFFFF"
          />
        ) : null}
        {chevron ? <Ionicons name="chevron-forward" size={18} color={theme.textTertiary} /> : null}
      </View>
      {children ? <View style={styles.extra}>{children}</View> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  group: { gap: Spacing.two },
  groupLabel: { paddingHorizontal: Spacing.two },
  groupFooter: { paddingHorizontal: Spacing.two, lineHeight: 17 },
  card: {
    borderRadius: Radius.large,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: Spacing.three + 36 + Spacing.three },
  row: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.three - 2, gap: Spacing.three },
  rowMain: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  icon: {
    width: 36,
    height: 36,
    borderRadius: Radius.medium - 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1, minWidth: 0, gap: 2 },
  subtitle: { lineHeight: 17 },
  value: { maxWidth: '40%' },
  extra: { gap: Spacing.two },
});
