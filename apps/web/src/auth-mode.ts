export type WebAuthMode = "legacy" | "renewable";

export const renewablePilotPreferenceKey = "barrels.auth.renewable-pilot";

export interface WebAuthPilotEnvironment {
  currentUrl: string;
  replaceUrl(url: string): void;
  storage: Pick<Storage, "getItem" | "removeItem" | "setItem">;
}

function pilotPreference(environment: WebAuthPilotEnvironment | undefined): boolean {
  if (!environment) return false;

  try {
    const url = new URL(environment.currentUrl);
    const queryValues = url.searchParams.getAll("renewablePilot");
    if (queryValues.length > 0) {
      const enabled = queryValues.length === 1 && queryValues[0] === "1";
      if (enabled) environment.storage.setItem(renewablePilotPreferenceKey, "1");
      else environment.storage.removeItem(renewablePilotPreferenceKey);

      url.searchParams.delete("renewablePilot");
      environment.replaceUrl(`${url.pathname}${url.search}${url.hash}`);
      return enabled;
    }

    const stored = environment.storage.getItem(renewablePilotPreferenceKey);
    if (stored === "1") return true;
    if (stored !== null) environment.storage.removeItem(renewablePilotPreferenceKey);
  } catch {
    try {
      environment.storage.removeItem(renewablePilotPreferenceKey);
    } catch {
      // Storage is an optional pilot control. Any failure remains safely legacy.
    }
  }
  return false;
}

export function resolveWebAuthMode(
  value: unknown,
  environment?: WebAuthPilotEnvironment,
): WebAuthMode {
  if (value === "enabled") return "renewable";
  if (value === "pilot" && pilotPreference(environment)) return "renewable";
  return "legacy";
}

function currentBrowserEnvironment(): WebAuthPilotEnvironment | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return {
      currentUrl: window.location.href,
      replaceUrl: (url) => window.history.replaceState(window.history.state, "", url),
      storage: window.localStorage,
    };
  } catch {
    return undefined;
  }
}

const configuredWebAuthMode = import.meta.env.VITE_AUTH_RENEWABLE_SESSIONS_MODE;
export const webAuthMode = resolveWebAuthMode(
  configuredWebAuthMode,
  configuredWebAuthMode === "pilot" ? currentBrowserEnvironment() : undefined,
);
