import { describe, expect, it } from "vitest";
import { emptyLoginCredentials } from "./LoginPage";

describe("LoginPage migration safety", () => {
  it("does not prefill a demo username, PIN, email, or password", () => {
    expect(emptyLoginCredentials).toEqual({ identifier: "", secret: "" });
  });
});
