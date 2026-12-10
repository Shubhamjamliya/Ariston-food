// The server address from VITE_API_BASE_URL. A build made with the developer's "localhost" address must not send real
// visitors to their own computer: on any other host the site's own /api/v1 is used instead.
const LOCAL = /\/\/(localhost|127\.0\.0\.1)([:/]|$)/

export function resolveApiBaseUrl() {
  const configured = String(import.meta.env?.VITE_API_BASE_URL || "").replace(/\/$/, "")
  if (typeof window === "undefined" || !LOCAL.test(configured)) return configured
  if (["localhost", "127.0.0.1"].includes(window.location.hostname)) return configured
  return `${window.location.origin}/api/v1`
}
