import type { AuthPrincipal, TaskDto, WorkRequestDto } from "@barrels/contracts";
import { describe, expect, it } from "vitest";
import { canReadMemoryTask } from "./task-read.policy";

const actor: AuthPrincipal = {
  userId: "actor",
  displayName: "Synthetic",
  locationIds: ["location"],
  roles: ["STAFF"],
};
const source: WorkRequestDto = {
  id: "request",
  code: "BR",
  title: "Synthetic",
  description: "Local",
  reporterId: actor.userId,
  locationId: "location",
  kind: "PROBLEM_REPORT",
  status: "ASSIGNED",
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
};
const task: TaskDto = {
  id: "task",
  code: "BT",
  title: "Synthetic",
  description: "Local",
  status: "ASSIGNED",
  assigneeId: "assignee",
  assigneeName: "Synthetic",
  sourceRequestId: source.id,
  sourceRequestCode: source.code,
  locationId: "location",
  responsibleDivisionId: null,
  blockedReviewAt: null,
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
};

describe("Task READ memory personal/Executive grants and fail-closed scope source", () => {
  it("preserves current reporter", () =>
    expect(canReadMemoryTask(actor, task, source, false)).toBe(true));
  it("preserves current assignee without a source grant", () =>
    expect(canReadMemoryTask(actor, { ...task, assigneeId: actor.userId }, undefined, false)).toBe(
      true,
    ));
  it("denies unavailable/inactive identity", () =>
    expect(canReadMemoryTask(null, task, source, false)).toBe(false));
  it("denies location revocation for assignee and reporter", () => {
    expect(canReadMemoryTask({ ...actor, locationIds: [] }, task, source, false)).toBe(false);
    expect(
      canReadMemoryTask(
        { ...actor, locationIds: [] },
        { ...task, assigneeId: actor.userId },
        source,
        false,
      ),
    ).toBe(false);
  });
  it("denies approval requester and parent reporter inheritance to fulfillment", () => {
    expect(canReadMemoryTask(actor, task, source, true)).toBe(false);
    expect(canReadMemoryTask(actor, task, { ...source, sourceTaskId: "parent" }, false)).toBe(
      false,
    );
  });
  it("denies historical finalAssigneeId", () =>
    expect(
      canReadMemoryTask(
        actor,
        task,
        {
          ...source,
          reporterId: "someone",
          assignmentProposal: {
            id: "proposal",
            proposedAt: "2026-01-01",
            proposedById: "reporter",
            proposedAssigneeId: "assignee",
            proposedAssigneeName: "Synthetic",
            finalAssigneeId: actor.userId,
            status: "APPROVED",
          },
        },
        false,
      ),
    ).toBe(false));
  it.each([
    "DIVISION_MANAGER",
    "LOCATION_MANAGER",
    "DEPARTMENT_MANAGER",
    "ACCOUNTING",
    "MARKETING",
    "EXTERNAL_PARTNER",
  ] as const)("%s has no memory role-only grant", (role) => {
    expect(
      canReadMemoryTask(
        { ...actor, roles: [role] },
        task,
        { ...source, reporterId: "other" },
        false,
      ),
    ).toBe(false);
  });
  it("Executive authorized location remains visible for NULL/fulfillment", () => {
    expect(
      canReadMemoryTask({ ...actor, roles: ["EXECUTIVE_MANAGER"] }, task, undefined, true),
    ).toBe(true);
    expect(
      canReadMemoryTask(
        { ...actor, roles: ["EXECUTIVE_MANAGER"], locationIds: [] },
        task,
        source,
        true,
      ),
    ).toBe(false);
  });
});
