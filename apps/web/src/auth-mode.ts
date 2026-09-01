export type WebAuthMode = "legacy" | "renewable";

export function resolveWebAuthMode(value: unknown): WebAuthMode {
  return value === "enabled" ? "renewable" : "legacy";
}

export const webAuthMode = resolveWebAuthMode(import.meta.env.VITE_AUTH_RENEWABLE_SESSIONS_MODE);
