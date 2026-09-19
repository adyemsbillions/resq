import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, StyleSheet, View, ViewStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Shadows, Spacing } from '@/constants/theme';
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

  // Filled variants (safe/danger/neutral) get real elevation and a slight
  // press-in scale, like a physical button being depressed, instead of just
  // dimming the opacity — outline stays flat since it has no fill to lift.
  const elevated = variant !== 'outline';

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.base,
        elevated && (pressed ? Shadows.buttonPressed : Shadows.button),
        {
          backgroundColor: backgrounds[variant],
          borderColor: variant === 'outline' ? theme.border : 'transparent',
          borderWidth: variant === 'outline' ? 1.5 : 0,
          opacity: disabled ? 0.5 : 1,
          transform: [{ scale: pressed && !disabled ? 0.97 : 1 }],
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
