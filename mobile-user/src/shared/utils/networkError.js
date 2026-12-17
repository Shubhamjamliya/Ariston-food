// User-facing text for a request that got no response (no internet vs server unreachable).
export const NO_INTERNET_MESSAGE = "No internet connection. Please check your connection and try again."
export const SERVER_UNREACHABLE_MESSAGE = "Could not reach the server. Please try again in a moment."

export const getNetworkErrorMessage = () =>
  typeof navigator !== "undefined" && navigator.onLine === false ? NO_INTERNET_MESSAGE : SERVER_UNREACHABLE_MESSAGE
