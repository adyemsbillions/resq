import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Shadows, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';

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
  const t = useT();
  const { width } = useWindowDimensions();
  const SIZE = Math.round(Math.min(MAX_SIZE, Math.max(MIN_SIZE, width * 0.56)));
  const progress = useRef(new Animated.Value(0)).current;
  const [holding, setHolding] = useState(false);
  const animRef = useRef<Animated.CompositeAnimation | null>(null);
  const firedRef = useRef(false);

  // A slow, subtle idle "breathing" pulse — the one detail that turns this
  // from a static bordered circle into something that reads as alive and
  // waiting for you, the way a real safety control should. It stops the
  // instant you start holding, so it never fights the fill animation.
  const breathe = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (holding || busy) {
      breathe.stopAnimation();
      Animated.timing(breathe, { toValue: 0, duration: 200, useNativeDriver: true }).start();
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breathe, { toValue: 1, duration: 1800, useNativeDriver: true }),
        Animated.timing(breathe, { toValue: 0, duration: 1800, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [holding, busy, breathe]);
  const breatheScale = breathe.interpolate({ inputRange: [0, 1], outputRange: [1, 1.035] });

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
    <Animated.View
      style={[
        styles.shadowWrap,
        { borderRadius: SIZE / 2, shadowColor: theme.danger, transform: [{ scale: breatheScale }] },
        Shadows.raised,
      ]}>
      <Pressable
        onPressIn={startHold}
        onPressOut={cancelHold}
        accessibilityRole="button"
        accessibilityLabel={t('ring.a11y')}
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
          <Ionicons
            name="warning"
            size={SIZE * 0.24}
            color={holding ? theme.onDanger : theme.danger}
          />
          <ThemedText
            type="small"
            numberOfLines={1}
            style={{ color: holding ? theme.onDanger : theme.danger, textAlign: 'center' }}>
            {busy ? t('ring.sending') : holding ? t('ring.keepHolding') : t('ring.hold')}
          </ThemedText>
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // Separate from `outer` because overflow:'hidden' (needed to clip the fill
  // circle) would also clip the shadow if they were the same view.
  shadowWrap: {
    alignSelf: 'center',
  },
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
    gap: 8,
    paddingHorizontal: Spacing.two,
  },
});
