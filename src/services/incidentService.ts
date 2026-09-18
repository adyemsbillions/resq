import { newId, readJSON, writeJSON } from '@/lib/storage';
import { Incident } from '@/types';

export async function listIncidents(): Promise<Incident[]> {
  const incidents = await readJSON<Incident[]>('incidents', []);
  return [...incidents].sort((a, b) => b.createdAt - a.createdAt);
}

export async function createIncident(input: Omit<Incident, 'id' | 'createdAt'>): Promise<Incident> {
  const incidents = await readJSON<Incident[]>('incidents', []);
  const incident: Incident = { ...input, id: newId('incident'), createdAt: Date.now() };
  await writeJSON('incidents', [incident, ...incidents]);
  return incident;
}

export async function updateIncident(id: string, patch: Partial<Incident>): Promise<void> {
  const incidents = await readJSON<Incident[]>('incidents', []);
  await writeJSON(
    'incidents',
    incidents.map((i) => (i.id === id ? { ...i, ...patch } : i)),
  );
}

export async function removeIncident(id: string): Promise<void> {
  const incidents = await readJSON<Incident[]>('incidents', []);
  await writeJSON('incidents', incidents.filter((i) => i.id !== id));
}
