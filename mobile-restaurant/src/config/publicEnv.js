// Firebase settings saved in Admin > Env Managements, read from the server when the app starts.
// The last copy is kept on the phone, so later starts do not wait for the network.
import { ENV, API_BASE_URL } from './env';

const CACHE_KEY = 'public_env_v1';
const TIMEOUT_MS = 4000;

const apply = (data) => {
  Object.keys(ENV)
    .filter((key) => key.startsWith('VITE_FIREBASE_') && data?.[key])
    .forEach((key) => {
      ENV[key] = String(data[key]).trim();
    });
};

const refresh = async () => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE_URL}/food/public/env`, { signal: controller.signal });
    if (!res.ok) return;
    const data = (await res.json())?.data;
    if (!data) return;
    localStorage.setItem(CACHE_KEY, JSON.stringify(data));
    apply(data);
  } catch {
    // offline or server down: keep the saved values
  } finally {
    clearTimeout(timer);
  }
};

/** Call after hydrateStorage(). Only the first start waits for the server. Never rejects. */
export const loadPublicEnv = () => {
  let cached = null;
  try {
    cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
  } catch {
    cached = null;
  }
  apply(cached);
  const request = refresh();
  return cached ? Promise.resolve() : request;
};
