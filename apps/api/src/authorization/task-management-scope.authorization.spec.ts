import type { AuthPrincipal, TaskDto } from "@barrels/contracts";
import type { QueryResult } from "pg";
import { describe, expect, it, vi } from "vitest";
import type { DatabaseTransaction } from "../database/database.service";
import { AuthorizationService } from "./authorization.service";
import { TaskManagementScopeAuthorization } from "./task-management-scope.authorization";

const actor: AuthPrincipal = {
  userId: "10000000-0000-4000-8000-000000000001", displayName: "Synthetic manager",
  roles: ["DIVISION_MANAGER"], locationIds: ["20000000-0000-4000-8000-000000000001"],
};
const task: TaskDto = {
  id: "30000000-0000-4000-8000-000000000001", code: "BT-test", title: "Synthetic",
  description: "Synthetic", status: "ASSIGNED", blockedReviewAt: null,
  locationId: actor.locationIds[0]!, responsibleDivisionId: "40000000-0000-4000-8000-000000000001",
  assigneeId: actor.userId, assigneeName: "Synthetic", sourceRequestId: "50000000-0000-4000-8000-000000000001",
  sourceRequestCode: "BH-test", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
};
const denied = { status: 403, response: { error: "management_scope_forbidden", message: "Nu ai autoritate managerială pentru acest task." } };
const policy = new TaskManagementScopeAuthorization(new AuthorizationService());

describe("Task management scope authorization", () => {
  it.each([null, task.responsibleDivisionId])("Executive bypasses scope lookup synchronously (division %s)", (division) => {
    const query = vi.fn().mockRejectedValue(new Error("must not read scopes"));
    const current = { ...task, responsibleDivisionId: division };
    const executive: AuthPrincipal = { ...actor, roles: ["EXECUTIVE_MANAGER", "DIVISION_MANAGER"] };
    expect(policy.assertCanWrite(executive, current)).toBeUndefined();
    expect(policy.assertCanWrite(executive, current, { query } as DatabaseTransaction)).toBeUndefined();
    expect(query).not.toHaveBeenCalled();
  });

  it("does not bypass existing principal location restrictions for Executive", () => {
    expect(() => policy.assertCanWrite({ ...actor, roles: ["EXECUTIVE_MANAGER"], locationIds: [] }, task))
      .toThrow();
  });

  it("DM fails closed without a canonical transaction", () => {
    expect(() => policy.assertCanWrite(actor, task)).toThrow(expect.objectContaining(denied));
  });

  it("DM cannot authorize an unclassified task even if a query would allow it", () => {
    const query = vi.fn();
    expect(() => policy.assertCanWrite(actor, { ...task, responsibleDivisionId: null }, { query } as DatabaseTransaction))
      .toThrow(expect.objectContaining(denied));
    expect(query).not.toHaveBeenCalled();
  });

  it.each(["LOCATION_MANAGER", "DEPARTMENT_MANAGER", "STAFF"] as const)("%s cannot borrow scope capability", (role) => {
    const query = vi.fn();
    expect(() => policy.assertCanWrite({ ...actor, roles: [role] }, task, { query } as DatabaseTransaction)).toThrow();
    expect(query).not.toHaveBeenCalled();
  });

  it("uses only canonical exact user/location/division in the supplied mutation transaction", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ allowed: 1 }] } as unknown as QueryResult);
    await policy.assertCanWrite(actor, task, { query } as DatabaseTransaction);
    expect(query).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("FROM user_management_scopes"),
      [actor.userId, task.locationId, task.responsibleDivisionId, JSON.stringify([task.locationId])]);
    const sql = query.mock.calls[0]![0] as string;
    expect(sql).not.toContain("user_location_divisions");
    expect(sql).toContain("scope.division_id = $3");
    expect(sql).not.toContain("OR scope.division_id IS NULL");
  });

  it("empty canonical result refuses permission", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    await expect(policy.assertCanWrite(actor, task, { query } as DatabaseTransaction)).rejects.toMatchObject(denied);
  });

  it("canonical lookup failure is sanitized and fails closed", async () => {
    const query = vi.fn().mockRejectedValue(new Error("SQL internal details must not escape"));
    await expect(policy.assertCanWrite(actor, task, { query } as DatabaseTransaction)).rejects.toMatchObject(denied);
  });
});
