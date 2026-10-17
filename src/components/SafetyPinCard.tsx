import { useState } from 'react';

import { PrimaryButton } from '@/components/PrimaryButton';
import { ThemedText } from '@/components/themed-text';
import { TextField } from '@/components/ui/TextField';
import { useResQ } from '@/context/ResQProvider';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';

/**
 * Safety PIN (ends an SOS, unlocks disguise mode) and duress PIN (looks like
 * it ends an SOS, but keeps it going and warns the contacts). Rendered inside
 * a sheet from Settings.
 */
export function SafetyPinForm({ onSaved }: { onSaved?: () => void }) {
  const theme = useTheme();
  const t = useT();
  const { settings, saveSettings } = useResQ();
  const [safetyPin, setSafetyPin] = useState('');
  const [duressPin, setDuressPin] = useState('');
  const [error, setError] = useState<string | null>(null);

  const digits = (v: string) => v.replace(/\D/g, '');

  const save = async () => {
    const safe = safetyPin || settings.safetyPin || '';
    const duress = duressPin || settings.duressPin || '';
    if (safetyPin && safetyPin.length < 4) return setError(t('pin.errShortSafety'));
    if (duressPin && duressPin.length < 4) return setError(t('pin.errShortDuress'));
    if (duress && !safe) return setError(t('pin.errDuressFirst'));
    if (duress && duress === safe) return setError(t('pin.errSame'));
    await saveSettings({ safetyPin: safe || undefined, duressPin: duress || undefined });
    setSafetyPin('');
    setDuressPin('');
    setError(null);
    onSaved?.();
  };

  const pinProps = {
    keyboardType: 'number-pad' as const,
    secureTextEntry: true,
    maxLength: 8,
    style: { letterSpacing: 6, fontSize: 18 },
  };

  return (
    <>
      <TextField
        label={settings.safetyPin ? t('pin.safetyChange') : t('pin.safety')}
        hint={t('pin.safetyHint')}
        placeholder={t('pin.digits')}
        value={safetyPin}
        onChangeText={(v) => {
          setSafetyPin(digits(v));
          setError(null);
        }}
        {...pinProps}
      />
      <TextField
        label={settings.duressPin ? t('pin.duressChange') : t('pin.duress')}
        hint={t('pin.duressHint')}
        placeholder={t('pin.digits')}
        value={duressPin}
        onChangeText={(v) => {
          setDuressPin(digits(v));
          setError(null);
        }}
        {...pinProps}
      />
      {error ? (
        <ThemedText type="small" style={{ color: theme.danger }}>
          {error}
        </ThemedText>
      ) : null}
      <PrimaryButton label={t('pin.save')} variant="safe" icon="checkmark" onPress={save} />
    </>
  );
}
