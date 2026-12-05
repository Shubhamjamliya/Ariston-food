import { useEffect, useMemo, useState } from "react";
import {
  Palette,
  Smartphone,
  Truck,
  RotateCcw,
  Save,
  Loader2,
  Check,
  Sparkles,
  Sun,
  Moon,
  Monitor,
  MapPin,
  Search,
  ShoppingBag,
  ChevronRight,
  Home,
  UtensilsCrossed,
  User,
  Wallet,
  Bell,
  LayoutGrid,
  Package,
  History,
  Wand2,
} from "lucide-react";
import { toast } from "sonner";
import { adminAPI } from "@food/api";
import { getCachedSettings, setCachedSettings } from "@food/utils/businessSettings";
import {
  DEFAULT_RIDER_THEME,
  DEFAULT_USER_THEME,
  RIDER_THEME_PRESETS,
  USER_THEME_PRESETS,
  deriveRiderThemeFromPrimary,
  deriveUserThemeFromPrimary,
  isValidHex,
  normalizeAppThemes,
  normalizeHex,
} from "@/shared/utils/appThemes";

const USER_COLOR_FIELDS = [
  {
    key: "primary",
    label: "Primary / Header Color",
    hint: "Top sticky header, Dining header & home brand banner",
  },
  {
    key: "accent",
    label: "Accent & Action Color",
    hint: "ADD buttons, View Cart pill, active bottom tab & badges",
  },
  {
    key: "primaryDark",
    label: "Deep Gradient / Pressed Shade",
    hint: "Gradient edge and pressed button states",
  },
  {
    key: "accentLight",
    label: "Bright Highlight Stop",
    hint: "Gradient highlights across hero & action buttons",
  },
  {
    key: "softBg",
    label: "Soft Tinted Surface",
    hint: "Selected filter cards & active nav pill fill",
  },
];

const RIDER_COLOR_FIELDS = [
  {
    key: "primary",
    label: "Rider Primary Brand Color",
    hint: "Buttons, sliders, active tabs, online toggle & highlights",
  },
  {
    key: "primaryStrong",
    label: "Header Dark / Strong Shade",
    hint: "Header gradient end, offline state & strong hover fill",
  },
  {
    key: "primarySoft",
    label: "Soft Highlight Tint",
    hint: "Selected cards, status chips & soft icon containers",
  },
  {
    key: "bg",
    label: "App Surface Tint",
    hint: "Base canvas tint behind cards",
  },
  {
    key: "pageFrom",
    label: "Background Gradient Top",
    hint: "Upper backdrop tint across rider screens",
  },
  {
    key: "pageTo",
    label: "Background Gradient Bottom",
    hint: "Lower backdrop tint across rider screens",
  },
];

function ColorField({ label, hint, value, fallback, onChange }) {
  const safeHex = normalizeHex(value, fallback);
  const valid = isValidHex(value);

  const handleHexBlur = () => {
    const trimmed = String(value || "").trim().toUpperCase();
    if (!trimmed) return;
    if (!trimmed.startsWith("#") && /^[0-9A-F]{3}$|^[0-9A-F]{6}$/.test(trimmed)) {
      onChange(`#${trimmed}`);
    } else if (trimmed !== value) {
      onChange(trimmed);
    }
  };

  return (
    <div
      className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl border transition-colors ${
        valid
          ? "border-slate-200 bg-slate-50/70"
          : "border-red-300 bg-red-50/60"
      }`}
    >
      <div className="min-w-0">
        <p className="text-sm font-semibold text-slate-900">{label}</p>
        <p className="text-xs text-slate-500 mt-0.5">{hint}</p>
        {!valid && (
          <p className="text-[11px] font-semibold text-red-600 mt-1">
            Invalid hex color &quot;{value}&quot; — use 0–9 and A–F (e.g.{" "}
            {fallback})
          </p>
        )}
      </div>
      <div className="flex items-center gap-2.5 shrink-0">
        <label className="relative w-10 h-10 rounded-lg border border-slate-300 shadow-xs overflow-hidden cursor-pointer shrink-0">
          <input
            type="color"
            value={safeHex}
            onChange={(e) => onChange(e.target.value.toUpperCase())}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            aria-label={label}
          />
          <span
            className="block w-full h-full"
            style={{ backgroundColor: safeHex }}
          />
        </label>
        <input
          type="text"
          value={value}
          maxLength={7}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          onBlur={handleHexBlur}
          placeholder={fallback}
          className={`w-28 px-2.5 py-2 text-xs font-mono font-semibold rounded-lg border bg-white focus:outline-none focus:ring-2 ${
            valid
              ? "border-slate-300 text-slate-800 focus:ring-slate-900/15"
              : "border-red-500 text-red-700 focus:ring-red-200"
          }`}
        />
      </div>
    </div>
  );
}

function UserPhonePreview({ theme, previewDark, setPreviewDark }) {
  const t = useMemo(() => normalizeAppThemes({ user: theme }).user, [theme]);
  const dark =
    !t.allowModeSwitch && t.defaultMode !== "system"
      ? t.defaultMode === "dark"
      : previewDark;

  return (
    <div className="flex flex-col items-center">
      <div className="flex items-center gap-1.5 mb-3 bg-slate-100 p-1 rounded-lg border border-slate-200">
        <button
          type="button"
          onClick={() => setPreviewDark(false)}
          disabled={!t.allowModeSwitch && t.defaultMode === "dark"}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
            !dark
              ? "bg-white text-slate-900 shadow-xs"
              : "text-slate-600 hover:text-slate-900"
          } disabled:opacity-45`}
        >
          <Sun className="w-3.5 h-3.5" />
          Light
        </button>
        <button
          type="button"
          onClick={() => setPreviewDark(true)}
          disabled={!t.allowModeSwitch && t.defaultMode === "light"}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
            dark
              ? "bg-slate-900 text-white shadow-xs"
              : "text-slate-600 hover:text-slate-900"
          } disabled:opacity-45`}
        >
          <Moon className="w-3.5 h-3.5" />
          Dark
        </button>
      </div>

      {/* Phone Mockup */}
      <div
        className={`w-[300px] rounded-[2.4rem] border-[6px] border-slate-900 shadow-2xl overflow-hidden flex flex-col transition-colors ${
          dark ? "bg-[#0a0a0a] text-white" : "bg-[#f8fafc] text-slate-900"
        }`}
      >
        {/* Top Banner + Header */}
        <div
          className="px-4 pt-3 pb-4 rounded-b-[1.5rem] text-white"
          style={{
            background: dark
              ? "linear-gradient(180deg, #161616 0%, #0a0a0a 100%)"
              : `linear-gradient(160deg, ${t.primary} 0%, ${t.primaryDark} 100%)`,
          }}
        >
          <div className="flex items-center justify-between text-[10px] font-semibold opacity-90 mb-2.5">
            <span>15:42</span>
            <span>5G • 94%</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-full bg-white/15 flex items-center justify-center shrink-0">
                <MapPin className="w-3.5 h-3.5 text-white" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-bold leading-tight truncate">
                  South Tukoganj
                </p>
                <p className="text-[9px] text-white/80 truncate">
                  Indore, Madhya Pradesh
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-7 h-7 rounded-full bg-white/15 flex items-center justify-center">
                <Wallet className="w-3.5 h-3.5 text-white" />
              </span>
              <span
                className="w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold border border-white/40"
                style={{ backgroundColor: t.accent }}
              >
                A
              </span>
            </div>
          </div>

          {/* Search Pill */}
          <div
            className={`mt-3 flex items-center gap-2 px-3 py-2 rounded-xl text-xs shadow-xs ${
              dark ? "bg-[#1a1a1a] text-slate-300" : "bg-white text-slate-500"
            }`}
          >
            <Search className="w-3.5 h-3.5" style={{ color: t.accent }} />
            <span className="truncate">Search &quot;Biryani&quot; or dishes...</span>
          </div>
        </div>

        {/* Content */}
        <div className="p-3.5 space-y-3 flex-1">
          {/* Explore chips */}
          <div className="flex items-center gap-2">
            <span
              className="px-2.5 py-1 rounded-full text-[10px] font-bold"
              style={{
                backgroundColor: dark ? `${t.accent}25` : t.softBg,
                color: dark ? t.accentLight : t.accent,
                border: `1px solid ${t.accent}35`,
              }}
            >
              Bestsellers
            </span>
            <span
              className={`px-2.5 py-1 rounded-full text-[10px] font-medium border ${
                dark
                  ? "border-white/10 text-slate-300 bg-[#141414]"
                  : "border-slate-200 text-slate-600 bg-white"
              }`}
            >
              Combos
            </span>
            <span
              className={`px-2.5 py-1 rounded-full text-[10px] font-medium border ${
                dark
                  ? "border-white/10 text-slate-300 bg-[#141414]"
                  : "border-slate-200 text-slate-600 bg-white"
              }`}
            >
              Beverages
            </span>
          </div>

          {/* Dish Card */}
          <div
            className={`rounded-2xl p-3 border shadow-xs flex items-center justify-between gap-2.5 ${
              dark
                ? "bg-[#141414] border-white/10"
                : "bg-white border-slate-200"
            }`}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs border border-emerald-600 flex items-center justify-center">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider opacity-70">
                  Ariston Special
                </span>
              </div>
              <p className="text-xs font-bold mt-1 truncate">
                Paneer Tikka Masala Bowl
              </p>
              <p className="text-[11px] font-semibold mt-0.5 opacity-80">₹249</p>
            </div>
            <button
              type="button"
              className="px-3.5 py-1.5 rounded-lg text-[11px] font-extrabold text-white shadow-xs shrink-0"
              style={{ backgroundColor: t.accent }}
            >
              ADD +
            </button>
          </div>

          {/* Floating View Cart Pill */}
          <div
            className="rounded-full px-3.5 py-2 text-white flex items-center justify-between shadow-lg"
            style={{
              background: `linear-gradient(90deg, ${t.primaryDark} 0%, ${t.accent} 50%, ${t.primaryDark} 100%)`,
            }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-6 h-6 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                <ShoppingBag className="w-3.5 h-3.5 text-white" />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-bold leading-tight truncate">
                  Ariston Cafe
                </p>
                <p className="text-[9px] text-white/85">2 items • ₹498</p>
              </div>
            </div>
            <span className="flex items-center gap-1 text-[10px] font-bold bg-white/15 px-2.5 py-1 rounded-full">
              View cart <ChevronRight className="w-3 h-3" />
            </span>
          </div>
        </div>

        {/* Bottom Navigation */}
        <div
          className={`px-3 py-2 border-t flex items-center justify-around ${
            dark
              ? "bg-[#121212] border-white/10"
              : "bg-white border-slate-200"
          }`}
        >
          {[
            { label: "Delivery", icon: Home, active: true },
            { label: "Under 250", icon: Sparkles, active: false },
            { label: "Dining", icon: UtensilsCrossed, active: false },
            { label: "Profile", icon: User, active: false },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.label}
                className="flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-xl"
                style={
                  item.active
                    ? {
                        backgroundColor: dark ? `${t.accent}20` : t.softBg,
                        color: t.accent,
                      }
                    : { color: dark ? "#9ca3af" : "#64748b" }
                }
              >
                <Icon className="w-4 h-4" />
                <span className="text-[9px] font-bold uppercase tracking-tight">
                  {item.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function RiderPhonePreview({ theme }) {
  const t = useMemo(() => normalizeAppThemes({ rider: theme }).rider, [theme]);

  return (
    <div className="flex flex-col items-center">
      <div
        className="w-[300px] rounded-[2.4rem] border-[6px] border-slate-900 shadow-2xl overflow-hidden flex flex-col text-slate-900"
        style={{
          background: `linear-gradient(180deg, ${t.pageFrom} 0%, ${t.pageTo} 100%)`,
        }}
      >
        {/* Rider Gradient Header */}
        <div
          className="px-4 pt-3 pb-4 text-white"
          style={{
            background: `linear-gradient(155deg, ${t.primary} 0%, ${t.primaryStrong} 100%)`,
          }}
        >
          <div className="flex items-center justify-between text-[10px] font-semibold opacity-90 mb-2.5">
            <span>15:42</span>
            <span>GPS Active</span>
          </div>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] uppercase tracking-wider text-white/75 font-bold">
                Delivery Partner
              </p>
              <p className="text-sm font-extrabold">Today&apos;s Dispatch</p>
            </div>
            <div className="flex items-center gap-2">
              <span
                className="px-2.5 py-1 rounded-full text-[10px] font-bold text-white border border-white/25"
                style={{ backgroundColor: t.primary }}
              >
                ● Online
              </span>
              <span className="w-7 h-7 rounded-full bg-white/15 flex items-center justify-center">
                <Bell className="w-3.5 h-3.5 text-white" />
              </span>
            </div>
          </div>

          {/* Segmented Tabs */}
          <div className="mt-3 grid grid-cols-2 gap-1 p-1 rounded-xl bg-white/10 border border-white/15">
            <div
              className="py-1.5 rounded-lg bg-white text-center text-[10px] font-extrabold uppercase tracking-wider"
              style={{ color: t.primary }}
            >
              New Orders (2)
            </div>
            <div className="py-1.5 rounded-lg text-center text-[10px] font-bold uppercase tracking-wider text-white/80">
              Accepted (1)
            </div>
          </div>
        </div>

        {/* Content */}
        <div className="p-3.5 space-y-3 flex-1">
          {/* Payout Highlight */}
          <div
            className="rounded-2xl p-3 border flex items-center justify-between"
            style={{
              backgroundColor: t.primarySoft,
              borderColor: `${t.primary}30`,
            }}
          >
            <div>
              <p
                className="text-[10px] font-bold uppercase tracking-wider"
                style={{ color: t.primary }}
              >
                Estimated Earning
              </p>
              <p className="text-base font-black text-slate-900">₹85.00</p>
            </div>
            <span
              className="px-2.5 py-1 rounded-full text-[10px] font-bold text-white"
              style={{ backgroundColor: t.primary }}
            >
              2.4 km
            </span>
          </div>

          {/* Order Card */}
          <div
            className="rounded-2xl p-3 bg-white border shadow-xs space-y-2.5"
            style={{ borderColor: `${t.primary}28` }}
          >
            <div className="flex items-center gap-2.5">
              <div
                className="w-8 h-8 rounded-xl flex items-center justify-center text-white shrink-0"
                style={{ backgroundColor: t.primary }}
              >
                <Package className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold truncate">
                  Pickup • Ariston Cafe
                </p>
                <p className="text-[10px] text-slate-500 truncate">
                  Drop: Vijay Nagar Sector B
                </p>
              </div>
            </div>

            {/* Action Slider */}
            <div
              className="h-10 rounded-full p-1 flex items-center justify-between text-white"
              style={{ backgroundColor: t.primary }}
            >
              <span className="w-8 h-8 rounded-full bg-white flex items-center justify-center shadow-xs">
                <ChevronRight className="w-4 h-4" style={{ color: t.primary }} />
              </span>
              <span className="text-[11px] font-extrabold uppercase tracking-wider pr-4">
                Slide to Accept
              </span>
              <span className="w-4" />
            </div>
          </div>
        </div>

        {/* Floating Bottom Nav */}
        <div className="px-3 pb-3">
          <div
            className="rounded-2xl bg-white border px-2 py-2 flex items-center justify-around shadow-md"
            style={{ borderColor: `${t.primary}24` }}
          >
            {[
              { label: "Feed", icon: LayoutGrid, active: true },
              { label: "Orders", icon: Package, active: false },
              { label: "Pocket", icon: Wallet, active: false },
              { label: "History", icon: History, active: false },
              { label: "Profile", icon: User, active: false },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.label}
                  className="flex flex-col items-center gap-0.5 px-2 py-1 rounded-xl"
                  style={
                    item.active
                      ? { backgroundColor: t.primarySoft, color: t.primary }
                      : { color: "#64748b" }
                  }
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span className="text-[8px] font-bold uppercase">
                    {item.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ThemeSettings() {
  const [activeTab, setActiveTab] = useState("user");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [previewDark, setPreviewDark] = useState(false);

  const [savedThemes, setSavedThemes] = useState(() => normalizeAppThemes());
  const [draftThemes, setDraftThemes] = useState(() => normalizeAppThemes());

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        setLoading(true);
        const res = await adminAPI.getBusinessSettings();
        const settings = res?.data?.data || res?.data;
        if (!cancelled && settings) {
          const normalized = normalizeAppThemes(settings.appThemes);
          setSavedThemes(normalized);
          setDraftThemes(normalized);
          setCachedSettings({ ...(getCachedSettings() || {}), ...settings });
        }
      } catch (err) {
        if (!cancelled) {
          toast.error(
            err?.response?.data?.message || "Failed to load theme settings",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  const hasChanges = useMemo(
    () => JSON.stringify(draftThemes) !== JSON.stringify(savedThemes),
    [draftThemes, savedThemes],
  );

  const invalidField = useMemo(() => {
    for (const field of USER_COLOR_FIELDS) {
      if (!isValidHex(draftThemes.user[field.key])) {
        return { tab: "user", label: field.label, value: draftThemes.user[field.key] };
      }
    }
    for (const field of RIDER_COLOR_FIELDS) {
      if (!isValidHex(draftThemes.rider[field.key])) {
        return { tab: "rider", label: field.label, value: draftThemes.rider[field.key] };
      }
    }
    return null;
  }, [draftThemes]);

  const hasInvalidUser = useMemo(
    () => USER_COLOR_FIELDS.some((f) => !isValidHex(draftThemes.user[f.key])),
    [draftThemes.user],
  );
  const hasInvalidRider = useMemo(
    () => RIDER_COLOR_FIELDS.some((f) => !isValidHex(draftThemes.rider[f.key])),
    [draftThemes.rider],
  );

  const updateUserField = (key, value) => {
    setDraftThemes((prev) => ({
      ...prev,
      user: {
        ...prev.user,
        presetId: key === "presetId" ? value : "custom",
        [key]: value,
      },
    }));
  };

  const updateRiderField = (key, value) => {
    setDraftThemes((prev) => ({
      ...prev,
      rider: {
        ...prev.rider,
        presetId: key === "presetId" ? value : "custom",
        [key]: value,
      },
    }));
  };

  const applyUserPreset = (preset) => {
    setDraftThemes((prev) => ({
      ...prev,
      user: {
        ...preset.theme,
        defaultMode: prev.user.defaultMode,
        allowModeSwitch: prev.user.allowModeSwitch,
      },
    }));
  };

  const applyRiderPreset = (preset) => {
    setDraftThemes((prev) => ({
      ...prev,
      rider: { ...preset.theme },
    }));
  };

  const handleAutoMatchActive = () => {
    if (activeTab === "user") {
      if (!isValidHex(draftThemes.user.primary)) {
        toast.error("Enter a valid Primary hex color (#RRGGBB) first");
        return;
      }
      setDraftThemes((prev) => ({
        ...prev,
        user: deriveUserThemeFromPrimary(prev.user.primary, prev.user),
      }));
      toast.success("Generated matching User App shades from Primary color");
    } else {
      if (!isValidHex(draftThemes.rider.primary)) {
        toast.error("Enter a valid Rider Primary hex color (#RRGGBB) first");
        return;
      }
      setDraftThemes((prev) => ({
        ...prev,
        rider: deriveRiderThemeFromPrimary(prev.rider.primary, prev.rider),
      }));
      toast.success("Generated matching Rider App shades from Primary color");
    }
  };

  const handleResetTab = () => {
    setDraftThemes((prev) =>
      activeTab === "user"
        ? { ...prev, user: { ...DEFAULT_USER_THEME } }
        : { ...prev, rider: { ...DEFAULT_RIDER_THEME } },
    );
  };

  const handleSave = async () => {
    if (invalidField) {
      setActiveTab(invalidField.tab);
      toast.error(
        `Invalid hex color for "${invalidField.label}" (${invalidField.value || "empty"}). Use #RRGGBB with characters 0–9 and A–F.`,
      );
      return;
    }

    const normalized = normalizeAppThemes(draftThemes);
    try {
      setSaving(true);
      const res = await adminAPI.updateAppThemes({ appThemes: normalized });
      const serverThemes = normalizeAppThemes(
        res?.data?.data?.appThemes || normalized,
      );
      setSavedThemes(serverThemes);
      setDraftThemes(serverThemes);

      const serverSettings = res?.data?.data?.settings;
      const currentCached = getCachedSettings() || {};
      setCachedSettings({
        ...currentCached,
        ...(serverSettings || {}),
        appThemes: serverThemes,
      });

      toast.success("Theme saved and synced to User App & Rider App");
    } catch (err) {
      toast.error(
        err?.response?.data?.message || "Failed to save theme customization",
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="p-6 min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="flex items-center gap-3 text-slate-600 font-medium">
          <Loader2 className="w-5 h-5 animate-spin" />
          Loading app theme settings...
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 lg:p-6 bg-slate-50 min-h-screen">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Palette className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl lg:text-2xl font-bold text-slate-900">
                App Theme Customization
              </h1>
              <p className="text-sm text-slate-500 mt-0.5">
                Customize brand colors and appearance for both the Customer App
                and Rider Partner App across Web &amp; Mobile.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {hasChanges && (
              <button
                type="button"
                onClick={() => setDraftThemes(savedThemes)}
                disabled={saving}
                className="px-3.5 py-2 rounded-xl border border-slate-300 text-slate-700 text-sm font-medium hover:bg-slate-100 transition-colors"
              >
                Discard
              </button>
            )}
            <button
              type="button"
              onClick={handleResetTab}
              disabled={saving}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 text-slate-700 text-sm font-medium hover:bg-slate-100 transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              Reset {activeTab === "user" ? "User" : "Rider"}
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="flex items-center gap-2 px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold shadow-sm transition-colors disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              {saving ? "Publishing..." : "Save & Publish"}
            </button>
          </div>
        </div>

        {/* App Selector Tabs */}
        <div className="inline-flex p-1.5 rounded-2xl bg-white border border-slate-200 shadow-xs">
          <button
            type="button"
            onClick={() => setActiveTab("user")}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all ${
              activeTab === "user"
                ? "bg-slate-900 text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Smartphone className="w-4 h-4" />
            User App Theme
            <span
              className="w-3 h-3 rounded-full border border-white/40"
              style={{ backgroundColor: normalizeHex(draftThemes.user.primary, DEFAULT_USER_THEME.primary) }}
            />
            {hasInvalidUser && (
              <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-red-500 text-white">
                !
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("rider")}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all ${
              activeTab === "rider"
                ? "bg-slate-900 text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Truck className="w-4 h-4" />
            Rider App Theme
            <span
              className="w-3 h-3 rounded-full border border-white/40"
              style={{ backgroundColor: normalizeHex(draftThemes.rider.primary, DEFAULT_RIDER_THEME.primary) }}
            />
            {hasInvalidRider && (
              <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-red-500 text-white">
                !
              </span>
            )}
          </button>
        </div>

        {/* Main Grid */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Controls Column */}
          <div className="xl:col-span-7 space-y-6">
            {/* Presets Card */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Quick Theme Presets
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Pick a ready-made palette or customize individual colors
                    below.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {(activeTab === "user"
                  ? USER_THEME_PRESETS
                  : RIDER_THEME_PRESETS
                ).map((preset) => {
                  const selected =
                    activeTab === "user"
                      ? draftThemes.user.presetId === preset.id
                      : draftThemes.rider.presetId === preset.id;
                  const swatches =
                    activeTab === "user"
                      ? [
                          preset.theme.primary,
                          preset.theme.accent,
                          preset.theme.primaryDark,
                          preset.theme.softBg,
                        ]
                      : [
                          preset.theme.primary,
                          preset.theme.primaryStrong,
                          preset.theme.primarySoft,
                          preset.theme.bg,
                        ];

                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        activeTab === "user"
                          ? applyUserPreset(preset)
                          : applyRiderPreset(preset)
                      }
                      className={`text-left p-3.5 rounded-xl border transition-all relative ${
                        selected
                          ? "border-slate-900 bg-slate-50 ring-2 ring-slate-900/10"
                          : "border-slate-200 hover:border-slate-300 bg-white"
                      }`}
                    >
                      {selected && (
                        <span className="absolute top-2.5 right-2.5 w-5 h-5 rounded-full bg-slate-900 text-white flex items-center justify-center">
                          <Check className="w-3 h-3" />
                        </span>
                      )}
                      <div className="flex items-center gap-1.5 mb-2.5">
                        {swatches.map((hex, i) => (
                          <span
                            key={i}
                            className="w-5 h-5 rounded-full border border-slate-200 shadow-2xs"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                      <p className="text-sm font-bold text-slate-900 pr-6">
                        {preset.name}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                        {preset.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Color Palette Fine-Tuning */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Custom Brand Colors
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Use any custom hex code (#RRGGBB) or pick visually.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAutoMatchActive}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 transition-colors"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  Auto-match shades from Primary
                </button>
              </div>

              <div className="space-y-3">
                {activeTab === "user"
                  ? USER_COLOR_FIELDS.map((field) => (
                      <ColorField
                        key={field.key}
                        label={field.label}
                        hint={field.hint}
                        value={draftThemes.user[field.key]}
                        fallback={DEFAULT_USER_THEME[field.key]}
                        onChange={(val) => updateUserField(field.key, val)}
                      />
                    ))
                  : RIDER_COLOR_FIELDS.map((field) => (
                      <ColorField
                        key={field.key}
                        label={field.label}
                        hint={field.hint}
                        value={draftThemes.rider[field.key]}
                        fallback={DEFAULT_RIDER_THEME[field.key]}
                        onChange={(val) => updateRiderField(field.key, val)}
                      />
                    ))}
              </div>
            </div>

            {/* User Appearance Mode Policy (only on User tab) */}
            {activeTab === "user" && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Display Mode Policy (User App)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Configure default Light/Dark mode behavior for customers.
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  {[
                    { id: "system", label: "System", icon: Monitor },
                    { id: "light", label: "Light", icon: Sun },
                    { id: "dark", label: "Dark", icon: Moon },
                  ].map((opt) => {
                    const Icon = opt.icon;
                    const active = draftThemes.user.defaultMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setDraftThemes((prev) => ({
                            ...prev,
                            user: { ...prev.user, defaultMode: opt.id },
                          }))
                        }
                        className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-sm font-semibold transition-all ${
                          active
                            ? "border-slate-900 bg-slate-900 text-white"
                            : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      Allow users to switch Light / Dark mode
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      When disabled, all User App screens lock to the default mode
                      selected above.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(draftThemes.user.allowModeSwitch)}
                    onChange={(e) =>
                      setDraftThemes((prev) => ({
                        ...prev,
                        user: {
                          ...prev.user,
                          allowModeSwitch: e.target.checked,
                        },
                      }))
                    }
                    className="w-4 h-4 accent-slate-900 rounded cursor-pointer"
                  />
                </label>
              </div>
            )}
          </div>

          {/* Live Preview Column */}
          <div className="xl:col-span-5 xl:sticky xl:top-6 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
            <div className="text-center mb-4">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Live Mobile Preview
              </p>
              <h2 className="text-base font-bold text-slate-900 mt-0.5">
                {activeTab === "user"
                  ? "Customer User App"
                  : "Delivery Partner App"}
              </h2>
            </div>

            {activeTab === "user" ? (
              <UserPhonePreview
                theme={draftThemes.user}
                previewDark={previewDark}
                setPreviewDark={setPreviewDark}
              />
            ) : (
              <RiderPhonePreview theme={draftThemes.rider} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
