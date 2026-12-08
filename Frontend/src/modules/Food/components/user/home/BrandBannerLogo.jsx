import { motion } from "framer-motion";
import { brandLogo } from "@food/constants/brand";
import { getCompanyName } from "@food/utils/businessSettings";

/** Animated brand logo emblem for the customer delivery home banner. */
export default function BrandBannerLogo({ className = "mt-0.5" }) {
  const companyName = getCompanyName();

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
        className="relative overflow-hidden inline-flex items-center justify-center rounded-2xl bg-[#850D22] p-1.5 shadow-xl border border-white/35"
        animate={{ y: [0, -4, 0], scale: [1, 1.015, 1] }}
        transition={{ duration: 4.5, repeat: Infinity, ease: "easeInOut" }}
      >
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-16 -skew-x-12 bg-gradient-to-r from-transparent via-white/25 to-transparent"
          animate={{ x: ["-160%", "420%"] }}
          transition={{ duration: 1.4, repeat: Infinity, repeatDelay: 3.8, ease: "easeInOut" }}
        />

        <img
          src={brandLogo}
          alt={companyName}
          className="relative z-10 h-[88px] sm:h-[98px] w-[88px] sm:w-[98px] rounded-xl object-contain select-none"
        />
      </motion.div>
    </motion.div>
  );
}
