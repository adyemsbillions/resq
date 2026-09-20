import { Directory, File, Paths } from 'expo-file-system';

/**
 * Durable storage for incident recordings.
 *
 * This file used to use the legacy expo-file-system API — FileSystem.documentDirectory,
 * getInfoAsync, copyAsync. None of those exist on the main export any more (SDK 54+
 * moved them to `expo-file-system/legacy` and replaced them with the File/Directory
 * classes used below). The result was that `documentDirectory` read back as undefined
 * and the first call threw, so EVERY recording failed at the save step: audio was
 * captured fine, then thrown away, and the incident was logged as
 * "Failed — logged locally". That's the bug this rewrite fixes.
 */

const RECORDINGS_DIR_NAME = 'resq-recordings';

function recordingsDir(): Directory {
  return new Directory(Paths.document, RECORDINGS_DIR_NAME);
}

/** Creates the recordings folder if it isn't there yet. Safe to call repeatedly. */
export function ensureRecordingsDir(): Directory {
  const dir = recordingsDir();
  dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/**
 * Copies the recorder's output (which lives in the cache directory, and can be
 * cleared by the OS at any time) into app storage that survives.
 */
export async function persistRecording(cacheUri: string, incidentId: string): Promise<string> {
  const dir = ensureRecordingsDir();

  const source = new File(cacheUri);
  if (!source.exists) {
    throw new Error(`Recording file was not found at ${cacheUri}`);
  }

  // File.extension includes the leading dot, e.g. ".m4a".
  const extension = source.extension || '.m4a';
  const destination = new File(dir, `${incidentId}${extension}`);

  await source.copy(destination, { overwrite: true });
  return destination.uri;
}

/** Lists everything currently saved, newest-first is left to the caller. */
export function listSavedRecordings(): File[] {
  try {
    const dir = recordingsDir();
    if (!dir.exists) return [];
    return dir.list().filter((entry): entry is File => entry instanceof File);
  } catch (error) {
    console.warn('[recording] failed to list saved recordings', error);
    return [];
  }
}

export function deleteRecording(uri: string): void {
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch (error) {
    console.warn('[recording] failed to delete', error);
  }
}
