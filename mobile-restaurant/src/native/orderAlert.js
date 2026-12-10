// JavaScript side of the native new-order overlay (modules/ariston-order-alert). Android only: elsewhere every call does nothing.
//
// What happens on the phone (all native, see the module): a new-order push shows the card on top of other apps while the phone
// is unlocked, and only rings while it is locked. This file keeps the native side supplied with the login (for the Accept /
// Reject buttons), and hides the card when the app opens.
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { API_BASE_URL } from '../config/env';

const native = Platform.OS === 'android' ? requireOptionalNativeModule('AristonOrderAlert') : null;
const TOKEN_KEY = 'restaurant_accessToken';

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

/** The two Android permissions the overlay needs (asked by useStartupPermissions). */
export const overlayPermission = {
  needsOverlay: () => Boolean(native) && !safe(() => native.canDrawOverlays(), true),
  needsBattery: () => Boolean(native) && safe(() => native.isBatteryOptimized(), false),
  openOverlaySettings: () => native?.openOverlaySettings(),
  openBatterySettings: () => native?.openBatterySettings(),
};

/** Mount once in the root layout, after the stored login has loaded. */
export function useOrderAlertSetup(ready) {
  useEffect(() => {
    if (!ready || !native) return undefined;
    syncOrderAlertSession();
    // the in-app popup takes over as soon as the app is open
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      hideOrderAlert();
      syncOrderAlertSession();
    });
    return () => {
      sub.remove();
    };
  }, [ready]);
}
