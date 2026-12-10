// Over-the-air updates (expo-updates / EAS Update): a new JavaScript bundle published with `eas update` reaches the phone
// without a Play Store release. Native changes (new libraries, permissions, app.json icons) still need a new build.
//
// What happens: Android checks for an update on every cold start (app.json updates.checkAutomatically = ON_LOAD) and
// downloads it in the background. This hook also checks when the app comes back to the front (at most every 10 minutes),
// and once an update is downloaded it asks the person to restart. Nothing runs in development or when updates are off.
import { useEffect, useRef } from 'react';
import { Alert, AppState } from 'react-native';
import * as Updates from 'expo-updates';

const CHECK_EVERY_MS = 10 * 60 * 1000;

export function useAppUpdates(enabled = true) {
  const lastCheck = useRef(0);
  const asked = useRef(false);
  const { isUpdatePending } = Updates.useUpdates();

  // an update is downloaded and waiting: offer the restart once per app run
  useEffect(() => {
    if (!enabled || !isUpdatePending || asked.current) return;
    asked.current = true;
    Alert.alert('Update ready', 'A new version of the app has been downloaded. Restart to use it.', [
      { text: 'Later', style: 'cancel' },
      { text: 'Restart', onPress: () => Updates.reloadAsync().catch(() => {}) },
    ]);
  }, [enabled, isUpdatePending]);

  // check again whenever the app returns to the front
  useEffect(() => {
    if (!enabled || __DEV__ || !Updates.isEnabled) return undefined;
    const check = async () => {
      if (Date.now() - lastCheck.current < CHECK_EVERY_MS) return;
      lastCheck.current = Date.now();
      try {
        const result = await Updates.checkForUpdateAsync();
        if (result.isAvailable) await Updates.fetchUpdateAsync(); // isUpdatePending turns true, the effect above asks
      } catch {
        // offline or the update server is not reachable: try again next time
      }
    };
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
    });
    return () => sub.remove();
  }, [enabled]);
}
