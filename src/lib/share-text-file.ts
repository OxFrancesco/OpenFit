import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

export type TextFileKind = 'markdown' | 'json';
const TYPES = {
  markdown: { mimeType: 'text/markdown', UTI: 'net.daringfireball.markdown' },
  json: { mimeType: 'application/json', UTI: 'public.json' },
} as const;

/** Writes the text to a temporary file and opens the system share sheet. */
export async function shareTextFile(text: string, filename: string, kind: TextFileKind) {
  if (!await Sharing.isAvailableAsync()) throw new Error('File sharing is unavailable on this device.');
  const directory = new Directory(Paths.cache, 'openfit-exports');
  directory.create({ idempotent: true });
  for (const entry of directory.list()) {
    if (entry instanceof File && entry.modificationTime !== null && entry.modificationTime < Date.now() - 86_400_000) entry.delete();
  }
  const file = new File(directory, filename);
  try {
    file.create({ overwrite: true });
    file.write(text);
    await Sharing.shareAsync(file.uri, { ...TYPES[kind], dialogTitle: 'Export OpenFit data' });
  } catch (error) {
    if (file.exists) file.delete();
    throw error;
  }
}
