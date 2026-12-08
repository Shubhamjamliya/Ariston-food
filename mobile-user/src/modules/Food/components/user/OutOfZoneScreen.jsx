// Web: modules/Food/components/user/OutOfZoneScreen.jsx — full-screen "We'll be there soon" screen shown when the
// delivery location is outside every zone. Same props (location, handleLocationClick), texts, image, header
// (location picker, wallet, initials avatar -> profile).
import React from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { StatusBar } from '@/native/ui/SectionStatusBar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronDown, MapPin, Wallet } from 'lucide-react-native';
import { Link, useLocation } from '@/lib/router';
import { AppImage, Text } from '@/native/ui';
import { alpha } from '@/theme';
import { useProfile } from '@food/context/ProfileContext';
import { usePlatformMode } from '@food/hooks/usePlatformMode';

import outOfZoneBg from '@food/assets/illustrations/out-of-zone-bg.jpg';

const shadowText = (radius = 3) => ({ textShadowColor: 'rgba(0,0,0,0.25)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: radius });

const OutOfZoneScreen = ({ location, handleLocationClick }) => {
  const { isSingleVendor } = usePlatformMode();
  const { userProfile } = useProfile();
  const BRAND_NAME = 'Ariston Cafe'; // Change this for different projects
  const insets = useSafeAreaInsets();
  const { height: vh } = useWindowDimensions();

  const routerLocation = useLocation();
  const initials = React.useMemo(() => {
    if (!userProfile) return "";
    const name = userProfile.firstName || userProfile.name || "";
    return name[0]?.toUpperCase() || "U";
  }, [userProfile]);

  const handleSetStoreLocation = () => {
    const storeLocation = {
      latitude: 22.71756,
      longitude: 75.871741,
      city: 'Indore',
      state: 'Madhya Pradesh',
      country: 'India',
      area: 'South Tukoganj',
      address: 'No 169, UGF, Corporate House, RNT Marg, Flim Colony, South Tukoganj, Indore, Madhya Pradesh 452001',
      formattedAddress: 'No 169, UGF, Corporate House, RNT Marg, Flim Colony, South Tukoganj, Indore, Madhya Pradesh 452001',
    };
    try {
      localStorage.setItem('userLocation', JSON.stringify(storeLocation));
      localStorage.setItem('userZoneStatus', 'IN_SERVICE');
      localStorage.removeItem('userZoneId');
      localStorage.removeItem('userZone');
      if (typeof window !== 'undefined' && window.dispatchEvent && typeof CustomEvent === 'function') {
        window.dispatchEvent(new CustomEvent('locationUpdated', { detail: storeLocation }));
      }
    } catch {}
  };

  const areaTitle = (() => {
    const area = location?.area || location?.subLocality || location?.mainTitle || location?.neighborhood;
    if (area && !/^-?\d+(\.\d+)?$/.test(String(area).trim())) return area;
    return location?.city || 'Select Location';
  })();

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      {/* Full Screen Background Image with scale to prevent subpixel edge lines */}
      <View style={[StyleSheet.absoluteFill, { zIndex: 0 }]}>
        <AppImage src={outOfZoneBg} contentFit="cover" style={[StyleSheet.absoluteFill, { transform: [{ scale: 1.02 }] }]} />
      </View>

      {/* Navbar Overlay */}
      <View style={[styles.navbar, { paddingTop: 24 + insets.top }]}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Pressable onPress={handleLocationClick} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', maxWidth: '100%' }}>
              {({ pressed }) => (
                <>
                  <View style={[{ padding: 6, borderRadius: 9999, flexShrink: 0 }, pressed && { transform: [{ scale: 0.95 }] }]}>
                    <MapPin size={20} color="#ffffff" />
                  </View>
                  <View style={{ flexDirection: 'column', minWidth: 0, flexShrink: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <Text numberOfLines={1} style={[{ fontSize: 17, fontWeight: '900', color: '#ffffff', flexShrink: 1 }, shadowText(4)]}>
                        {areaTitle}
                      </Text>
                      <ChevronDown size={14} color={alpha('#ffffff', 0.9)} />
                    </View>
                    <Text numberOfLines={1} style={[{ fontSize: 12, lineHeight: 15, fontWeight: '700', color: alpha('#ffffff', 0.9) }, shadowText(2)]}>
                      {location?.city || 'Pinpoint location'}
                    </Text>
                  </View>
                </>
              )}
            </Pressable>
          </View>

          {/* Right: Wallet and Profile */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 0 }}>
            <Link
              to="/food/user/wallet"
              state={{ from: routerLocation.pathname }}
              accessibilityLabel="Wallet"
              style={({ pressed }) => [styles.iconBtn, pressed && { transform: [{ scale: 0.9 }] }]}
            >
              <Wallet size={22} color="#ffffff" />
            </Link>

            <Link
              to="/food/user/profile"
              state={{ from: routerLocation.pathname }}
              style={({ pressed }) => [styles.avatar, { borderWidth: 1, borderColor: alpha('#ffffff', 0.6) }, pressed && { transform: [{ scale: 0.9 }] }]}
            >
              <Text style={styles.initials}>{initials || 'U'}</Text>
            </Link>
          </View>
        </View>
      </View>

      {/* Text Context - centred on 48vh */}
      <View style={[styles.textBlock, { top: 0, height: vh * 0.96 }]}>
        <View style={{ alignItems: 'center', width: '100%' }}>
          <Text style={[styles.heading, shadowText(4)]}>{"We'll be there soon –\nhang tight!"}</Text>
          <Text style={[styles.sub, shadowText(2)]}>{"Looks like online delivery isn't available\nat your location yet."}</Text>

          <View style={styles.actions}>
            <Pressable
              onPress={handleLocationClick}
              style={({ pressed }) => [styles.primaryBtn, pressed && { transform: [{ scale: 0.97 }] }]}
            >
              <MapPin size={16} color="#ffffff" />
              <Text style={styles.primaryBtnText}>Change Delivery Location</Text>
            </Pressable>

            <Pressable
              onPress={handleSetStoreLocation}
              style={({ pressed }) => [styles.secondaryBtn, pressed && { transform: [{ scale: 0.97 }] }]}
            >
              <Text style={styles.secondaryBtnText}>Explore Menu in Indore</Text>
            </Pressable>

            {!isSingleVendor && (
              <Link to="/food/user/takeaway" style={styles.takeawayLink}>
                <Text style={styles.takeawayLinkText}>Order Takeaway / Pickup Instead</Text>
              </Link>
            )}
          </View>
        </View>
      </View>

      {/* Brand Logo - Faded watermark style */}
      <View pointerEvents="none" style={[styles.brand, { top: vh * 0.71 }]}>
        <Text style={styles.brandText}>{BRAND_NAME}</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { ...StyleSheet.absoluteFill, flexDirection: 'column', backgroundColor: '#2a1c3d', overflow: 'hidden', zIndex: 40, elevation: 40 },
  navbar: { position: 'absolute', top: 0, left: 0, right: 0, paddingBottom: 16, paddingHorizontal: 16, zIndex: 50, backgroundColor: 'transparent' },
  // web: text-[22px] font-black text-[#DC2626] leading-none tracking-tighter
  initials: { fontSize: 22, lineHeight: 22, fontWeight: '900', color: '#DC2626', letterSpacing: -1 },
  iconBtn: { height: 36, width: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 9999 },
  avatar: {
    height: 36,
    width: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9999,
    backgroundColor: '#FFF5E6',
    borderWidth: 1.5,
    borderColor: '#ffffff',
    overflow: 'hidden',
    elevation: 16,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 25,
    shadowOffset: { width: 0, height: 25 },
  },
  textBlock: { position: 'absolute', left: 0, right: 0, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, zIndex: 10 },
  heading: { fontSize: 28, lineHeight: 33.6, fontWeight: '700', color: '#ffffff', marginBottom: 16, letterSpacing: -0.7, textAlign: 'center' },
  sub: { fontSize: 16, lineHeight: 24, fontWeight: '500', color: alpha('#ffffff', 0.9), maxWidth: 320, textAlign: 'center' },
  actions: { marginTop: 24, width: '100%', maxWidth: 320, alignItems: 'center', gap: 10 },
  primaryBtn: { width: '100%', paddingHorizontal: 20, paddingVertical: 12, borderRadius: 12, backgroundColor: '#DC2626', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  primaryBtnText: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
  secondaryBtn: { width: '100%', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 12, backgroundColor: alpha('#ffffff', 0.2), borderWidth: 1, borderColor: alpha('#ffffff', 0.3), alignItems: 'center', justifyContent: 'center' },
  secondaryBtnText: { color: '#ffffff', fontSize: 12, fontWeight: '600' },
  takeawayLink: { width: '100%', paddingHorizontal: 16, paddingVertical: 8, alignItems: 'center' },
  takeawayLinkText: { color: alpha('#ffffff', 0.85), fontSize: 12, fontWeight: '500', textDecorationLine: 'underline' },
  brand: { position: 'absolute', left: 0, width: '100%', paddingLeft: 32, zIndex: 10 },
  brandText: { fontSize: 34, lineHeight: 34, fontWeight: '900', color: alpha('#ffffff', 0.3), fontStyle: 'italic', letterSpacing: -1.5 },
});

export default OutOfZoneScreen;
