import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import {
  evaluateRenewableSessionRequest,
  InvalidSessionHttpValueError,
  parseRefreshCookieHeader,
  REFRESH_COOKIE_NAME,
  RENEWABLE_SESSION_HEADER_NAME,
  RENEWABLE_SESSION_HEADER_VALUE,
  renewableAuthResponseHeaders,
  serializeClearedRefreshCookie,
  serializeRefreshCookie,
} from "./session-http.policy";

const allowedOrigin = "https://barrels.example.test";
const activation = {
  isAllowedOrigin: (origin: unknown) => origin === allowedOrigin,
};

function validRequest() {
  return {
    contentType: "application/json",
    method: "POST",
    origin: allowedOrigin,
    secFetchSite: "same-origin",
    sessionHeader: RENEWABLE_SESSION_HEADER_VALUE,
  } as const;
}

describe("renewable request policy", () => {
  it("accepts only the complete approved same-origin JSON POST contract", () => {
    expect(RENEWABLE_SESSION_HEADER_NAME).toBe("X-Barrels-Session");
    expect(evaluateRenewableSessionRequest(validRequest(), activation)).toEqual({
      status: "allowed",
    });
    expect(
      evaluateRenewableSessionRequest(
        { ...validRequest(), contentType: "application/json; charset=utf-8" },
        activation,
      ),
    ).toEqual({ status: "allowed" });
    expect(
      evaluateRenewableSessionRequest(
        { ...validRequest(), contentType: "Application/JSON ; Charset=UTF-8" },
        activation,
      ),
    ).toEqual({ status: "allowed" });
    expect(
      evaluateRenewableSessionRequest({ ...validRequest(), secFetchSite: undefined }, activation),
    ).toEqual({ status: "allowed" });
  });

  it.each(["GET", "PUT", "PATCH", "DELETE", "post", undefined])("rejects method %s", (method) => {
    expect(evaluateRenewableSessionRequest({ ...validRequest(), method }, activation)).toEqual({
      reason: "method",
      status: "rejected",
    });
  });

  it.each([
    undefined,
    "",
    "null",
    "https://barrels.example.test.attacker.test",
    "https://attacker-barrels.example.test",
    [allowedOrigin],
  ])("rejects missing, ambiguous, or unlisted Origin %s", (origin) => {
    expect(evaluateRenewableSessionRequest({ ...validRequest(), origin }, activation)).toEqual({
      reason: "origin",
      status: "rejected",
    });
  });

  it.each([undefined, "", "renewable-v2", " renewable-v1", [RENEWABLE_SESSION_HEADER_VALUE]])(
    "rejects custom header %s",
    (sessionHeader) => {
      expect(
        evaluateRenewableSessionRequest({ ...validRequest(), sessionHeader }, activation),
      ).toEqual({ reason: "session_header", status: "rejected" });
    },
  );

  it.each([
    undefined,
    "",
    "application/x-www-form-urlencoded",
    "multipart/form-data",
    "text/plain",
    "application/json; charset=iso-8859-1",
    "application/json; boundary=value",
    "application/json, application/json",
    ["application/json", "application/json"],
  ])("rejects content type %s", (contentType) => {
    expect(evaluateRenewableSessionRequest({ ...validRequest(), contentType }, activation)).toEqual(
      { reason: "content_type", status: "rejected" },
    );
  });

  it.each(["same-site", "cross-site", "none", "unknown", ["same-origin"]])(
    "rejects Sec-Fetch-Site %s",
    (secFetchSite) => {
      expect(
        evaluateRenewableSessionRequest({ ...validRequest(), secFetchSite }, activation),
      ).toEqual({ reason: "fetch_site", status: "rejected" });
    },
  );

  it("returns only stable non-sensitive rejection data", () => {
    const attackerInput = "https://private-user:private-password@attacker.test";
    const result = evaluateRenewableSessionRequest(
      { ...validRequest(), origin: attackerInput },
      activation,
    );

    expect(`${JSON.stringify(result)} ${inspect(result)}`).not.toContain(attackerInput);
  });
});

describe("refresh cookie serialization", () => {
  it("serializes the exact host-only cookie contract and floors Max-Age", () => {
    const header = serializeRefreshCookie("rt1.k1.TEST_ONLY_COOKIE_VALUE", {
      absoluteExpiresAt: "2030-01-01T00:30:00.000Z",
      idleExpiresAt: "2030-01-01T00:15:00.000Z",
      now: "2030-01-01T00:00:00.999Z",
      tokenExpiresAt: "2030-01-01T00:15:00.000Z",
    });

    expect(header).toBe(
      "__Host-barrels_refresh=rt1.k1.TEST_ONLY_COOKIE_VALUE; Max-Age=899; " +
        "Expires=Tue, 01 Jan 2030 00:15:00 GMT; Path=/; HttpOnly; Secure; SameSite=Lax",
    );
    expect(header).not.toContain("Domain=");
  });

  it("uses non-negative Max-Age when the exact token expiry has passed", () => {
    const header = serializeRefreshCookie("rt1.k1.TEST_ONLY_COOKIE_VALUE", {
      absoluteExpiresAt: "2030-01-01T00:30:00.000Z",
      idleExpiresAt: "2030-01-01T00:15:00.000Z",
      now: "2030-01-01T00:15:01.000Z",
      tokenExpiresAt: "2030-01-01T00:15:00.000Z",
    });

    expect(header).toContain("Max-Age=0;");
    expect(header).toContain("Expires=Tue, 01 Jan 2030 00:15:00 GMT;");
  });

  it("fails closed if token expiry exceeds either repository family bound", () => {
    const lifetime = {
      absoluteExpiresAt: "2030-01-01T00:30:00.000Z",
      idleExpiresAt: "2030-01-01T00:10:00.000Z",
      now: "2030-01-01T00:00:00.000Z",
      tokenExpiresAt: "2030-01-01T00:15:00.000Z",
    };

    expect(() => serializeRefreshCookie("rt1.k1.TEST_ONLY_COOKIE_VALUE", lifetime)).toThrow(
      InvalidSessionHttpValueError,
    );
  });

  it.each(["line\nbreak", "semicolon;value", "comma,value", "space value", ""])(
    "rejects unsafe cookie value without echoing it: %s",
    (value) => {
      try {
        serializeRefreshCookie(value, {
          absoluteExpiresAt: "2030-01-01T00:30:00.000Z",
          idleExpiresAt: "2030-01-01T00:15:00.000Z",
          now: "2030-01-01T00:00:00.000Z",
          tokenExpiresAt: "2030-01-01T00:15:00.000Z",
        });
        throw new Error("Cookie value should have been rejected.");
      } catch (error) {
        expect(error).toBeInstanceOf(InvalidSessionHttpValueError);
        if (value) {
          expect(`${String(error)} ${JSON.stringify(error)} ${inspect(error)}`).not.toContain(
            value,
          );
        }
      }
    },
  );

  it("clears with the identical host-only scope", () => {
    expect(serializeClearedRefreshCookie()).toBe(
      "__Host-barrels_refresh=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; " +
        "Path=/; HttpOnly; Secure; SameSite=Lax",
    );
    expect(serializeClearedRefreshCookie()).not.toContain("Domain=");
  });
});

describe("refresh cookie parsing", () => {
  it("finds exactly one opaque refresh cookie while ignoring valid unrelated cookies", () => {
    const rawCredential = "rt1.k1.TEST_ONLY_COOKIE_VALUE";
    const result = parseRefreshCookieHeader(
      `theme=dark; ${REFRESH_COOKIE_NAME}=${rawCredential}; locale=ro-RO`,
    );

    expect(result.status).toBe("found");
    if (result.status !== "found") throw new Error("Refresh cookie was not found.");
    expect(result.credential.reveal()).toBe(rawCredential);
    expect(Object.keys(result.credential)).toEqual([]);
    expect(`${JSON.stringify(result)} ${inspect(result)}`).not.toContain(rawCredential);
  });

  it.each([undefined, "", "theme=dark"])(
    "handles missing refresh cookie generically: %s",
    (value) => {
      expect(parseRefreshCookieHeader(value)).toEqual({ status: "missing" });
    },
  );

  it.each([
    `${REFRESH_COOKIE_NAME}=first; ${REFRESH_COOKIE_NAME}=second`,
    [`${REFRESH_COOKIE_NAME}=first`, `${REFRESH_COOKIE_NAME}=second`],
    "missing-separator",
    "=missing-name",
    "theme=dark;",
    "theme=has space",
    "theme=has,comma",
    "theme=dark;; locale=ro",
  ])("rejects duplicate or malformed cookie header %s", (header) => {
    const result = parseRefreshCookieHeader(header);
    expect(result).toEqual({ status: "invalid" });
    expect(`${JSON.stringify(result)} ${inspect(result)}`).not.toContain("first");
    expect(`${JSON.stringify(result)} ${inspect(result)}`).not.toContain("second");
  });
});

describe("renewable auth response headers", () => {
  it("provides only endpoint-local no-store compatibility headers", () => {
    expect(renewableAuthResponseHeaders()).toEqual({
      "Cache-Control": "no-store",
      Pragma: "no-cache",
    });
    expect(Object.isFrozen(renewableAuthResponseHeaders())).toBe(true);
  });
});
