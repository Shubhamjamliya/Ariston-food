/**
 * Browser-safe settings saved in Admin > Env Managements (Google Maps key, Firebase web config).
 * Cached in localStorage; the build-time VITE_* value is used when the server has none.
 * A changed value applies from the next page load, so SDKs never see two keys in one session.
 */
import { API_BASE_URL } from "./api/config.js";

const CACHE_KEY = "public_env_v1";
const FIRST_LOAD_TIMEOUT_MS = 3000;

const readCache = () => {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
  } catch {
    return null;
  }
};

const cached = readCache();
let values = cached || {};

export const publicEnv = (key, fallback = "") =>
  String(values[key] || fallback || "").trim().replace(/^['"]|['"]$/g, "");

const refresh = async () => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FIRST_LOAD_TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE_URL || "/api/v1"}/food/public/env`, { signal: controller.signal });
    if (!res.ok) return;
    const data = (await res.json())?.data;
    if (!data) return;
    localStorage.setItem(CACHE_KEY, JSON.stringify(data));
    if (!cached) values = data;
  } catch {
    /* offline or server down: keep the cached / build-time values */
  } finally {
    clearTimeout(timer);
  }
};

/** Resolves at once when settings are cached; a first visit waits for them (max 3s). */
export const loadPublicEnv = () => {
  const request = refresh();
  return cached ? Promise.resolve() : request;
};
