import { describe, expect, it } from "vitest";
import { resolveWebAuthMode } from "./auth-mode";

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
});
