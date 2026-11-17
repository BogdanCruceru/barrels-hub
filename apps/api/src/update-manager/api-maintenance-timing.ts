/** Admission and assisted execution are different deadlines. Neither renews a session. */
export const API_ASSISTED_COMMAND_MS = 10 * 60_000;
export const API_ASSISTED_DRAIN_MS = 60_000;
// Includes identity/preflight time before handing over the full command budget.
export const API_ASSISTED_SESSION_MIN_MS = 12 * 60_000;
export const hasAssistedSessionBudget = (expiresAt: number | undefined, now = Date.now()) =>
  Number.isSafeInteger(expiresAt) && expiresAt! >= now + API_ASSISTED_SESSION_MIN_MS;

export const API_NATIVE_DESKTOP_SESSION_MS = 25 * 60_000;
export const API_ADMISSION_MS = 2 * 60_000;
export const API_OPERATION_AUTHORIZATION_MS = 90 * 60_000;
