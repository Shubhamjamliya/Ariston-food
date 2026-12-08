import { initializeApp, getApps } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getDatabase } from 'firebase/database';

const firebaseConfig = {
  apiKey: globalThis.__ENV__.VITE_FIREBASE_API_KEY || "",
  authDomain: globalThis.__ENV__.VITE_FIREBASE_AUTH_DOMAIN || "",
  projectId: globalThis.__ENV__.VITE_FIREBASE_PROJECT_ID || "",
  appId: globalThis.__ENV__.VITE_FIREBASE_APP_ID || "",
  messagingSenderId: globalThis.__ENV__.VITE_FIREBASE_MESSAGING_SENDER_ID || "",
  storageBucket: globalThis.__ENV__.VITE_FIREBASE_STORAGE_BUCKET || "",
  measurementId: globalThis.__ENV__.VITE_FIREBASE_MEASUREMENT_ID || "",
  databaseURL: globalThis.__ENV__.VITE_FIREBASE_DATABASE_URL || ""
};

// Internal state
let app;
let firebaseAuth = null;
let googleProvider = null;
let firebaseRealtimeDb = null;

/**
 * Ensures Firebase app is initialized but stays silent.
 */
function initializeBaseApp() {
  if (app) return app;
  // Use the [DEFAULT] app only: the push-messaging app is created under its own name without a
  // databaseURL, and picking it made live tracking use the wrong (default-region) database.
  const existingDefault = getApps().find((a) => a.name === '[DEFAULT]');
  app = existingDefault || initializeApp(firebaseConfig);
  return app;
}

/**
 * Get the initialized Firebase Auth instance lazily.
 */
export function getFirebaseAuth() {
  if (!firebaseAuth) {
    const firebaseApp = initializeBaseApp();
    firebaseAuth = getAuth(firebaseApp);
  }
  return firebaseAuth;
}

/**
 * Get the initialized Google Auth Provider lazily.
 */
export function getGoogleAuthProvider() {
  if (!googleProvider) {
    googleProvider = new GoogleAuthProvider();
  }
  return googleProvider;
}

/**
 * Legacy support: ensuring Firebase is initialized.
 * Now it only initializes the basic App and Realtime DB if requested.
 * Auth initialization is skipped by default to avoid stale 'getProjectConfig' calls.
 */
export function ensureFirebaseInitialized(options = {}) {
  const { enableAuth = false, enableRealtimeDb = true } = options;
  const firebaseApp = initializeBaseApp();

  if (enableAuth) {
    getFirebaseAuth();
  }

  if (enableRealtimeDb && !firebaseRealtimeDb) {
    firebaseRealtimeDb = getDatabase(firebaseApp);
  }
  
  return firebaseApp;
}

// Proxies for export
export { app as firebaseApp, firebaseAuth, googleProvider, firebaseRealtimeDb };
