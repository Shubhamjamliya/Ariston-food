// Root layout: waits for the stored session (localStorage shim) before the first screen, then mounts the
// app-wide parts the web mounted around every screen (theme, toasts, connection notice, maintenance gate, default status
// bar), the native payment sheet (Razorpay) and the notification tap routing (a new order opens the Orders screen).
import React, { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';
import * as Notifications from 'expo-notifications';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { hydrateStorage } from '@/lib/storage';
import { loadPublicEnv } from '@/config/publicEnv';
import { useOrderAlertSetup } from '@/native/orderAlert';
import { useStartupPermissions } from '@/native/useStartupPermissions';
import { RouteSync, navigateTo } from '@/lib/router';
import { routeFromNotification } from '@/lib/push';
import { ThemeProvider, restaurantTheme } from '@/theme';
import { FontScope, Toaster } from '@/native/ui';
import { PaymentHost } from '@/native/PaymentHost';
import { AnimatedSplash, SPLASH_BG } from '@/native/AnimatedSplash';
import { markSplashDone } from '@/native/splashState';
import { preloadLoginImages } from '@/modules/auth/components/LoginImageSlider';
import { NavBarScrim } from '@/native/NavBarScrim';
import StatusBarSync from '@/appstore/StatusBarSync';
import ConnectionStatus from '@/appstore/ConnectionStatus';
import MaintenanceGate from '@/appstore/MaintenanceGate';

SplashScreen.preventAutoHideAsync().catch(() => {});
// Android fades the native splash out over 400 ms by default: the animated splash had to wait for it (or both wordmarks
// showed at once). Its first frame is the same picture, so a short fade is enough (18 Nov).
SplashScreen.setOptions({ duration: 150 });

function useNotificationRouting(ready) {
  const last = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!ready || !last) return;
    const route = routeFromNotification(last.notification);
    if (route) navigateTo(route);
  }, [ready, last]);
}

export default function RootLayout() {
  const [storageReady, setStorageReady] = useState(false);

  useEffect(() => {
    hydrateStorage()
      .catch(() => {})
      .then(loadPublicEnv)
      .finally(() => {
        // signed out: the login banners start downloading now, while the splash plays
        if (!localStorage.getItem('restaurant_accessToken')) preloadLoginImages('restaurant');
        setStorageReady(true);
      });
  }, []);

  // the fonts are embedded in the app (expo-font plugin in app.json), so only the stored session is awaited
  const ready = storageReady;
  const [splashDone, setSplashDone] = useState(false);
  useNotificationRouting(ready);
  useOrderAlertSetup(ready);
  useStartupPermissions(ready && splashDone);

  // The native splash (header crimson, Restaurant Partner wordmark) hands over to the animated brand splash as soon as that is on screen.
  const splash = splashDone ? null : (
    <AnimatedSplash ready={ready} onShown={() => SplashScreen.hideAsync().catch(() => {})} onDone={() => {
        setSplashDone(true);
        markSplashDone();
        // the window behind the app (seen for a moment while the keyboard opens / closes) was black in dark mode: white
        SystemUI.setBackgroundColorAsync('#FFFFFF').catch(() => {});
      }} />
  );

  return (
    // one root for both states, so the splash (last child) is not remounted when the app becomes ready
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: ready ? restaurantTheme.surface : SPLASH_BG }}>
      {ready ? (
        <SafeAreaProvider>
          <ThemeProvider>
            {/* web: global.css body font Poppins (the restaurant pages set Outfit / Poppins where they want it) */}
            <FontScope family="Poppins">
              <RouteSync />
              <StatusBarSync />
              <ConnectionStatus />
              <Stack screenOptions={{ headerShown: false, animation: 'none', contentStyle: { backgroundColor: 'transparent' } }}>
              </Stack>
              <MaintenanceGate />
              <NavBarScrim />
              <PaymentHost />
              <Toaster />
            </FontScope>
          </ThemeProvider>
        </SafeAreaProvider>
      ) : null}
      {splash}
    </GestureHandlerRootView>
  );
}
