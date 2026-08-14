import type { AuthPrincipal } from "@barrels/contracts";
import { UnauthorizedException, type ExecutionContext } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { describe, expect, it } from "vitest";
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
});
