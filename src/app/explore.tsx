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

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <ScrollView
          style={styles.scrollFlex}
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}>
          <ThemedText type="title">Contacts</ThemedText>
          <ThemedText themeColor="textSecondary">
            Everyone below (except Police) receives your SOS alert. Police contacts only get formal reports
            you send from an incident in History.
          </ThemedText>

          <SectionCard title="Add a contact">
            <TextInput
              placeholder="Full name"
              placeholderTextColor={theme.textSecondary}
              value={name}
              onChangeText={setName}
              style={[styles.input, { color: theme.text, borderColor: theme.border }]}
            />
            <TextInput
              placeholder="Phone number"
              placeholderTextColor={theme.textSecondary}
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              style={[styles.input, { color: theme.text, borderColor: theme.border }]}
            />
            <TextInput
              placeholder="Email (optional, required for police reports)"
              placeholderTextColor={theme.textSecondary}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              style={[styles.input, { color: theme.text, borderColor: theme.border }]}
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
                        opacity: pressed ? 0.8 : 1,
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
            <PrimaryButton label="Add contact" variant="safe" disabled={!canSave} loading={saving} onPress={handleAdd} />
          </SectionCard>

          <SectionCard title={`Saved (${contacts.length})`}>
            {contacts.length === 0 ? (
              <ThemedText type="small" themeColor="textSecondary">
                No contacts yet. Add your first one above.
              </ThemedText>
            ) : (
              contacts.map((c) => <ContactRow key={c.id} contact={c} onRemove={() => handleRemove(c.id, c.name)} />)
            )}
          </SectionCard>
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: { flex: 1, alignItems: 'center' },
  // See the same field in index.tsx: the ScrollView's outer `style` must be
  // bounded, or a parent with alignItems:'center' lets it size off its own
  // unwrapped content and push text past the screen edge instead of wrapping.
  scrollFlex: { flex: 1, width: '100%' },
  scroll: {
    width: '100%',
    maxWidth: MaxContentWidth,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: BottomTabInset + Spacing.four,
    gap: Spacing.four,
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.medium,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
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
    overflow: 'hidden',
  },
});
