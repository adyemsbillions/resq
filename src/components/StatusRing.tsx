import * as Haptics from 'expo-haptics';
import { useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const HOLD_MS = 1400;
const MAX_SIZE = 208;
const MIN_SIZE = 152;

interface Props {
  onTrigger: () => void;
  busy?: boolean;
}

/**
 * The big SOS control. Requires a sustained press (not a tap) so it can't
 * fire from an accidental pocket touch — the fill ring closes over ~1.4s and
 * only then does it actually send the alert. Sized off the window width
 * (clamped) rather than a fixed pixel value, so it never overflows a narrow
 * phone or a split-screen/foldable layout.
 */
export function StatusRing({ onTrigger, busy }: Props) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const SIZE = Math.round(Math.min(MAX_SIZE, Math.max(MIN_SIZE, width * 0.56)));
  const progress = useRef(new Animated.Value(0)).current;
  const [holding, setHolding] = useState(false);
  const animRef = useRef<Animated.CompositeAnimation | null>(null);
  const firedRef = useRef(false);

  const startHold = () => {
    if (busy) return;
    firedRef.current = false;
    setHolding(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    animRef.current = Animated.timing(progress, {
      toValue: 1,
      duration: HOLD_MS,
      useNativeDriver: true,
    });
    animRef.current.start(({ finished }) => {
      if (finished && !firedRef.current) {
        firedRef.current = true;
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        onTrigger();
      }
    });
  };

  const cancelHold = () => {
    setHolding(false);
    animRef.current?.stop();
    Animated.timing(progress, { toValue: 0, duration: 200, useNativeDriver: true }).start();
  };

  const fillScale = progress.interpolate({ inputRange: [0, 1], outputRange: [0.15, 1] });

  return (
    <Pressable
      onPressIn={startHold}
      onPressOut={cancelHold}
      accessibilityRole="button"
      accessibilityLabel="Hold to send an SOS alert"
      style={[
        styles.outer,
        {
          width: SIZE,
          height: SIZE,
          borderRadius: SIZE / 2,
          borderColor: theme.danger,
          backgroundColor: theme.dangerSoft,
        },
      ]}>
      <Animated.View
        style={[
          styles.fill,
          {
            width: SIZE,
            height: SIZE,
            borderRadius: SIZE / 2,
            backgroundColor: theme.danger,
            transform: [{ scale: fillScale }],
          },
        ]}
      />
      <View style={styles.label}>
        <ThemedText
          type="title"
          numberOfLines={1}
          style={[styles.sos, { color: holding ? theme.onDanger : theme.danger }]}>
          SOS
        </ThemedText>
        <ThemedText
          type="small"
          numberOfLines={1}
          style={{ color: holding ? theme.onDanger : theme.danger, textAlign: 'center' }}>
          {busy ? 'Sending…' : holding ? 'Keep holding…' : 'Hold to send'}
        </ThemedText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  outer: {
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  fill: {
    position: 'absolute',
  },
  label: {
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: Spacing.two,
  },
  sos: {
    fontSize: 40,
    lineHeight: 44,
    letterSpacing: 2,
  },
});
