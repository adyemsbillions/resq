import * as FileSystem from 'expo-file-system';

const RECORDINGS_DIR = `${FileSystem.documentDirectory}resq-recordings/`;

export async function ensureRecordingsDir(): Promise<void> {
  const info = await FileSystem.getInfoAsync(RECORDINGS_DIR);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(RECORDINGS_DIR, { intermediates: true });
  }
}

/** Copies a recorder's (often cache-directory, ephemeral) output into durable app storage. */
export async function persistRecording(cacheUri: string, incidentId: string): Promise<string> {
  await ensureRecordingsDir();
  const extension = cacheUri.split('.').pop() || 'm4a';
  const destination = `${RECORDINGS_DIR}${incidentId}.${extension}`;
  await FileSystem.copyAsync({ from: cacheUri, to: destination });
  return destination;
}

export async function deleteRecording(uri: string): Promise<void> {
  try {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch (error) {
    console.warn('[recording] failed to delete', error);
  }
}
