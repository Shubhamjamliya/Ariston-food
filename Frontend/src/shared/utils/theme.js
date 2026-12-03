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

export function resolveUserThemeDark(pref) {
  const normalized = String(pref ?? (typeof localStorage !== "undefined" ? localStorage.getItem("appTheme") : "") ?? "")
    .trim()
    .toLowerCase();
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
