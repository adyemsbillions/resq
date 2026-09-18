import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, StyleSheet, View, ViewStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Variant = 'safe' | 'danger' | 'neutral' | 'outline';

interface Props {
  label: string;
  onPress: () => void;
  variant?: Variant;
  disabled?: boolean;
  loading?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
  style?: ViewStyle;
}

export function PrimaryButton({ label, onPress, variant = 'neutral', disabled, loading, icon, style }: Props) {
  const theme = useTheme();

  const backgrounds: Record<Variant, string> = {
    safe: theme.safe,
    danger: theme.danger,
    neutral: theme.text,
    outline: 'transparent',
  };
  const textColors: Record<Variant, string> = {
    safe: theme.onSafe,
    danger: theme.onDanger,
    neutral: theme.background,
    outline: theme.text,
  };

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.base,
        {
          backgroundColor: backgrounds[variant],
          borderColor: variant === 'outline' ? theme.border : 'transparent',
          borderWidth: variant === 'outline' ? 1.5 : 0,
          opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
        },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={textColors[variant]} />
      ) : (
        <View style={styles.content}>
          <ThemedText
            type="smallBold"
            numberOfLines={1}
            style={{ color: textColors[variant], flexShrink: 1 }}>
            {label}
          </ThemedText>
          {icon ? <Ionicons name={icon} size={18} color={textColors[variant]} /> : null}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.four,
    borderRadius: Radius.medium,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    maxWidth: '100%',
  },
});
