import { useAuth } from '@clerk/expo';
import { useEffect, useState, type ReactNode } from 'react';
import { Modal, Platform } from 'react-native';
import { PermissionSetup } from './permission-setup';
import { completePermissionSetup, hasCompletedPermissionSetup } from '@/lib/setup-permissions';

export function PermissionOnboarding({ children }: { children: ReactNode }) {
  const { isLoaded, userId } = useAuth();
  const [checked, setChecked] = useState<{ userId: string; complete: boolean } | null>(null);
  useEffect(() => {
    if (!isLoaded || !userId || Platform.OS === 'web') return;
    let active = true;
    void hasCompletedPermissionSetup(userId).then(complete => {
      if (active) setChecked({ userId, complete });
    }).catch(() => { if (active) setChecked({ userId, complete: false }); });
    return () => { active = false; };
  }, [isLoaded, userId]);

  // Only cover the app once it is certain that setup is needed, not while looking it up on every start.
  const pending = Platform.OS !== 'web' && isLoaded && userId && checked?.userId === userId && !checked.complete;
  return <>{children}{pending && (
    <Modal visible onRequestClose={() => {}}>
      <PermissionSetup onDone={async () => {
        await completePermissionSetup(userId);
        setChecked({ userId, complete: true });
      }} />
    </Modal>
  )}</>;
}
