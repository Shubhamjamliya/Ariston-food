import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { brandLogo } from "@food/constants/brand";
import { getCachedSettings, getCompanyName } from "@food/utils/businessSettings";

/** Animated brand logo emblem for the customer delivery home banner. */
export default function BrandBannerLogo({ className = "mt-0.5" }) {
  const [logoUrl, setLogoUrl] = useState(() => getCachedSettings()?.logo?.url || brandLogo);
  const [companyName, setCompanyName] = useState(() => getCompanyName());

  useEffect(() => {
    const syncBrand = () => {
      setLogoUrl(getCachedSettings()?.logo?.url || brandLogo);
      setCompanyName(getCompanyName());
    };
    window.addEventListener("businessSettingsUpdated", syncBrand);
    return () => window.removeEventListener("businessSettingsUpdated", syncBrand);
  }, []);

  return (
    <motion.div
      key="brand-banner-logo"
      className={`relative inline-flex items-center justify-center ${className}`}
      initial={{ scale: 0.88, y: 8, opacity: 0 }}
      animate={{ scale: 1, y: 0, opacity: 1 }}
      transition={{ type: "spring", damping: 14, stiffness: 120 }}
    >
      {/* Soft breathing halo behind emblem */}
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-1.5 rounded-3xl bg-white/25 blur-xl"
        animate={{ opacity: [0.22, 0.45, 0.22], scale: [0.97, 1.04, 0.97] }}
        transition={{ duration: 4.5, repeat: Infinity, ease: "easeInOut" }}
      />

      {/* Gentle idle float + luminous glass sheen sweep */}
      <motion.div
        className="relative overflow-hidden inline-flex items-center justify-center rounded-2xl bg-[#B0BEB0]/95 px-7 py-2 shadow-xl border border-white/40 backdrop-blur-sm"
        animate={{ y: [0, -4, 0], scale: [1, 1.015, 1] }}
        transition={{ duration: 4.5, repeat: Infinity, ease: "easeInOut" }}
      >
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-16 -skew-x-12 bg-gradient-to-r from-transparent via-white/30 to-transparent"
          animate={{ x: ["-160%", "420%"] }}
          transition={{ duration: 1.4, repeat: Infinity, repeatDelay: 3.8, ease: "easeInOut" }}
        />

        <img
          src={logoUrl}
          alt={companyName}
          onError={(e) => {
            if (logoUrl !== brandLogo) {
              setLogoUrl(brandLogo);
            } else if (!e.currentTarget.src.endsWith(brandLogo)) {
              e.currentTarget.src = brandLogo;
            }
          }}
          className="relative z-10 h-[86px] sm:h-[96px] w-auto max-w-[290px] object-contain select-none"
        />
      </motion.div>
    </motion.div>
  );
}
