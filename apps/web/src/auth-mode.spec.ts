import { describe, expect, it } from "vitest";
import {
  renewablePilotPreferenceKey,
  resolveWebAuthMode,
  type WebAuthPilotEnvironment,
} from "./auth-mode";

function pilotEnvironment(
  currentUrl = "https://barrels.example/app",
  initial: Record<string, string> = {},
): {
  environment: WebAuthPilotEnvironment;
  replaced: string[];
  values: Map<string, string>;
} {
  const values = new Map(Object.entries(initial));
  const replaced: string[] = [];
  return {
    environment: {
      currentUrl,
      replaceUrl: (url) => replaced.push(url),
      storage: {
        getItem: (key) => values.get(key) ?? null,
        removeItem: (key) => void values.delete(key),
        setItem: (key, value) => void values.set(key, value),
      },
    },
    replaced,
    values,
  };
}

describe("dormant Web renewable auth flag", () => {
  it.each([undefined, null, "", "disabled", "true", "ENABLED", " enabled "])(
    "keeps legacy auth for %s",
    (value) => {
      expect(resolveWebAuthMode(value)).toBe("legacy");
    },
  );

  it("enables renewable auth only for the exact explicit value", () => {
    expect(resolveWebAuthMode("enabled")).toBe("renewable");
  });

  it("keeps a pilot build legacy without an explicit browser preference", () => {
    const pilot = pilotEnvironment();

    expect(resolveWebAuthMode("pilot", pilot.environment)).toBe("legacy");
    expect(pilot.values.size).toBe(0);
    expect(pilot.replaced).toEqual([]);
  });

  it("opts one browser into pilot mode, stores only a boolean marker, and removes the query", () => {
    const pilot = pilotEnvironment("https://barrels.example/app?renewablePilot=1&view=queue#today");

    expect(resolveWebAuthMode("pilot", pilot.environment)).toBe("renewable");
    expect(Object.fromEntries(pilot.values)).toEqual({ [renewablePilotPreferenceKey]: "1" });
    expect(pilot.replaced).toEqual(["/app?view=queue#today"]);

    const nextLoad = pilotEnvironment("https://barrels.example/app", {
      [renewablePilotPreferenceKey]: "1",
    });
    expect(resolveWebAuthMode("pilot", nextLoad.environment)).toBe("renewable");
  });

  it("clears pilot opt-in explicitly and removes its query marker", () => {
    const pilot = pilotEnvironment("https://barrels.example/app?renewablePilot=0#today", {
      [renewablePilotPreferenceKey]: "1",
    });

    expect(resolveWebAuthMode("pilot", pilot.environment)).toBe("legacy");
    expect(pilot.values.size).toBe(0);
    expect(pilot.replaced).toEqual(["/app#today"]);
  });

  it.each(["yes", "true", "", "1&renewablePilot=1"])(
    "fails closed and clears malformed pilot query %s",
    (query) => {
      const pilot = pilotEnvironment(`https://barrels.example/app?renewablePilot=${query}`, {
        [renewablePilotPreferenceKey]: "1",
      });

      expect(resolveWebAuthMode("pilot", pilot.environment)).toBe("legacy");
      expect(pilot.values.size).toBe(0);
      expect(pilot.replaced).toEqual(["/app"]);
    },
  );

  it("does not process pilot controls outside the exact pilot build mode", () => {
    for (const mode of [undefined, "disabled", "unknown"] as const) {
      const pilot = pilotEnvironment("https://barrels.example/app?renewablePilot=1");
      expect(resolveWebAuthMode(mode, pilot.environment)).toBe("legacy");
      expect(pilot.values.size).toBe(0);
      expect(pilot.replaced).toEqual([]);
    }
  });

  it("fails safely to legacy when browser storage cannot be used", () => {
    const pilot = pilotEnvironment("https://barrels.example/app?renewablePilot=1");
    pilot.environment.storage.setItem = () => {
      throw new Error("storage unavailable");
    };

    expect(resolveWebAuthMode("pilot", pilot.environment)).toBe("legacy");
    expect(pilot.replaced).toEqual([]);
  });
});
