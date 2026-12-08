export function isUserThemeRoute(pathname = "") {
  const path = String(pathname || "").toLowerCase();
  if (
    path.startsWith("/admin") ||
    path.startsWith("/food/admin") ||
    path.startsWith("/food/restaurant") ||
    path.startsWith("/restaurant") ||
    path.startsWith("/food/delivery") ||
    path.startsWith("/delivery") ||
    path.includes("/auth/")
  ) {
    return false;
  }
  return true;
}

function readAdminUserThemePolicy() {
  try {
    if (typeof localStorage === "undefined") return { defaultMode: "system", allowModeSwitch: true };
    const raw = localStorage.getItem("foodie_business_settings");
    if (!raw) return { defaultMode: "system", allowModeSwitch: true };
    const parsed = JSON.parse(raw);
    const u = parsed?.appThemes?.user || {};
    const dm = String(u.defaultMode || "system").trim().toLowerCase();
    return {
      defaultMode: dm === "dark" || dm === "light" || dm === "system" ? dm : "system",
      allowModeSwitch: typeof u.allowModeSwitch === "boolean" ? u.allowModeSwitch : true,
    };
  } catch {
    return { defaultMode: "system", allowModeSwitch: true };
  }
}

export function resolveUserThemeDark(pref) {
  const policy = readAdminUserThemePolicy();
  const rawSaved = typeof localStorage !== "undefined" ? localStorage.getItem("appTheme") : "";
  const effectivePref = !policy.allowModeSwitch
    ? policy.defaultMode
    : (pref ?? (rawSaved || policy.defaultMode));
  const normalized = String(effectivePref || "").trim().toLowerCase();
  if (normalized === "dark") return true;
  if (normalized === "light") return false;
  return Boolean(typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
}

export function syncDocumentTheme(pathname, pref) {
  if (typeof document === "undefined") return;
  const activePath = pathname ?? (typeof window !== "undefined" ? window.location.pathname : "");
  const shouldBeDark = isUserThemeRoute(activePath) && resolveUserThemeDark(pref);
  document.documentElement.classList.toggle("dark", shouldBeDark);
}
