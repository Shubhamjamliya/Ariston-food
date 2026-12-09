// Brand splash shown right after the native splash. Both draw the same picture (assets/splash-icon-light.png: the white
// Ariston Cafe Restaurant logo on the crimson background, 240 dp wide like app.json's splash imageWidth), so nothing
// changes when this one takes over. When the app is ready it fades out. (The old animated "Foodie" wordmark / dish scene
// was removed: it belonged to the previous brand.)
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';

const LOGO = require('../../assets/splash-icon-light.png'); // 1024 x 1024, logo centred
const LOGO_SIZE = 240; // same as the native splash's imageWidth
// the restaurant app's crimson (app.json splash + window background use the same colour)
export const SPLASH_BG = '#66001D';
const MIN_SHOW_MS = 700; // keep the logo on screen at least this long, so it never just blinks
const FADE_MS = 350;
const MAX_WAIT_MS = 6000; // never stay forever if `ready` does not come

/** ready: the app can show its first screen. onShown: hide the native splash. onDone: unmount the splash. */
export function AnimatedSplash({ ready, onShown, onDone }) {
  const fade = useRef(new Animated.Value(1)).current;
  const [shown, setShown] = useState(false);
  const shownAtRef = useRef(0);
  const leavingRef = useRef(false);
  // onDone is a new function on every render of the root layout: read it from a ref
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  // Hide the native splash only once this one has been laid out and drawn (hiding it on mount left a bare frame).
  const handleLayout = () => {
    if (shownAtRef.current) return;
    shownAtRef.current = Date.now();
    requestAnimationFrame(() => requestAnimationFrame(() => {
      onShown?.();
      setShown(true);
    }));
  };

  const leave = () => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    Animated.timing(fade, { toValue: 0, duration: FADE_MS, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(() =>
      onDoneRef.current?.(),
    );
  };

  useEffect(() => {
    if (!shown || !ready) return undefined;
    const wait = Math.max(0, MIN_SHOW_MS - (Date.now() - shownAtRef.current));
    const timer = setTimeout(leave, wait);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- leave only uses refs and a stable Animated.Value
  }, [shown, ready]);

  useEffect(() => {
    const timer = setTimeout(leave, MAX_WAIT_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once on mount
  }, []);

  return (
    <Animated.View
      pointerEvents={ready && shown ? 'none' : 'auto'}
      style={[StyleSheet.absoluteFill, styles.root, { opacity: fade }]}
      onLayout={handleLayout}
    >
      <StatusBar style="light" />
      <Image source={LOGO} style={styles.logo} fadeDuration={0} resizeMode="contain" />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { backgroundColor: SPLASH_BG, zIndex: 10000, elevation: 10000, alignItems: 'center', justifyContent: 'center' },
  logo: { width: LOGO_SIZE, height: LOGO_SIZE },
});
