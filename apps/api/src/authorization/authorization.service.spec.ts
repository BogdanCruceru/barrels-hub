import {
  type AuthPrincipal,
  type TaskDto,
  type WorkRequestDto,
  roleCodes,
} from "@barrels/contracts";
import { ForbiddenException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { AuthorizationService } from "./authorization.service";

const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const otherLocationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02";

function principal(overrides: Partial<AuthPrincipal> = {}): AuthPrincipal {
  return {
    displayName: "Test User",
    locationIds: [locationId],
    roles: ["STAFF"],
    userId: "10000000-0000-4000-8000-000000000001",
    ...overrides,
  };
}

function request(overrides: Partial<WorkRequestDto> = {}): WorkRequestDto {
  return {
    code: "REQ-1",
    createdAt: "2026-08-22T10:00:00.000Z",
    description: "Test request",
    id: "20000000-0000-4000-8000-000000000001",
    kind: "PROBLEM_REPORT",
    locationId,
    reporterId: "10000000-0000-4000-8000-000000000001",
    status: "IN_PROGRESS",
    title: "Test request",
    updatedAt: "2026-08-22T10:00:00.000Z",
    ...overrides,
  };
}

function task(overrides: Partial<TaskDto> = {}): TaskDto {
  return {
    assigneeId: "10000000-0000-4000-8000-000000000001",
    assigneeName: "Test User",
    blockedReviewAt: null,
    code: "TASK-1",
    createdAt: "2026-08-22T10:00:00.000Z",
    description: "Test task",
    id: "30000000-0000-4000-8000-000000000001",
    locationId,
    sourceRequestCode: "REQ-1",
    sourceRequestId: "20000000-0000-4000-8000-000000000001",
    status: "IN_PROGRESS",
    title: "Test task",
    updatedAt: "2026-08-22T10:00:00.000Z",
    ...overrides,
  };
}

describe("AuthorizationService attachment policy", () => {
  const authorization = new AuthorizationService();

  it("allows only the in-scope reporter to upload request photos", () => {
    expect(authorization.canUploadRequestAttachment(principal(), request())).toBe(true);
    expect(
      authorization.canUploadRequestAttachment(
        principal({ roles: ["LOCATION_MANAGER"], userId: crypto.randomUUID() }),
        request(),
      ),
    ).toBe(false);
    expect(
      authorization.canUploadRequestAttachment(
        principal({ locationIds: [otherLocationId] }),
        request(),
      ),
    ).toBe(false);
    expect(
      authorization.canUploadRequestAttachment(principal(), request({ status: "CLOSED" })),
    ).toBe(false);
  });

  it("allows task uploads only for the current assignee and approved role/state pairs", () => {
    expect(authorization.canUploadTaskAttachment(principal(), task(), "PROGRESS")).toBe(true);
    expect(authorization.canUploadTaskAttachment(principal(), task(), "RESOLUTION")).toBe(true);
    expect(
      authorization.canUploadTaskAttachment(
        principal({ roles: ["LOCATION_MANAGER"], userId: crypto.randomUUID() }),
        task(),
        "PROGRESS",
      ),
    ).toBe(false);
    expect(
      authorization.canUploadTaskAttachment(
        principal(),
        task({ managerDecision: "CLOSED", status: "RESOLVED" }),
        "RESOLUTION",
      ),
    ).toBe(false);
    expect(
      authorization.canUploadTaskAttachment(
        principal(),
        task({ status: "ASSIGNED" }),
        "RESOLUTION",
      ),
    ).toBe(false);
  });

  it("allows task-photo reads for assignee, source reporter, and scoped management only", () => {
    expect(authorization.canReadTaskAttachment(principal(), task(), request())).toBe(true);
    expect(
      authorization.canReadTaskAttachment(
        principal({ userId: request().reporterId }),
        task({ assigneeId: crypto.randomUUID() }),
        request(),
      ),
    ).toBe(true);
    expect(
      authorization.canReadTaskAttachment(
        principal({ roles: ["LOCATION_MANAGER"], userId: crypto.randomUUID() }),
        task({ assigneeId: crypto.randomUUID() }),
        request(),
      ),
    ).toBe(true);
    expect(
      authorization.canReadTaskAttachment(
        principal({
          locationIds: [otherLocationId],
          roles: ["EXECUTIVE_MANAGER"],
          userId: crypto.randomUUID(),
        }),
        task({ assigneeId: crypto.randomUUID() }),
        request(),
      ),
    ).toBe(false);
  });

  it("allows task-scoped source REPORT reads only for the current in-scope assignee", () => {
    expect(authorization.canReadTaskSourceReport(principal(), task())).toBe(true);
    expect(
      authorization.canReadTaskSourceReport(
        principal({ roles: ["LOCATION_MANAGER"], userId: crypto.randomUUID() }),
        task(),
      ),
    ).toBe(false);
    expect(
      authorization.canReadTaskSourceReport(
        principal({ userId: task().assigneeId }),
        task({ assigneeId: crypto.randomUUID() }),
      ),
    ).toBe(false);
    expect(
      authorization.canReadTaskSourceReport(
        principal({ locationIds: [otherLocationId] }),
        task(),
      ),
    ).toBe(false);
  });
});

describe("AuthorizationService request review policy", () => {
  const authorization = new AuthorizationService();

  it.each([
    "EXECUTIVE_MANAGER",
    "DIVISION_MANAGER",
    "LOCATION_MANAGER",
    "DEPARTMENT_MANAGER",
  ] as const)("allows an in-scope %s to review requests", (role) => {
    expect(authorization.canReviewRequest(principal({ roles: [role] }), locationId)).toBe(true);
  });

  it("rejects non-manager roles and managers outside the location scope", () => {
    expect(authorization.canReviewRequest(principal(), locationId)).toBe(false);
    expect(
      authorization.canReviewRequest(
        principal({ locationIds: [otherLocationId], roles: ["EXECUTIVE_MANAGER"] }),
        locationId,
      ),
    ).toBe(false);
  });

  it.each(["APPROVAL_REQUEST", "SUGGESTION"] as const)(
    "keeps %s REPORT uploads creator-only and location-scoped",
    (kind) => {
      const submitted = request({ kind, status: "SUBMITTED" });
      expect(authorization.canUploadRequestAttachment(principal(), submitted)).toBe(true);
      expect(
        authorization.canUploadRequestAttachment(
          principal({ userId: crypto.randomUUID() }),
          submitted,
        ),
      ).toBe(false);
      expect(
        authorization.canUploadRequestAttachment(
          principal({ locationIds: [otherLocationId] }),
          submitted,
        ),
      ).toBe(false);
    },
  );
});

describe("AuthorizationService organization catalog policy", () => {
  const authorization = new AuthorizationService();

  it("allows an Executive Manager to administer the organization catalog", () => {
    expect(() =>
      authorization.assertCanAdministerOrganizationCatalog(
        principal({ roles: ["EXECUTIVE_MANAGER"] }),
      ),
    ).not.toThrow();
  });

  it.each(roleCodes.filter((role) => role !== "EXECUTIVE_MANAGER"))(
    "rejects the non-Executive role %s with the catalog error contract",
    (role) => {
      let caught: unknown;
      try {
        authorization.assertCanAdministerOrganizationCatalog(principal({ roles: [role] }));
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(ForbiddenException);
      if (!(caught instanceof ForbiddenException)) return;
      expect(caught.getStatus()).toBe(403);
      expect(caught.getResponse()).toMatchObject({ error: "admin_organization_forbidden" });
    },
  );
});

describe("AuthorizationService responsible division classification policy", () => {
  const authorization = new AuthorizationService();

  it("allows Executive Manager, including a multi-role principal", () => {
    expect(() =>
      authorization.assertCanClassifyTaskResponsibleDivision(
        principal({ roles: ["DIVISION_MANAGER", "EXECUTIVE_MANAGER"] }),
      ),
    ).not.toThrow();
  });

  it.each(roleCodes.filter((role) => role !== "EXECUTIVE_MANAGER"))(
    "rejects the non-Executive role %s with the classification error contract",
    (role) => {
      try {
        authorization.assertCanClassifyTaskResponsibleDivision(principal({ roles: [role] }));
        throw new Error("Expected responsible division authorization to fail.");
      } catch (error) {
        expect(error).toBeInstanceOf(ForbiddenException);
        expect((error as ForbiddenException).getResponse()).toMatchObject({
          error: "responsible_division_forbidden",
        });
      }
    },
  );
});

describe("AuthorizationService reporting policy", () => {
  const authorization = new AuthorizationService();

  it("allows Executive Manager, including a multi-role principal", () => {
    expect(() =>
      authorization.assertCanAccessReports(principal({ roles: ["STAFF", "EXECUTIVE_MANAGER"] })),
    ).not.toThrow();
    expect(
      authorization.getAuthorizedReportLocationIds(
        principal({
          locationIds: [locationId, locationId, otherLocationId],
          roles: ["EXECUTIVE_MANAGER"],
        }),
      ),
    ).toEqual([locationId, otherLocationId]);
  });

  it.each(roleCodes.filter((role) => role !== "EXECUTIVE_MANAGER"))(
    "rejects the non-Executive role %s with reports_forbidden",
    (role) => {
      try {
        authorization.assertCanAccessReports(principal({ roles: [role] }));
        throw new Error("Expected reporting authorization to fail.");
      } catch (error) {
        expect(error).toBeInstanceOf(ForbiddenException);
        expect((error as ForbiddenException).getResponse()).toMatchObject({
          error: "reports_forbidden",
        });
      }
    },
  );

  it("uses all authorized locations when no filter is requested", () => {
    expect(
      authorization.getEffectiveReportLocationIds(
        principal({ locationIds: [locationId, otherLocationId], roles: ["EXECUTIVE_MANAGER"] }),
      ),
    ).toEqual([locationId, otherLocationId]);
  });

  it("allows a requested subset and rejects any unauthorized location", () => {
    const executive = principal({
      locationIds: [locationId, otherLocationId],
      roles: ["EXECUTIVE_MANAGER"],
    });
    expect(authorization.getEffectiveReportLocationIds(executive, [otherLocationId])).toEqual([
      otherLocationId,
    ]);

    const unauthorizedLocationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a03";
    try {
      authorization.getEffectiveReportLocationIds(executive, [locationId, unauthorizedLocationId]);
      throw new Error("Expected report scope authorization to fail.");
    } catch (error) {
      expect(error).toBeInstanceOf(ForbiddenException);
      expect((error as ForbiddenException).getResponse()).toMatchObject({
        error: "report_scope_forbidden",
      });
    }
  });

  it("does not expand scope for a reporter or assignee relationship", () => {
    const executive = principal({ locationIds: [locationId], roles: ["EXECUTIVE_MANAGER"] });
    expect(() => authorization.getEffectiveReportLocationIds(executive, [otherLocationId])).toThrow(
      ForbiddenException,
    );
  });
});
