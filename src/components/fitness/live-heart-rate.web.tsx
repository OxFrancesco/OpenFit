import { View } from 'react-native';

import { ThemedText } from '@/components/themed-text';

export function LiveHeartRate() {
  return (
    <View style={{ padding: 24, gap: 8 }}>
      <ThemedText type="subtitle">Use the phone app</ThemedText>
      <ThemedText themeColor="textSecondary">
        Heart-rate sensors connect over Bluetooth, which OpenFit uses on Android and iPhone only.
      </ThemedText>
    </View>
  );
}
