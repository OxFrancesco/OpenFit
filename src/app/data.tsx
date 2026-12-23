import { BackupSettings } from '@/components/backup-settings';
import { HealthExportSettings } from '@/components/health-export-settings';
import { Screen } from '@/components/ui/screen';

export default function DataRoute() {
  return (
    <Screen>
      <BackupSettings />
      <HealthExportSettings />
    </Screen>
  );
}
