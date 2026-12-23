import { useUser } from '@clerk/expo';
import { router } from 'expo-router';
import { Platform } from 'react-native';

import { ListGroup, ListRow } from '@/components/ui/list-group';
import { Screen } from '@/components/ui/screen';

export default function SettingsScreen() {
  const { user } = useUser();
  return (
    <Screen>
      <ListGroup>
        <ListRow
          icon="account-circle-outline"
          title={user ? user.fullName || 'Your account' : 'Sign in to OpenFit'}
          description={user?.primaryEmailAddress?.emailAddress}
          onPress={() => router.push('/account')}
        />
      </ListGroup>
      <ListGroup>
        <ListRow icon="watch" title="Wearables and apps" description="Health data, connected accounts and workout files" onPress={() => router.push('/connections')} />
        <ListRow icon="content-save-outline" title="Backup and export" description="Save, restore or share your data" onPress={() => router.push('/data')} />
        {Platform.OS !== 'web' ? (
          <ListRow icon="bell-outline" title="Notifications and widgets" description="Permissions and background updates" onPress={() => router.push('/permissions')} />
        ) : null}
      </ListGroup>
      <ListGroup>
        <ListRow icon="shield-lock-outline" title="Privacy" onPress={() => router.push('/privacy')} />
        <ListRow icon="file-document-outline" title="Terms" onPress={() => router.push('/terms')} />
        <ListRow icon="help-circle-outline" title="Support" onPress={() => router.push('/support')} />
      </ListGroup>
    </Screen>
  );
}
