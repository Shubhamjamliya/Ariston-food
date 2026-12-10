// Asks for the permissions the app needs, one after the other, as soon as the splash is gone: notifications, location and
// camera (Android's own dialogs), then "Display over other apps" and unrestricted battery (Android only allows those from
// its settings screens, so each is explained first). Anything already allowed is skipped.
import { useEffect } from 'react';
import { Alert, AppState, Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { ensureAndroidChannel, requestPushPermission } from '@/lib/push';
import { overlayPermission } from '@/native/orderAlert';

let started = false; // once per app launch

/** Resolves when the user comes back from the settings screen that `open` shows. */
const openAndWait = (open) =>
  new Promise((resolve) => {
    let left = false;
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') left = true;
      else if (left) done();
    });
    const done = () => {
      sub.remove();
      resolve();
    };
    try {
      open();
    } catch {
      done();
    }
  });

const explain = (title, message, open) =>
  new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: 'Later', style: 'cancel', onPress: () => resolve() },
        { text: 'Open settings', onPress: () => openAndWait(open).then(resolve) },
      ],
      { cancelable: false },
    );
  });

async function askAll() {
  const dialogs = [
    // Android 13+ shows the notification dialog only once a channel exists
    () => ensureAndroidChannel().then(requestPushPermission),
    () => Location.requestForegroundPermissionsAsync(),
    () => ImagePicker.requestCameraPermissionsAsync(),
  ];
  for (const ask of dialogs) {
    try {
      await ask();
    } catch {
      // one failed request must not stop the rest
    }
  }

  if (overlayPermission.needsOverlay()) {
    await explain(
      'Show new orders on top',
      'Allow "Display over other apps" so a new order pops up with a countdown, even while you are in another app.',
      overlayPermission.openOverlaySettings,
    );
  }
  if (overlayPermission.needsBattery()) {
    await explain(
      'Keep order alerts reliable',
      'Set the battery to "Unrestricted" for this app, otherwise some phones block new-order alerts when the app is closed.',
      overlayPermission.openBatterySettings,
    );
  }
}

/** Mount once in the root layout; `visible` turns true when the first screen can be seen. */
export function useStartupPermissions(visible) {
  useEffect(() => {
    if (!visible || started || Platform.OS !== 'android') return;
    started = true;
    askAll();
  }, [visible]);
}
