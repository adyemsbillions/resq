import { newId, readJSON, writeJSON } from '@/lib/storage';
import { EmergencyContact } from '@/types';

export async function listContacts(): Promise<EmergencyContact[]> {
  const contacts = await readJSON<EmergencyContact[]>('contacts', []);
  return [...contacts].sort((a, b) => {
    if (a.role !== b.role) {
      const order = { primary: 0, contact: 1, police: 2 } as const;
      return order[a.role] - order[b.role];
    }
    return a.createdAt - b.createdAt;
  });
}

export async function addContact(input: Omit<EmergencyContact, 'id' | 'createdAt'>): Promise<EmergencyContact> {
  const contacts = await readJSON<EmergencyContact[]>('contacts', []);
  const contact: EmergencyContact = { ...input, id: newId('contact'), createdAt: Date.now() };
  await writeJSON('contacts', [...contacts, contact]);
  return contact;
}

export async function updateContact(id: string, patch: Partial<EmergencyContact>): Promise<void> {
  const contacts = await readJSON<EmergencyContact[]>('contacts', []);
  await writeJSON(
    'contacts',
    contacts.map((c) => (c.id === id ? { ...c, ...patch } : c)),
  );
}

export async function removeContact(id: string): Promise<void> {
  const contacts = await readJSON<EmergencyContact[]>('contacts', []);
  await writeJSON('contacts', contacts.filter((c) => c.id !== id));
}

/** Contacts that should receive a silent SOS alert (everyone except police, who get formal reports instead). */
export function alertRecipients(contacts: EmergencyContact[]): EmergencyContact[] {
  return contacts.filter((c) => c.role !== 'police');
}
