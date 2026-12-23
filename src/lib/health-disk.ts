import { File, Paths } from 'expo-file-system';

import type { HealthDisk } from '@/lib/health-cache';

/** In the cache folder: private to the app and left out of phone backups. */
const file = () => new File(Paths.cache, 'health-v1.json');

export const healthDisk: HealthDisk | null = {
  read: () => (file().exists ? file().textSync() : null),
  write: (text) => file().write(text),
  remove: () => {
    if (file().exists) file().delete();
  },
};
