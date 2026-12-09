// JavaScript side of the native new-order overlay (modules/ariston-order-alert). Android only: elsewhere every call does nothing.
//
// What happens on the phone (all native, see the module): a new-order push shows the card on top of other apps while the phone
// is unlocked, and only rings while it is locked. This file keeps the native side supplied with the login (for the Accept /
// Reject buttons), hides the card when the app opens, and asks once for the two Android permissions it needs.
import { useEffect } from 'react';
import { Alert, AppState, Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { API_BASE_URL } from '../config/env';

const native = Platform.OS === 'android' ? requireOptionalNativeModule('AristonOrderAlert') : null;
const TOKEN_KEY = 'restaurant_accessToken';
const SKIPS_KEY = 'order_alert_setup_skips';
const MAX_SKIPS = 3; // after three "Later" the app stops asking

const safe = (fn, fallback) => {
  try {
    return fn();
  } catch {
    return fallback;
  }
};

/** Hand the current login and server address to the native side (the overlay's buttons call the server themselves). */
export function syncOrderAlertSession() {
  if (!native) return;
  safe(() => native.setSession(globalThis.localStorage?.getItem(TOKEN_KEY) || null, API_BASE_URL));
}

/** Called by the storage shim whenever a value is saved or removed: keeps the native copy of the login up to date. */
export function onStoredValueChanged(key) {
  if (key === TOKEN_KEY) syncOrderAlertSession();
}

export const hideOrderAlert = () => {
  if (native) safe(() => native.dismissAll());
};

/** Shows a test card (phone unlocked, app in the background) so the setup can be checked without a real order. */
export const showTestOrderAlert = (role) => {
  if (native) safe(() => native.showTest(role));
};

const askOnce = () => {
  if (!native || !globalThis.localStorage?.getItem(TOKEN_KEY)) return; // only for a signed-in user
  const skips = Number(globalThis.localStorage.getItem(SKIPS_KEY) || 0);
  if (skips >= MAX_SKIPS) return;
  const later = { text: 'Later', style: 'cancel', onPress: () => globalThis.localStorage.setItem(SKIPS_KEY, String(skips + 1)) };

  if (!safe(() => native.canDrawOverlays(), true)) {
    Alert.alert(
      'Show new orders on top',
      'Allow "Display over other apps" so a new order pops up with a countdown, even while you are in another app.',
      [later, { text: 'Open settings', onPress: () => safe(() => native.openOverlaySettings()) }],
    );
    return;
  }
  if (safe(() => native.isBatteryOptimized(), false)) {
    Alert.alert(
      'Keep order alerts reliable',
      'Set the battery to "Unrestricted" for this app, otherwise some phones block new-order alerts when the app is closed.',
      [later, { text: 'Open settings', onPress: () => safe(() => native.openBatterySettings()) }],
    );
  }
};

/** Mount once in the root layout, after the stored login has loaded. */
export function useOrderAlertSetup(ready) {
  useEffect(() => {
    if (!ready || !native) return undefined;
    syncOrderAlertSession();
    const timer = setTimeout(askOnce, 2500); // let the first screen appear before asking
    // the in-app popup takes over as soon as the app is open
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      hideOrderAlert();
      syncOrderAlertSession();
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [ready]);
}
