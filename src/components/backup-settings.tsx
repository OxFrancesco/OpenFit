import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { useState } from 'react';
import { Platform, View } from 'react-native';
import { Button } from 'react-native-paper';

import { ThemedText } from '@/components/themed-text';
import { createBackup, parseBackup, restoreBackup } from '@/lib/backup';
import { clearSnapshotCache } from '@/lib/health-cache';
import { shareTextFile } from '@/lib/share-text-file';
import { syncTrainingWidgets } from '@/lib/training-widget-sync';

const count = (value: number, one: string, many = `${one}s`) => (value ? `${value} ${value === 1 ? one : many}` : '');

export function BackupSettings() {
  const [busy, setBusy] = useState<'save' | 'restore' | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function run(kind: 'save' | 'restore', task: () => Promise<string | null>) {
    setBusy(kind);
    setMessage(null);
    try {
      setMessage(await task());
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  }

  const save = () =>
    run('save', async () => {
      await shareTextFile(await createBackup(), `openfit-backup-${new Date().toISOString().slice(0, 10)}.json`, 'json');
      return null;
    });

  const restore = () =>
    run('restore', async () => {
      const picked = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/*', 'application/octet-stream'], copyToCacheDirectory: true, base64: false });
      if (picked.canceled) return null;
      const asset = picked.assets[0];
      const text = Platform.OS === 'web' && asset.file ? await asset.file.text() : await new File(asset.uri).text();
      const result = await restoreBackup(parseBackup(text));
      clearSnapshotCache();
      void syncTrainingWidgets().catch(() => undefined);
      const added = [
        count(result.workouts, 'logged exercise'),
        count(result.schedules, 'plan'),
        count(result.exercises, 'own exercise'),
        count(result.activities, 'imported workout'),
      ].filter(Boolean);
      return `${added.length ? `Added ${added.join(', ')}.` : 'Everything in this backup is already here.'}${
        result.skipped ? ` ${result.skipped} ${result.skipped === 1 ? 'entry' : 'entries'} could not be read.` : ''
      }`;
    });

  return (
    <View style={{ gap: 16 }}>
      <ThemedText type="subtitle">Backup</ThemedText>
      <ThemedText type="small">
        Your workouts, plans, own exercises and imported files exist only on this device. Save a backup file before changing phones.
        Restoring adds what is missing and never replaces what is here.
      </ThemedText>
      <Button mode="contained" icon="content-save-outline" loading={busy === 'save'} disabled={busy !== null} onPress={() => void save()}>
        Save backup
      </Button>
      <Button mode="outlined" icon="restore" loading={busy === 'restore'} disabled={busy !== null} onPress={() => void restore()}>
        Restore backup
      </Button>
      {message ? (
        <ThemedText type="small" accessibilityRole="alert">
          {message}
        </ThemedText>
      ) : null}
    </View>
  );
}
