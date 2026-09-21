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

/**
 * Wipes the local incident log.
 *
 * Incidents live in AsyncStorage, so they survive app updates — which means
 * entries written by an older build stay on screen describing behaviour the
 * app no longer has, and read as current failures. This is the way out.
 */
export async function clearIncidents(): Promise<void> {
  await writeJSON('incidents', []);
}
