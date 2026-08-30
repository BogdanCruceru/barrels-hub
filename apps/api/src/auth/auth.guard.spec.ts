import type { AuthPrincipal } from "@barrels/contracts";
import {
  BadRequestException,
  type ExecutionContext,
  HttpException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { describe, expect, it, vi } from "vitest";
import { AuditService } from "../audit/audit.service";
import { type AuthenticatedRequest, JwtAuthGuard } from "./auth.guard";
import { AuthService } from "./auth.service";
import { IdentityService } from "./identity.service";

const jwtSecret = "auth-guard-test-secret";

function executionContext(authorization?: string): {
  context: ExecutionContext;
  request: Partial<AuthenticatedRequest> & { headers: { authorization?: string } };
} {
  const request = { headers: authorization ? { authorization } : {} };
  return {
    context: {
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext,
    request,
  };
}

async function createGuard(): Promise<{
  guard: JwtAuthGuard;
  identity: IdentityService;
  jwt: JwtService;
  principal: AuthPrincipal;
}> {
  const identity = new IdentityService();
  const jwt = new JwtService({ secret: jwtSecret });
  const principal = await identity.authenticate("staff.pub", "2468");
  if (!principal) throw new Error("Utilizatorul demo pentru test lipsește.");
  return {
    guard: new JwtAuthGuard(new AuthService(new AuditService(), identity, jwt)),
    identity,
    jwt,
    principal,
  };
}

async function expectAuthFailure(
  action: Promise<unknown>,
  expected: {
    code: "auth_invalid" | "auth_verification_unavailable";
    exception: typeof ServiceUnavailableException | typeof UnauthorizedException;
    status: 401 | 503;
  },
): Promise<HttpException> {
  try {
    await action;
    throw new Error("Requestul trebuia respins.");
  } catch (error) {
    expect(error).toBeInstanceOf(expected.exception);
    expect((error as HttpException).getStatus()).toBe(expected.status);
    expect((error as HttpException).getResponse()).toMatchObject({ error: expected.code });
    return error as HttpException;
  }
}

function expectUnauthorized(action: Promise<unknown>): Promise<HttpException> {
  return expectAuthFailure(action, {
    code: "auth_invalid",
    exception: UnauthorizedException,
    status: 401,
  });
}

function expectVerificationUnavailable(action: Promise<unknown>): Promise<HttpException> {
  return expectAuthFailure(action, {
    code: "auth_verification_unavailable",
    exception: ServiceUnavailableException,
    status: 503,
  });
}

describe("JwtAuthGuard", () => {
  it("allows a valid token and reconstructs the current principal", async () => {
    const { guard, jwt, principal } = await createGuard();
    const token = jwt.sign(
      {
        ...principal,
        displayName: "Nume vechi din token",
        locationIds: [],
        roles: ["EXECUTIVE_MANAGER"],
      },
      { expiresIn: "5m" },
    );
    const { context, request } = executionContext(`Bearer ${token}`);

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.principal).toEqual(principal);
  });

  it("returns 401 for an expired token", async () => {
    const { guard, jwt, principal } = await createGuard();
    const token = jwt.sign(principal, { expiresIn: -1 });

    await expectUnauthorized(guard.canActivate(executionContext(`Bearer ${token}`).context));
  });

  it("returns 401 auth_invalid for a malformed token", async () => {
    const { guard } = await createGuard();

    await expectUnauthorized(guard.canActivate(executionContext("Bearer invalid-token").context));
  });

  it("returns 401 auth_invalid for a token with an invalid signature", async () => {
    const { guard, principal } = await createGuard();
    const token = new JwtService({ secret: "different-auth-guard-test-secret" }).sign(principal, {
      expiresIn: "5m",
    });

    await expectUnauthorized(guard.canActivate(executionContext(`Bearer ${token}`).context));
  });

  it("returns 401 auth_invalid when the token user is missing", async () => {
    const { guard, jwt, principal } = await createGuard();
    const token = jwt.sign({
      ...principal,
      userId: "00000000-0000-4000-8000-000000000001",
    });

    await expectUnauthorized(guard.canActivate(executionContext(`Bearer ${token}`).context));
  });

  it("returns 401 auth_invalid when the token user is inactive", async () => {
    const { guard, identity, jwt } = await createGuard();
    const inactive = await identity.createUser({
      active: false,
      displayName: "Cont inactiv",
      employeeCode: "guard.inactive",
      locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
      roles: ["STAFF"],
      secret: "4826",
    });
    const token = jwt.sign({
      displayName: inactive.displayName,
      locationIds: inactive.locationIds,
      roles: inactive.roles,
      userId: inactive.id,
    });

    await expectUnauthorized(guard.canActivate(executionContext(`Bearer ${token}`).context));
  });

  it("returns sanitized 503 when identity lookup throws", async () => {
    const { guard, identity, jwt, principal } = await createGuard();
    vi.spyOn(identity, "findDirectoryUser").mockRejectedValue(
      new Error("provider-internal database detail"),
    );
    const token = jwt.sign(principal);

    const error = await expectVerificationUnavailable(
      guard.canActivate(executionContext(`Bearer ${token}`).context),
    );
    expect(JSON.stringify(error.getResponse())).not.toContain("provider-internal database detail");
  });

  it("returns 401 auth_invalid when the bearer credential is missing", async () => {
    const { guard } = await createGuard();

    await expectUnauthorized(guard.canActivate(executionContext().context));
  });
});

describe("AuthService login regression", () => {
  it.each([
    ["STAFF", "phase.staff"],
    ["TECHNICAL", "phase.technical"],
    ["EXECUTIVE_MANAGER", "phase.executive"],
    ["DIVISION_MANAGER", "phase.division"],
    ["LOCATION_MANAGER", "phase.location"],
  ] as const)("allows %s to use employeeCode and PIN", async (role, employeeCode) => {
    const identity = new IdentityService();
    await identity.createUser({
      active: true,
      displayName: `Cont ${role}`,
      employeeCode,
      locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
      roles: [role],
      secret: "4826",
    });
    const service = new AuthService(
      new AuditService(),
      identity,
      new JwtService({ secret: jwtSecret }),
    );

    await expect(service.login({ pin: "4826", username: employeeCode })).resolves.toMatchObject({
      principal: { roles: [role] },
    });
  });

  it.each([
    ["STAFF.PUB", "uppercase"],
    ["  staff.pub  ", "surrounding whitespace"],
  ])("normalizes a username with %s", async (username) => {
    const service = new AuthService(
      new AuditService(),
      new IdentityService(),
      new JwtService({ secret: jwtSecret }),
    );

    await expect(service.login({ pin: "2468", username })).resolves.toMatchObject({
      principal: { roles: ["STAFF"] },
    });
  });

  it.each([
    { label: "wrong PIN", pin: "0000", username: "staff.pub" },
    { label: "missing username", pin: "4826", username: "missing.user" },
  ])("returns the same generic error for $label", async ({ pin, username }) => {
    const service = new AuthService(
      new AuditService(),
      new IdentityService(),
      new JwtService({ secret: jwtSecret }),
    );

    await expect(service.login({ pin, username })).rejects.toThrow(
      "Date de autentificare invalide.",
    );
  });

  it.each(["123", "12345", "12a4"])("rejects invalid PIN format %s", async (pin) => {
    const service = new AuthService(
      new AuditService(),
      new IdentityService(),
      new JwtService({ secret: jwtSecret }),
    );

    await expect(service.login({ pin, username: "staff.pub" })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("rejects an inactive account without revealing its status", async () => {
    const identity = new IdentityService();
    await identity.createUser({
      active: false,
      displayName: "Cont inactiv",
      employeeCode: "cont.inactiv",
      locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
      roles: ["STAFF"],
      secret: "4826",
    });
    const service = new AuthService(
      new AuditService(),
      identity,
      new JwtService({ secret: jwtSecret }),
    );

    await expect(service.login({ pin: "4826", username: "cont.inactiv" })).rejects.toThrow(
      "Date de autentificare invalide.",
    );
  });

  it("does not accept email as a login identifier", async () => {
    const identity = new IdentityService();
    await identity.createUser({
      active: true,
      displayName: "Contact email only",
      email: "contact-only@example.test",
      employeeCode: "contact.only",
      locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
      roles: ["STAFF"],
      secret: "4826",
    });
    const service = new AuthService(
      new AuditService(),
      identity,
      new JwtService({ secret: jwtSecret }),
    );

    await expect(
      service.login({ pin: "4826", username: "contact-only@example.test" }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("rejects the legacy EMAIL login request structure", async () => {
    const service = new AuthService(
      new AuditService(),
      new IdentityService(),
      new JwtService({ secret: jwtSecret }),
    );

    await expect(
      service.login({
        identifier: "contact-only@example.test",
        method: "EMAIL",
        secret: "4826",
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("allows four failures, locks on the fifth, and succeeds after ten minutes", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-08-17T10:00:00.000Z"));
      const identity = new IdentityService();
      await identity.createUser({
        active: true,
        displayName: "Lockout test",
        employeeCode: "lockout.test",
        locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
        roles: ["STAFF"],
        secret: "4826",
      });

      for (let attempt = 0; attempt < 4; attempt += 1) {
        expect(await identity.authenticate("lockout.test", "0000")).toBeNull();
      }
      expect(await identity.authenticate("lockout.test", "4826")).not.toBeNull();

      for (let attempt = 0; attempt < 5; attempt += 1) {
        expect(await identity.authenticate("lockout.test", "0000")).toBeNull();
      }
      expect(await identity.authenticate("lockout.test", "4826")).toBeNull();

      vi.advanceTimersByTime(10 * 60 * 1000 + 1);
      expect(await identity.authenticate("lockout.test", "4826")).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a successful login resets the failed-attempt series", async () => {
    const identity = new IdentityService();
    await identity.createUser({
      active: true,
      displayName: "Counter reset",
      employeeCode: "counter.reset",
      locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
      roles: ["STAFF"],
      secret: "4826",
    });

    for (let series = 0; series < 2; series += 1) {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        expect(await identity.authenticate("counter.reset", "0000")).toBeNull();
      }
      expect(await identity.authenticate("counter.reset", "4826")).not.toBeNull();
    }
  });
});
