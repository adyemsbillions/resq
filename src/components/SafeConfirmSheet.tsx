import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { PrimaryButton } from '@/components/PrimaryButton';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useResQ } from '@/context/ResQProvider';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';

/**
 * "I'm safe" — ends an active SOS.
 *
 * Deliberately gives the same outcome for the real safety PIN and the duress
 * PIN: someone forcing the person to cancel must not be able to tell from the
 * screen that the alert is secretly still running. Only a wrong PIN shows
 * anything different.
 */
export function SafeConfirmSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const theme = useTheme();
  const t = useT();
  const { settings, confirmSafe } = useResQ();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const needsPin = !!settings.safetyPin;

  const close = () => {
    setPin('');
    setError(null);
    onClose();
  };

  const submit = async () => {
    setBusy(true);
    try {
      const result = await confirmSafe(pin);
      if (result === 'wrong-pin') {
        setError(t('safe.wrongPin'));
        setPin('');
        return;
      }
      close();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close}>
        <Pressable style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View style={[styles.icon, { backgroundColor: theme.safeSoft }]}>
            <Ionicons name="shield-checkmark" size={22} color={theme.safe} />
          </View>
          <ThemedText type="subtitle">{t('safe.title')}</ThemedText>
          <ThemedText type="caption" themeColor="textSecondary" style={styles.center}>
            {needsPin
              ? t('safe.bodyPin')
              : t('safe.bodyNoPin')}
          </ThemedText>

          {needsPin ? (
            <TextInput
              value={pin}
              onChangeText={(v) => {
                setPin(v.replace(/\D/g, ''));
                setError(null);
              }}
              placeholder={t('pin.safety')}
              placeholderTextColor={theme.textSecondary}
              keyboardType="number-pad"
              secureTextEntry
              maxLength={8}
              autoFocus
              style={[styles.input, { color: theme.text, borderColor: error ? theme.danger : theme.border }]}
            />
          ) : null}
          {error ? (
            <ThemedText type="caption" style={{ color: theme.danger }}>
              {error}
            </ThemedText>
          ) : null}

          <PrimaryButton
            label={t('safe.confirm')}
            variant="safe"
            icon="checkmark"
            loading={busy}
            disabled={needsPin && pin.length < 4}
            onPress={submit}
            style={styles.button}
          />
          <PrimaryButton label={t('safe.keepOn')} variant="outline" onPress={close} style={styles.button} />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    padding: Spacing.four,
  },
  card: {
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.four,
    borderRadius: Radius.large,
    borderWidth: StyleSheet.hairlineWidth,
  },
  icon: {
    width: 48,
    height: 48,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.one,
  },
  center: { textAlign: 'center' },
  input: {
    alignSelf: 'stretch',
    borderWidth: 1,
    borderRadius: Radius.medium,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
    fontSize: 20,
    letterSpacing: 6,
    textAlign: 'center',
    marginTop: Spacing.one,
  },
  button: { alignSelf: 'stretch' },
});
