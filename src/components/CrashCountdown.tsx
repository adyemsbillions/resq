import { Ionicons } from '@expo/vector-icons';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useResQ } from '@/context/ResQProvider';
import { useT } from '@/i18n';

/**
 * Full-screen "Are you OK?" after a suspected crash. Deliberately loud and
 * simple: one huge "I'm OK" button, the seconds left, and a way to send the
 * SOS straight away. Shown above everything, including disguise mode.
 */
export function CrashCountdown() {
  const t = useT();
  const { crashCountdown, cancelCrashCountdown, triggerSOS } = useResQ();
  const visible = crashCountdown !== null;

  return (
    <Modal visible={visible} animationType="fade" statusBarTranslucent onRequestClose={cancelCrashCountdown}>
      <View style={styles.bg}>
        <SafeAreaView style={styles.safe}>
          <View style={styles.top}>
            <Ionicons name="car" size={40} color="#FFFFFF" />
            <ThemedText type="title" style={styles.white}>
              {t('crash.title')}
            </ThemedText>
            <ThemedText style={[styles.white, styles.center, styles.dim]}>{t('crash.body')}</ThemedText>
          </View>

          <View style={styles.counter}>
            <ThemedText style={styles.seconds}>{crashCountdown ?? ''}</ThemedText>
            <ThemedText type="small" style={[styles.white, styles.dim]}>
              {t('crash.secondsLeft')}
            </ThemedText>
          </View>

          <View style={styles.actions}>
            <Pressable
              onPress={cancelCrashCountdown}
              accessibilityRole="button"
              style={({ pressed }) => [styles.okBtn, { opacity: pressed ? 0.85 : 1 }]}>
              <Ionicons name="checkmark-circle" size={28} color="#0B7A3C" />
              <ThemedText type="subtitle" style={{ color: '#0B7A3C' }}>
                {t('crash.imOk')}
              </ThemedText>
            </Pressable>
            <Pressable
              onPress={() => {
                cancelCrashCountdown();
                void triggerSOS('crash', t('crash.note'));
              }}
              accessibilityRole="button"
              style={({ pressed }) => [styles.sosBtn, { opacity: pressed ? 0.8 : 1 }]}>
              <ThemedText type="smallBold" style={styles.white}>
                {t('crash.sendNow')}
              </ThemedText>
            </Pressable>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  bg: { flex: 1, backgroundColor: '#C8102E' },
  safe: { flex: 1, justifyContent: 'space-between', padding: Spacing.four },
  top: { alignItems: 'center', gap: Spacing.two, marginTop: Spacing.five },
  white: { color: '#FFFFFF' },
  dim: { opacity: 0.85 },
  center: { textAlign: 'center' },
  counter: { alignItems: 'center' },
  seconds: { color: '#FFFFFF', fontSize: 120, lineHeight: 132, fontWeight: '800' },
  actions: { gap: Spacing.three, marginBottom: Spacing.three },
  okBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    backgroundColor: '#FFFFFF',
    paddingVertical: Spacing.four,
    borderRadius: Radius.xlarge,
  },
  sosBtn: {
    alignItems: 'center',
    paddingVertical: Spacing.three,
    borderRadius: Radius.xlarge,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.7)',
  },
});
