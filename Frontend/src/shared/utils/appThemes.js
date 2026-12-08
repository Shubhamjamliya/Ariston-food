import { useEffect, useState } from "react";
import { syncDocumentTheme } from "./theme";

const SETTINGS_KEY = "foodie_business_settings";
const HEX_COLOR_REGEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export const DEFAULT_USER_THEME = Object.freeze({
  presetId: "crimson_classic",
  primary: "#D91F3A",
  primaryDark: "#991B1B",
  accent: "#DC2626",
  accentLight: "#FF4D4D",
  softBg: "#FFF5F5",
  defaultMode: "system",
  allowModeSwitch: true,
});

export const DEFAULT_RIDER_THEME = Object.freeze({
  presetId: "ariston_navy",
  primary: "#15498B",
  primaryStrong: "#000000",
  primarySoft: "#E7EFFA",
  bg: "#EEF3FB",
  pageFrom: "#F7FAFF",
  pageTo: "#EDF2FB",
});

export const USER_THEME_PRESETS = [
  {
    id: "crimson_classic",
    name: "Ariston Crimson",
    description: "Classic signature crimson header and vibrant red actions",
    theme: { ...DEFAULT_USER_THEME },
  },
  {
    id: "royal_saffron",
    name: "Royal Saffron",
    description: "Warm tangerine and spicy orange for high-appetite warmth",
    theme: {
      presetId: "royal_saffron",
      primary: "#EA580C",
      primaryDark: "#9A3412",
      accent: "#F97316",
      accentLight: "#FB923C",
      softBg: "#FFF7ED",
      defaultMode: "system",
      allowModeSwitch: true,
    },
  },
  {
    id: "emerald_fresh",
    name: "Emerald Fresh",
    description: "Crisp botanical green ideal for fresh kitchen branding",
    theme: {
      presetId: "emerald_fresh",
      primary: "#059669",
      primaryDark: "#065F46",
      accent: "#10B981",
      accentLight: "#34D399",
      softBg: "#ECFDF5",
      defaultMode: "system",
      allowModeSwitch: true,
    },
  },
  {
    id: "royal_indigo",
    name: "Royal Indigo",
    description: "Modern electric indigo header with deep violet contrast",
    theme: {
      presetId: "royal_indigo",
      primary: "#4338CA",
      primaryDark: "#312E81",
      accent: "#4F46E5",
      accentLight: "#818CF8",
      softBg: "#EEF2FF",
      defaultMode: "system",
      allowModeSwitch: true,
    },
  },
  {
    id: "midnight_plum",
    name: "Midnight Plum",
    description: "Rich wine burgundy palette with rose highlights",
    theme: {
      presetId: "midnight_plum",
      primary: "#881337",
      primaryDark: "#4C0519",
      accent: "#BE123C",
      accentLight: "#F43F5E",
      softBg: "#FFF1F2",
      defaultMode: "system",
      allowModeSwitch: true,
    },
  },
  {
    id: "teal_breeze",
    name: "Ocean Teal",
    description: "Clean coastal teal with aqua accents",
    theme: {
      presetId: "teal_breeze",
      primary: "#0D9488",
      primaryDark: "#115E59",
      accent: "#14B8A6",
      accentLight: "#2DD4BF",
      softBg: "#F0FDFA",
      defaultMode: "system",
      allowModeSwitch: true,
    },
  },
];

export const RIDER_THEME_PRESETS = [
  {
    id: "ariston_navy",
    name: "Ariston Navy",
    description: "Signature deep navy blue with crisp steel surfaces",
    theme: { ...DEFAULT_RIDER_THEME },
  },
  {
    id: "emerald_courier",
    name: "Emerald Courier",
    description: "High-visibility teal-green fleet look with dark pine chrome",
    theme: {
      presetId: "emerald_courier",
      primary: "#047857",
      primaryStrong: "#022C22",
      primarySoft: "#D1FAE5",
      bg: "#ECFDF5",
      pageFrom: "#F4FDF9",
      pageTo: "#E6F7F0",
    },
  },
  {
    id: "midnight_carbon",
    name: "Midnight Carbon",
    description: "Sleek monochrome slate-charcoal dispatch aesthetic",
    theme: {
      presetId: "midnight_carbon",
      primary: "#1E293B",
      primaryStrong: "#020617",
      primarySoft: "#E2E8F0",
      bg: "#F1F5F9",
      pageFrom: "#F8FAFC",
      pageTo: "#E2E8F0",
    },
  },
  {
    id: "sunset_logistics",
    name: "Amber Fleet",
    description: "Energetic burnt orange with dark espresso header bars",
    theme: {
      presetId: "sunset_logistics",
      primary: "#C2410C",
      primaryStrong: "#1C1917",
      primarySoft: "#FFEDD5",
      bg: "#FFF7ED",
      pageFrom: "#FFFAF5",
      pageTo: "#FFEDD5",
    },
  },
  {
    id: "crimson_express",
    name: "Crimson Express",
    description: "Unified brand crimson across rider controls & headers",
    theme: {
      presetId: "crimson_express",
      primary: "#B80B3D",
      primaryStrong: "#1A0505",
      primarySoft: "#FCE7EC",
      bg: "#FFF5F7",
      pageFrom: "#FFF9FA",
      pageTo: "#FDECEF",
    },
  },
  {
    id: "royal_violet",
    name: "Royal Violet",
    description: "Distinctive ultraviolet dispatch styling",
    theme: {
      presetId: "royal_violet",
      primary: "#6D28D9",
      primaryStrong: "#1E1B4B",
      primarySoft: "#EDE9FE",
      bg: "#F5F3FF",
      pageFrom: "#FAF8FF",
      pageTo: "#EDE9FE",
    },
  },
];

export function isValidHex(value) {
  return HEX_COLOR_REGEX.test(String(value || "").trim());
}

export function normalizeHex(value, fallback) {
  const raw = String(value || "").trim();
  if (!HEX_COLOR_REGEX.test(raw)) return fallback;
  if (raw.length === 4) {
    const [, r, g, b] = raw;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return raw.toUpperCase();
}

export function hexToRgb(hex) {
  const clean = normalizeHex(hex, "#000000").slice(1);
  const num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function rgbToHex(r, g, b) {
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    "#" +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

export function mixHex(hexA, hexB, weightB = 0.5) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const w = Math.max(0, Math.min(1, weightB));
  return rgbToHex(
    a.r * (1 - w) + b.r * w,
    a.g * (1 - w) + b.g * w,
    a.b * (1 - w) + b.b * w,
  );
}

export function hexAlpha(hex, opacity) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${opacity})`;
}

export function deriveUserThemeFromPrimary(primaryHex, current = {}) {
  const primary = normalizeHex(primaryHex, DEFAULT_USER_THEME.primary);
  return {
    ...current,
    presetId: "custom",
    primary,
    primaryDark: mixHex(primary, "#000000", 0.34),
    accent: primary,
    accentLight: mixHex(primary, "#FFFFFF", 0.25),
    softBg: mixHex(primary, "#FFFFFF", 0.92),
  };
}

export function deriveRiderThemeFromPrimary(primaryHex, current = {}) {
  const primary = normalizeHex(primaryHex, DEFAULT_RIDER_THEME.primary);
  return {
    ...current,
    presetId: "custom",
    primary,
    primaryStrong: mixHex(primary, "#000000", 0.72),
    primarySoft: mixHex(primary, "#FFFFFF", 0.88),
    bg: mixHex(primary, "#FFFFFF", 0.92),
    pageFrom: mixHex(primary, "#FFFFFF", 0.96),
    pageTo: mixHex(primary, "#FFFFFF", 0.9),
  };
}

export function normalizeAppThemes(input = {}) {
  const rawUser = input?.user || {};
  const rawRider = input?.rider || {};
  const mode = String(rawUser.defaultMode || DEFAULT_USER_THEME.defaultMode)
    .trim()
    .toLowerCase();

  return {
    user: {
      presetId:
        String(rawUser.presetId || DEFAULT_USER_THEME.presetId).trim() ||
        DEFAULT_USER_THEME.presetId,
      primary: normalizeHex(rawUser.primary, DEFAULT_USER_THEME.primary),
      primaryDark: normalizeHex(
        rawUser.primaryDark,
        DEFAULT_USER_THEME.primaryDark,
      ),
      accent: normalizeHex(rawUser.accent, DEFAULT_USER_THEME.accent),
      accentLight: normalizeHex(
        rawUser.accentLight,
        DEFAULT_USER_THEME.accentLight,
      ),
      softBg: normalizeHex(rawUser.softBg, DEFAULT_USER_THEME.softBg),
      defaultMode:
        mode === "dark" || mode === "light" || mode === "system"
          ? mode
          : DEFAULT_USER_THEME.defaultMode,
      allowModeSwitch:
        typeof rawUser.allowModeSwitch === "boolean"
          ? rawUser.allowModeSwitch
          : DEFAULT_USER_THEME.allowModeSwitch,
    },
    rider: {
      presetId:
        String(rawRider.presetId || DEFAULT_RIDER_THEME.presetId).trim() ||
        DEFAULT_RIDER_THEME.presetId,
      primary: normalizeHex(rawRider.primary, DEFAULT_RIDER_THEME.primary),
      primaryStrong: normalizeHex(
        rawRider.primaryStrong,
        DEFAULT_RIDER_THEME.primaryStrong,
      ),
      primarySoft: normalizeHex(
        rawRider.primarySoft,
        DEFAULT_RIDER_THEME.primarySoft,
      ),
      bg: normalizeHex(rawRider.bg, DEFAULT_RIDER_THEME.bg),
      pageFrom: normalizeHex(rawRider.pageFrom, DEFAULT_RIDER_THEME.pageFrom),
      pageTo: normalizeHex(rawRider.pageTo, DEFAULT_RIDER_THEME.pageTo),
    },
  };
}

export function getCachedAppThemes() {
  try {
    const raw =
      typeof localStorage !== "undefined"
        ? localStorage.getItem(SETTINGS_KEY)
        : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.appThemes) {
        return normalizeAppThemes(parsed.appThemes);
      }
    }
  } catch {
    // ignore storage errors
  }
  return normalizeAppThemes();
}

export function applyAppThemes(settingsOrThemes) {
  const source = settingsOrThemes?.appThemes
    ? settingsOrThemes.appThemes
    : settingsOrThemes;
  const themes = normalizeAppThemes(source || getCachedAppThemes());

  if (typeof document !== "undefined") {
    const root = document.documentElement;
    const { user, rider } = themes;
    const userAccentRgb = hexToRgb(user.accent);
    const userPrimaryRgb = hexToRgb(user.primary);
    const riderPrimaryRgb = hexToRgb(rider.primary);

    // User App CSS Custom Properties
    root.style.setProperty("--user-primary", user.primary);
    root.style.setProperty("--user-primary-dark", user.primaryDark);
    root.style.setProperty("--user-accent", user.accent);
    root.style.setProperty("--user-accent-light", user.accentLight);
    root.style.setProperty("--user-soft-bg", user.softBg);
    root.style.setProperty(
      "--user-primary-rgb",
      `${userPrimaryRgb.r} ${userPrimaryRgb.g} ${userPrimaryRgb.b}`,
    );
    root.style.setProperty(
      "--user-accent-rgb",
      `${userAccentRgb.r} ${userAccentRgb.g} ${userAccentRgb.b}`,
    );
    root.style.setProperty("--user-accent-10", hexAlpha(user.accent, 0.1));
    root.style.setProperty("--user-accent-15", hexAlpha(user.accent, 0.15));
    root.style.setProperty("--user-accent-20", hexAlpha(user.accent, 0.2));
    root.style.setProperty("--user-accent-30", hexAlpha(user.accent, 0.3));
    root.style.setProperty("--user-accent-50", hexAlpha(user.accent, 0.5));
    root.style.setProperty("--user-accent-95", hexAlpha(user.accent, 0.95));

    // Rider App CSS Custom Properties (.delivery-v2-theme reads these)
    root.style.setProperty("--dv-primary", rider.primary);
    root.style.setProperty("--dv-primary-strong", rider.primaryStrong);
    root.style.setProperty("--dv-primary-soft", rider.primarySoft);
    root.style.setProperty("--dv-bg", rider.bg);
    root.style.setProperty("--dv-page-from", rider.pageFrom);
    root.style.setProperty("--dv-page-to", rider.pageTo);
    root.style.setProperty(
      "--dv-border",
      mixHex(rider.primary, "#FFFFFF", 0.8),
    );
    root.style.setProperty(
      "--dv-primary-border",
      mixHex(rider.primary, "#FFFFFF", 0.72),
    );
    root.style.setProperty("--dv-orb-1", mixHex(rider.primary, "#FFFFFF", 0.8));
    root.style.setProperty("--dv-orb-2", mixHex(rider.primary, "#FFFFFF", 0.88));
    root.style.setProperty(
      "--dv-ring-soft",
      `rgba(${riderPrimaryRgb.r}, ${riderPrimaryRgb.g}, ${riderPrimaryRgb.b}, 0.16)`,
    );
    root.style.setProperty(
      "--dv-shadow-soft",
      `rgba(${riderPrimaryRgb.r}, ${riderPrimaryRgb.g}, ${riderPrimaryRgb.b}, 0.32)`,
    );

    if (typeof window !== "undefined") {
      syncDocumentTheme(window.location.pathname);
    }
  }

  return themes;
}

export function useAppThemes() {
  const [themes, setThemes] = useState(() => getCachedAppThemes());

  useEffect(() => {
    const sync = (detail) => {
      const next = detail?.appThemes
        ? normalizeAppThemes(detail.appThemes)
        : getCachedAppThemes();
      setThemes(next);
    };

    const onUpdated = (e) => sync(e?.detail);
    const onStorage = (e) => {
      if (e.key === SETTINGS_KEY) sync();
    };

    window.addEventListener("businessSettingsUpdated", onUpdated);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("businessSettingsUpdated", onUpdated);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return themes;
}

export function useUserAppTheme() {
  return useAppThemes().user;
}

export function useRiderAppTheme() {
  return useAppThemes().rider;
}
