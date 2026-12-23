import { router } from 'expo-router';
import { Platform } from 'react-native';

import { TodayPlanSection } from '@/components/fitness/today-plan-section';
import { ListGroup, ListRow } from '@/components/ui/list-group';
import { Screen } from '@/components/ui/screen';

/** What to do today, then the ways to log something else. */
export function TrainScreen() {
  return (
    <Screen>
      <TodayPlanSection />
      <ListGroup>
        <ListRow icon="dumbbell" title="Log an exercise" description="Search all exercises or add your own" onPress={() => router.push('/exercises')} />
        <ListRow icon="clipboard-list-outline" title="Plans" description="Import, edit or switch your plan" onPress={() => router.push('/plans')} />
        {Platform.OS !== 'web' ? (
          <ListRow icon="heart-pulse" title="Live heart rate" description="Record with a Bluetooth strap or watch" onPress={() => router.push('/heart-rate')} />
        ) : null}
      </ListGroup>
    </Screen>
  );
}
