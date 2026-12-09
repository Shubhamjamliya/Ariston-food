import { useEffect, useRef, useState } from "react";
import { Settings, Loader2, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { adminAPI } from "@food/api";
import { Card, CardHeader, CardTitle, CardContent } from "@food/components/ui/card";
import { Label } from "@food/components/ui/label";
import { Switch } from "@food/components/ui/switch";
import { usePlatformMode } from "@food/hooks/usePlatformMode";
import { setCachedSettings, getCachedSettings } from "@food/utils/businessSettings";

const CUSTOMIZATION_TOGGLES = [
  {
    key: "cod_enabled",
    label: "Global COD",
    description:
      "COD for delivery and dining orders (not takeaway).",
    defaultValue: true,
  },
  {
    key: "takeaway_cod_enabled",
    label: "Takeaway COD",
    description:
      "COD for takeaway orders.",
    defaultValue: true,
  },
  {
    key: "delivery_cod_enabled",
    label: "Delivery COD",
    description:
      "COD for delivery orders.",
    defaultValue: true,
  },
  {
    key: "dining_cod_enabled",
    label: "Dining COD",
    description:
      "COD for dining orders.",
    defaultValue: true,
  },
  {
    key: "wallet_payment_enabled",
    label: "Wallet Payment",
    description:
      "Wallet payment option at checkout.",
    defaultValue: true,
  },
  {
    key: "online_payment_enabled",
    label: "Online Payment",
    description:
      "Razorpay online payment at checkout.",
    defaultValue: true,
  },
  {
    key: "default_location_enabled",
    label: "Default Location Mode",
    description:
      "Skips location permission and uses Indore for all users.",
    defaultValue: false,
  },
  {
    key: "cod_blocking_feature_enabled",
    label: "Global COD Blocked",
    description:
      "Blocks COD for users after 4 COD cancellations in a row.",
    defaultValue: true,
  },
  {
    key: "combo_offers_enabled",
    label: "Combo Offers",
    description:
      "Shows Combo Offers on the user home page and restaurant pages.",
    defaultValue: true,
  },
  {
    key: "maintenance_mode_enabled",
    label: "Under Maintenance",
    description:
      "Shows the maintenance screen in user, restaurant and delivery apps.",
    defaultValue: false,
  },
  {
    key: "delivery_refer_earn_enabled",
    label: "Delivery Refer & Earn",
    description:
      "Shows Refer & Earn in the delivery app. When OFF, it is hidden and no rewards are paid.",
    defaultValue: true,
  },
  {
    key: "diamond_membership_enabled",
    label: "Diamond Membership",
    description:
      "Shows Ariston Cafe Diamond in the user app (Join button, member card, cart savings). When OFF it is hidden and no Diamond discount is applied.",
    defaultValue: true,
  },
  {
    key: "driver_simulation_enabled",
    label: "Testing simulation for driver",
    description:
      "Testing only: shows the route simulation button on the rider feed. Keep OFF on live.",
    defaultValue: false,
  },
];

const getAdminToastOffsetPx = () => {
  try {
    if (typeof window === "undefined") return 0;
    if (window.innerWidth < 1024) return 0;

    const raw = localStorage.getItem("admin_sidebar_state");
    const isCollapsed = raw ? Boolean(JSON.parse(raw)?.isCollapsed) : false;
    return isCollapsed ? 40 : 160; 
  } catch {
    return 0;
  }
};

export default function CustomizationSettings() {
  const [loading, setLoading] = useState(true);
  const [savingByKey, setSavingByKey] = useState({});
  const loadToastShownRef = useRef(false);
  const inFlightReqRef = useRef({}); 
  const unlockTimersRef = useRef({}); 
  const [settings, setSettings] = useState(() => {
    const initial = {};
    for (const t of CUSTOMIZATION_TOGGLES) initial[t.key] = t.defaultValue;
    return initial;
  });

  useEffect(() => {
    let cancelled = false;

    const loadSettings = async () => {
      try {
        setLoading(true);
        const res = await adminAPI.getCustomizationSettings();
        if (!cancelled) {
          const next = {};
          const data = res?.data?.data || {};
          for (const t of CUSTOMIZATION_TOGGLES) {
            next[t.key] = data[t.key] !== undefined ? data[t.key] : t.defaultValue;
          }
          setSettings(next);
        }
      } catch (_error) {
        if (!cancelled) {
          if (!loadToastShownRef.current) {
            loadToastShownRef.current = true;
            toast.error("Failed to load customization settings", {
              duration: 2000,
              style: {
                width: "fit-content",
                maxWidth: "calc(100vw - 32px)",
                marginLeft: `${getAdminToastOffsetPx()}px`,
              },
            });
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadSettings();
    return () => {
      cancelled = true;
      try {
        for (const k of Object.keys(unlockTimersRef.current || {})) {
          if (unlockTimersRef.current[k]) clearTimeout(unlockTimersRef.current[k]);
        }
      } catch {}
    };
  }, []);

  const handleToggle = async (key, checked) => {
    const prevValue = settings[key];
    setSettings((prev) => ({ ...prev, [key]: checked }));

    const requestId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    inFlightReqRef.current[key] = requestId;
    setSavingByKey((prev) => ({ ...prev, [key]: true }));

    if (unlockTimersRef.current[key]) clearTimeout(unlockTimersRef.current[key]);
    unlockTimersRef.current[key] = setTimeout(() => {
      if (inFlightReqRef.current[key] === requestId) {
        inFlightReqRef.current[key] = null;
        setSavingByKey((prev) => ({ ...prev, [key]: false }));
      }
    }, 6000);

    const meta = CUSTOMIZATION_TOGGLES.find((t) => t.key === key);
    const label = meta?.label || key;

    toast.success(`${label} ${checked ? "ON" : "OFF"}`, {
      duration: 2000,
      style: {
        width: "fit-content",
        maxWidth: "calc(100vw - 32px)",
        marginLeft: `${getAdminToastOffsetPx()}px`,
      },
    });

    try {
      await adminAPI.updateCustomizationSettings({ [key]: checked });
      try {
        const raw = localStorage.getItem("ariston_customization_settings");
        const parsed = raw ? JSON.parse(raw) : {};
        localStorage.setItem(
          "ariston_customization_settings",
          JSON.stringify({ ...parsed, [key]: checked })
        );
      } catch {
        /* ignore */
      }
      window.dispatchEvent(
        new CustomEvent("customizationSettingsChanged", {
          detail: { key, checked, settings: { ...settings, [key]: checked } },
        })
      );

      if (key === "maintenance_mode_enabled") {
        window.dispatchEvent(
          new CustomEvent("maintenanceModeChanged", {
            detail: { enabled: checked === true },
          })
        );
      }
    } catch (_error) {
      setSettings((prev) => ({ ...prev, [key]: prevValue }));
      toast.error("Failed to update setting", {
        duration: 2000,
        style: {
          width: "fit-content",
          maxWidth: "calc(100vw - 32px)",
          marginLeft: `${getAdminToastOffsetPx()}px`,
        },
      });
    } finally {
      if (inFlightReqRef.current[key] === requestId) {
        inFlightReqRef.current[key] = null;
        setSavingByKey((prev) => ({ ...prev, [key]: false }));
      }
      if (unlockTimersRef.current[key]) {
        clearTimeout(unlockTimersRef.current[key]);
        unlockTimersRef.current[key] = null;
      }
    }
  };

  const { isSingleVendor } = usePlatformMode();
  const [switchingMode, setSwitchingMode] = useState(false);

  // ON = multi-vendor marketplace, OFF = single vendor (Ariston Cafe). Same call the header button used to make.
  const handleToggleMultiVendor = async (checked) => {
    if (switchingMode) return;
    const targetMode = checked ? "marketplace" : "single_vendor";
    try {
      setSwitchingMode(true);
      const res = await adminAPI.updatePlatformMode(targetMode);
      const newMode = res?.data?.data?.platformMode || targetMode;
      const currentCached = getCachedSettings() || {};
      setCachedSettings({
        ...currentCached,
        platformMode: newMode,
        defaultRestaurantId: res?.data?.data?.defaultRestaurantId || currentCached.defaultRestaurantId,
      });
      toast.success(newMode === "single_vendor" ? "Single-Vendor Mode (Ariston Cafe) ON" : "Multi-Vendor Marketplace ON");
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to switch platform mode");
    } finally {
      setSwitchingMode(false);
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div>
        <div className="inline-flex items-center">
          <h1 className="text-3xl font-bold text-neutral-900 dark:text-white flex items-center gap-2">
            <Settings className="w-7 h-7 text-neutral-800 dark:text-neutral-200" />
            Customization Settings
          </h1>
        </div>
        <p className="text-neutral-600 dark:text-neutral-400 mt-1">Control global customization toggles for the platform.</p>
      </div>

      <Card className="dark:bg-[#1a1a1a] dark:border-neutral-800">
        <CardHeader>
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-5 h-5 text-neutral-700 dark:text-neutral-300" />
            <CardTitle className="dark:text-white">Manage All Toggles Here</CardTitle>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
            <div className="flex items-start justify-between gap-3 p-3 border rounded-lg bg-neutral-50/50 dark:bg-neutral-900/50 dark:border-neutral-800">
              <div className="space-y-0.5">
                <Label className="text-sm font-semibold dark:text-neutral-200">Multi-vendor marketplace</Label>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-snug">
                  On: many restaurants (marketplace). Off: single vendor, only Ariston Cafe.
                </p>
              </div>
              <div className="shrink-0 pt-0.5">
                <Switch
                  checked={!isSingleVendor}
                  onCheckedChange={handleToggleMultiVendor}
                  disabled={switchingMode}
                  className="scale-90 data-[state=checked]:bg-[#16a34a] data-[state=unchecked]:bg-zinc-400 shadow-sm"
                />
              </div>
            </div>
            {CUSTOMIZATION_TOGGLES.map((t) => (
              <div
                key={t.key}
                className="flex items-start justify-between gap-3 p-3 border rounded-lg bg-neutral-50/50 dark:bg-neutral-900/50 dark:border-neutral-800"
              >
                <div className="space-y-0.5">
                  <Label className="text-sm font-semibold dark:text-neutral-200">{t.label}</Label>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-snug">{t.description}</p>
                </div>
                <div className="shrink-0 pt-0.5">
                  {loading ? (
                    <Loader2 className="w-5 h-5 animate-spin text-neutral-400" />
                  ) : (
                    <Switch
                      checked={settings[t.key] === true}
                      onCheckedChange={(checked) => handleToggle(t.key, checked)}
                      disabled={savingByKey[t.key] === true}
                      className="scale-90 data-[state=checked]:bg-[#16a34a] data-[state=unchecked]:bg-zinc-400 shadow-sm"
                    />
                  )}
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
