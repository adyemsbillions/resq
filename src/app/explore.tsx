import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { ContactRow } from '@/components/ContactRow';
import { PrimaryButton } from '@/components/PrimaryButton';
import { ThemedText } from '@/components/themed-text';
import { Screen } from '@/components/ui/Screen';
import { Segmented } from '@/components/ui/Segmented';
import { Sheet } from '@/components/ui/Sheet';
import { TextField } from '@/components/ui/TextField';
import { Radius, Shadows, Spacing } from '@/constants/theme';
import { useResQ } from '@/context/ResQProvider';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';
import { addContact, removeContact } from '@/services/contactsService';
import { ContactRole } from '@/types';

export default function ContactsScreen() {
  const theme = useTheme();
  const t = useT();
  const { contacts, refreshContacts } = useResQ();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<ContactRole>('contact');
  const [saving, setSaving] = useState(false);

  const canSave =
    name.trim().length > 0 && (phone.trim().length > 0 || (role === 'police' && email.trim().length > 0));

  const closeSheet = () => {
    setAdding(false);
    setName('');
    setPhone('');
    setEmail('');
    setRole('contact');
  };

  const handleAdd = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      await addContact({ name: name.trim(), phone: phone.trim(), email: email.trim() || undefined, role });
      await refreshContacts();
      closeSheet();
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = (id: string, contactName: string) => {
    Alert.alert(t('contacts.removeTitle'), t('contacts.removeBody', { name: contactName }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('contacts.remove'),
        style: 'destructive',
        onPress: async () => {
          await removeContact(id);
          await refreshContacts();
        },
      },
    ]);
  };

  const alerted = contacts.filter((c) => c.role !== 'police').length;

  return (
    <Screen
      title={t('contacts.title')}
      subtitle={t('contacts.subtitle')}
      right={
        <Pressable
          onPress={() => setAdding(true)}
          accessibilityRole="button"
          accessibilityLabel={t('contacts.add')}
          style={({ pressed }) => [styles.addBtn, { backgroundColor: theme.text, opacity: pressed ? 0.8 : 1 }]}>
          <Ionicons name="add" size={22} color={theme.background} />
        </Pressable>
      }
      overlay={
        <Sheet visible={adding} onClose={closeSheet} title={t('contacts.addTitle')} subtitle={t('contacts.addSubtitle')}>
          <TextField label={t('contacts.name')} value={name} onChangeText={setName} placeholder={t('contacts.namePh')} autoFocus />
          <TextField
            label={t('contacts.phone')}
            value={phone}
            onChangeText={setPhone}
            placeholder="0803 123 4567"
            keyboardType="phone-pad"
          />
          <View style={styles.field}>
            <ThemedText type="caption" themeColor="textSecondary" style={styles.bold}>
              {t('contacts.role')}
            </ThemedText>
            <Segmented
              value={role}
              onChange={setRole}
              options={[
                { key: 'primary', label: t('contacts.role.primary') },
                { key: 'contact', label: t('contacts.role.contact') },
                { key: 'police', label: t('contacts.role.police') },
              ]}
            />
            <ThemedText type="caption" themeColor="textTertiary">
              {t(`contacts.roleHint.${role}`)}
            </ThemedText>
          </View>
          {role === 'police' ? (
            <TextField
              label={t('contacts.email')}
              value={email}
              onChangeText={setEmail}
              placeholder="reports@police.gov.ng"
              autoCapitalize="none"
              keyboardType="email-address"
            />
          ) : null}
          <PrimaryButton
            label={t('contacts.save')}
            variant="safe"
            icon="checkmark"
            disabled={!canSave}
            loading={saving}
            onPress={handleAdd}
          />
        </Sheet>
      }>
      {contacts.length === 0 ? (
        <View style={[styles.empty, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View style={[styles.emptyIcon, { backgroundColor: theme.warningSoft }]}>
            <Ionicons name="people-outline" size={26} color={theme.warning} />
          </View>
          <ThemedText type="heading">{t('contacts.emptyTitle')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
            {t('contacts.emptyBody')}
          </ThemedText>
          <PrimaryButton label={t('contacts.add')} variant="neutral" icon="add" onPress={() => setAdding(true)} />
        </View>
      ) : (
        <>
          <View style={[styles.summary, { backgroundColor: alerted > 0 ? theme.safeSoft : theme.warningSoft }]}>
            <Ionicons
              name={alerted > 0 ? 'checkmark-circle' : 'alert-circle'}
              size={18}
              color={alerted > 0 ? theme.safe : theme.warning}
            />
            <ThemedText type="small" style={{ color: alerted > 0 ? theme.safe : theme.warning, flex: 1, fontWeight: '600' }}>
              {alerted > 0 ? t('contacts.summary', { count: alerted }) : t('contacts.summaryNone')}
            </ThemedText>
          </View>
          <View style={[styles.list, Shadows.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            {contacts.map((c) => (
              <ContactRow key={c.id} contact={c} onRemove={() => handleRemove(c.id, c.name)} />
            ))}
          </View>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  addBtn: { width: 44, height: 44, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center' },
  field: { gap: 6 },
  bold: { fontWeight: '700' },
  center: { textAlign: 'center' },
  empty: {
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.four,
    borderRadius: Radius.large,
    borderWidth: StyleSheet.hairlineWidth,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.one,
  },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Radius.medium,
  },
  list: { borderRadius: Radius.large, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: Spacing.three },
});
