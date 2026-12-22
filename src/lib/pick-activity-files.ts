import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';

import { MAX_IMPORT_BYTES } from '@/lib/activity-files';

/** Lets the user choose workout files. Returns null when they cancel. */
export async function pickActivityFiles() {
  // Phones have no registered type for FIT, TCX or GPX, so filtering would hide them.
  const result = await DocumentPicker.getDocumentAsync({ type: '*/*', multiple: true, copyToCacheDirectory: true, base64: false });
  if (result.canceled) return null;
  if (result.assets.reduce((total, asset) => total + (asset.size ?? 0), 0) > MAX_IMPORT_BYTES)
    throw new Error('These files are larger than 100 MB together. Choose fewer files.');
  return Promise.all(
    result.assets.map(async (asset) => {
      const bytes =
        Platform.OS === 'web' && asset.file ? new Uint8Array(await asset.file.arrayBuffer()) : await new File(asset.uri).bytes();
      return { name: asset.name, bytes };
    })
  );
}
