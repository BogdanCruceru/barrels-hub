import type { AuthPrincipal, LoginInput } from "@barrels/contracts";
import { UnauthorizedException, type ExecutionContext } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { describe, expect, it, vi } from "vitest";
import { AuditService } from "../audit/audit.service";
import { AuthService } from "./auth.service";
import { JwtAuthGuard, type AuthenticatedRequest } from "./auth.guard";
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
  jwt: JwtService;
  principal: AuthPrincipal;
}> {
  const identity = new IdentityService();
  const jwt = new JwtService({ secret: jwtSecret });
  const principal = await identity.authenticate("staff.pub", "PIN", "2468");
  if (!principal) throw new Error("Utilizatorul demo pentru test lipsește.");
  return {
    guard: new JwtAuthGuard(new AuthService(new AuditService(), identity, jwt)),
    jwt,
    principal,
  };
}

async function expectUnauthorized(action: Promise<unknown>): Promise<void> {
  try {
    await action;
    throw new Error("Requestul trebuia respins.");
  } catch (error) {
    expect(error).toBeInstanceOf(UnauthorizedException);
    expect((error as UnauthorizedException).getStatus()).toBe(401);
    expect((error as UnauthorizedException).message).toBe("Sesiunea nu este validă.");
  }
}

async function loginAllowed(service: AuthService, input: LoginInput): Promise<boolean> {
  try {
    await service.login(input);
    return true;
  } catch {
    return false;
  }
}

describe("JwtAuthGuard", () => {
  it("allows a valid token and attaches the current principal", async () => {
    const { guard, jwt, principal } = await createGuard();
    const token = jwt.sign(principal, { expiresIn: "5m" });
    const { context, request } = executionContext(`Bearer ${token}`);

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.principal).toEqual(principal);
  });

  it("returns 401 for an expired token", async () => {
    const { guard, jwt, principal } = await createGuard();
    const token = jwt.sign(principal, { expiresIn: -1 });

    await expectUnauthorized(guard.canActivate(executionContext(`Bearer ${token}`).context));
  });

  it("returns 401 for an invalid token", async () => {
    const { guard } = await createGuard();

    await expectUnauthorized(guard.canActivate(executionContext("Bearer invalid-token").context));
  });

  it("returns 401 when the token is missing", async () => {
    const { guard } = await createGuard();

    await expectUnauthorized(guard.canActivate(executionContext().context));
  });
});

describe("AuthService login regression", () => {
  it("keeps both PIN and email login methods functional", async () => {
    const service = new AuthService(
      new AuditService(),
      new IdentityService(),
      new JwtService({ secret: jwtSecret }),
    );

    await expect(
      service.login({ identifier: "staff.pub", method: "PIN", secret: "2468" }),
    ).resolves.toMatchObject({ principal: { roles: ["STAFF"] } });
    await expect(
      service.login({
        identifier: "bogdan@barrels.local",
        method: "EMAIL",
        secret: "BarrelsDemo2026!",
      }),
    ).resolves.toMatchObject({ principal: { roles: ["EXECUTIVE_MANAGER"] } });
  });

  it.each([
    ["STAFF", "phase.staff"],
    ["TECHNICAL", "phase.technical"],
    ["EXECUTIVE_MANAGER", "phase.executive"],
    ["DIVISION_MANAGER", "phase.division"],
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

    await expect(
      service.login({ identifier: employeeCode, method: "PIN", secret: "4826" }),
    ).resolves.toMatchObject({ principal: { roles: [role] } });
  });

  it("keeps PIN login case-insensitive", async () => {
    const service = new AuthService(
      new AuditService(),
      new IdentityService(),
      new JwtService({ secret: jwtSecret }),
    );

    await expect(
      service.login({ identifier: "STAFF.PUB", method: "PIN", secret: "2468" }),
    ).resolves.toMatchObject({ principal: { roles: ["STAFF"] } });
  });

  it.each([
    { identifier: "staff.pub", label: "wrong PIN", secret: "0000" },
    { identifier: "missing.user", label: "missing username", secret: "4826" },
  ])("returns the same generic error for $label", async ({ identifier, secret }) => {
    const service = new AuthService(
      new AuditService(),
      new IdentityService(),
      new JwtService({ secret: jwtSecret }),
    );

    await expect(service.login({ identifier, method: "PIN", secret })).rejects.toThrow(
      "Date de autentificare invalide.",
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

    await expect(
      service.login({ identifier: "cont.inactiv", method: "PIN", secret: "4826" }),
    ).rejects.toThrow("Date de autentificare invalide.");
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
        expect(await identity.authenticate("lockout.test", "PIN", "0000")).toBeNull();
      }
      expect(await identity.authenticate("lockout.test", "PIN", "4826")).not.toBeNull();

      for (let attempt = 0; attempt < 5; attempt += 1) {
        expect(await identity.authenticate("lockout.test", "PIN", "0000")).toBeNull();
      }
      expect(await identity.authenticate("lockout.test", "PIN", "4826")).toBeNull();

      vi.advanceTimersByTime(10 * 60 * 1000 + 1);
      expect(await identity.authenticate("lockout.test", "PIN", "4826")).not.toBeNull();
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
        expect(await identity.authenticate("counter.reset", "PIN", "0000")).toBeNull();
      }
      expect(await identity.authenticate("counter.reset", "PIN", "4826")).not.toBeNull();
    }
  });

  it("does not let email login bypass a lockout created by PIN failures", async () => {
    const identity = new IdentityService();
    await identity.createUser({
      active: true,
      displayName: "Tranziție PIN spre email",
      email: "pin-to-email@example.test",
      employeeCode: "pin.to.email",
      locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
      roles: ["STAFF"],
      secret: "4826",
    });
    const service = new AuthService(
      new AuditService(),
      identity,
      new JwtService({ secret: jwtSecret }),
    );

    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(
        await loginAllowed(service, {
          identifier: "pin.to.email",
          method: "PIN",
          secret: "0000",
        }),
      ).toBe(false);
    }

    expect(
      await loginAllowed(service, {
        identifier: "pin-to-email@example.test",
        method: "EMAIL",
        secret: "4826",
      }),
    ).toBe(false);
  });

  it("does not let PIN login bypass a lockout created by email failures", async () => {
    const identity = new IdentityService();
    await identity.createUser({
      active: true,
      displayName: "Tranziție email spre PIN",
      email: "email-to-pin@example.test",
      employeeCode: "email.to.pin",
      locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
      roles: ["STAFF"],
      secret: "4826",
    });
    const service = new AuthService(
      new AuditService(),
      identity,
      new JwtService({ secret: jwtSecret }),
    );

    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(
        await loginAllowed(service, {
          identifier: "email-to-pin@example.test",
          method: "EMAIL",
          secret: "wrong-credential",
        }),
      ).toBe(false);
    }

    expect(
      await loginAllowed(service, {
        identifier: "email.to.pin",
        method: "PIN",
        secret: "4826",
      }),
    ).toBe(false);
  });
});
