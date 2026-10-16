import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ContactRow } from '@/components/ContactRow';
import { PrimaryButton } from '@/components/PrimaryButton';
import { SectionCard } from '@/components/SectionCard';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { useResQ } from '@/context/ResQProvider';
import { useTheme } from '@/hooks/use-theme';
import { addContact, removeContact } from '@/services/contactsService';
import { ContactRole } from '@/types';

const ROLES: { key: ContactRole; label: string }[] = [
  { key: 'primary', label: 'Primary' },
  { key: 'contact', label: 'Contact' },
  { key: 'police', label: 'Police' },
];

export default function ContactsScreen() {
  const theme = useTheme();
  const { contacts, refreshContacts } = useResQ();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<ContactRole>('contact');
  const [saving, setSaving] = useState(false);

  const canSave = name.trim().length > 0 && (phone.trim().length > 0 || (role === 'police' && email.trim().length > 0));

  const handleAdd = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      await addContact({ name: name.trim(), phone: phone.trim(), email: email.trim() || undefined, role });
      setName('');
      setPhone('');
      setEmail('');
      setRole('contact');
      await refreshContacts();
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = (id: string, name: string) => {
    Alert.alert('Remove contact', `Remove ${name} from your emergency contacts?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          await removeContact(id);
          await refreshContacts();
        },
      },
    ]);
  };

  const inputStyle = [styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.surfaceSunken }];

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <ScrollView
          style={styles.scrollFlex}
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}>
          <View style={styles.headerBlock}>
            <ThemedText type="title">Contacts</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Everyone here except Police gets your SOS alert. Police receive formal reports you file from History.
            </ThemedText>
          </View>

          <SectionCard icon="person-add" title="Add a contact">
            <TextInput
              placeholder="Full name"
              placeholderTextColor={theme.textTertiary}
              value={name}
              onChangeText={setName}
              style={inputStyle}
            />
            <TextInput
              placeholder="Phone number"
              placeholderTextColor={theme.textTertiary}
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              style={inputStyle}
            />
            <TextInput
              placeholder="Email (optional, for police reports)"
              placeholderTextColor={theme.textTertiary}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              style={inputStyle}
            />
            <View style={styles.roleRow}>
              {ROLES.map((r) => {
                const active = role === r.key;
                return (
                  <Pressable
                    key={r.key}
                    onPress={() => setRole(r.key)}
                    style={({ pressed }) => [
                      styles.roleChip,
                      {
                        borderColor: active ? 'transparent' : theme.border,
                        backgroundColor: active ? theme.text : 'transparent',
                        opacity: pressed ? 0.75 : 1,
                      },
                    ]}>
                    {active ? <Ionicons name="checkmark" size={14} color={theme.background} /> : null}
                    <ThemedText type="smallBold" style={{ color: active ? theme.background : theme.text }}>
                      {r.label}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </View>
            <PrimaryButton label="Add contact" variant="safe" icon="checkmark" disabled={!canSave} loading={saving} onPress={handleAdd} />
          </SectionCard>

          {contacts.length === 0 ? (
            <SectionCard>
              <View style={styles.empty}>
                <View style={[styles.emptyIcon, { backgroundColor: theme.surfaceSunken }]}>
                  <Ionicons name="people-outline" size={24} color={theme.textSecondary} />
                </View>
                <ThemedText type="heading">No contacts yet</ThemedText>
                <ThemedText type="caption" themeColor="textSecondary" style={{ textAlign: 'center' }}>
                  Add at least one trusted person so RESQ has someone to alert.
                </ThemedText>
              </View>
            </SectionCard>
          ) : (
            <SectionCard flush title={`Saved · ${contacts.length}`}>
              <View style={styles.list}>
                {contacts.map((c) => (
                  <ContactRow key={c.id} contact={c} onRemove={() => handleRemove(c.id, c.name)} />
                ))}
              </View>
            </SectionCard>
          )}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: { flex: 1, alignItems: 'center' },
  scrollFlex: { flex: 1, width: '100%' },
  scroll: {
    width: '100%',
    maxWidth: MaxContentWidth,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: BottomTabInset + Spacing.four,
    gap: Spacing.three,
  },
  headerBlock: { gap: Spacing.one },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.medium,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
    fontSize: 16,
  },
  roleRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  roleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one + 2,
  },
  list: { paddingHorizontal: Spacing.four, paddingBottom: Spacing.two },
  empty: { alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.three },
  emptyIcon: {
    width: 52,
    height: 52,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.one,
  },
});
