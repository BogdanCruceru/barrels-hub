import type { RoleCode, TaskDto } from "@barrels/contracts";
import { describe, expect, it, vi } from "vitest";
import { AuthorizationService } from "../authorization/authorization.service";
import type { PushDeliveryRepository } from "./push-delivery.repository";
import type {
  LifecycleOutboxEvent,
  PushRecipient,
  StoredRequestSnapshot,
  StoredTaskSnapshot,
} from "./push-delivery.types";
import { PushRecipientResolver } from "./push-recipient-resolver";

const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const otherLocationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02";
const assigneeId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106";
const replacementId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4107";

function snapshot(): StoredTaskSnapshot {
  const task: TaskDto = {
    assigneeId,
    assigneeName: "Executant",
    blockedReviewAt: null,
    code: "BT-001",
    createdAt: "2026-08-17T08:00:00.000Z",
    description: "Test",
    dueAt: "2026-08-18T08:00:00.000Z",
    id: "67838862-429b-4c0c-a4c2-f6767fc57b82",
    locationId,
    sourceRequestCode: "BH-001",
    sourceRequestId: "84f652d3-12c0-4e31-8373-1a4785fb58ef",
    status: "RESOLVED",
    title: "Task",
    updatedAt: "2026-08-17T09:00:00.000Z",
  };
  return { dueAt: task.dueAt, task, updatedAt: task.updatedAt };
}

function source(
  type: LifecycleOutboxEvent["type"],
  payload: Record<string, unknown>,
): LifecycleOutboxEvent {
  return {
    aggregateId: "67838862-429b-4c0c-a4c2-f6767fc57b82",
    id: "cb0a820a-1f83-4ef2-9749-fb1f6088e9ec",
    occurredAt: "2026-08-17T09:00:00.000Z",
    payload,
    type,
  };
}

function recipient(id: string, roles: RoleCode[], locations = [locationId]): PushRecipient {
  return { active: true, id, locationIds: locations, roles };
}

function requestSnapshot(
  kind: "PROBLEM_REPORT" | "SUGGESTION" | "APPROVAL_REQUEST" = "SUGGESTION",
): StoredRequestSnapshot {
  return {
    request: {
      code: "BH-001",
      createdAt: "2026-08-17T09:00:00.000Z",
      description: "Synthetic suggestion",
      id: "84f652d3-12c0-4e31-8373-1a4785fb58ef",
      kind,
      locationId,
      reporterId: assigneeId,
      status: "SUBMITTED",
      title: "Synthetic suggestion",
      updatedAt: "2026-08-17T09:00:00.000Z",
      ...(kind === "SUGGESTION" ? { expectedBenefit: "Synthetic benefit" } : {}),
    },
  };
}

function createResolver(managers: PushRecipient[] = []) {
  const repository = {
    // This unit fixture models explicit grants; canonical scope SQL is covered by PostgreSQL tests.
    canAccessIndependentRequest: vi.fn(async (_requestId: string, userId: string, personal = false) => {
      const user = managers.find(candidate => candidate.id === userId);
      return Boolean(user?.active && user.locationIds.includes(locationId) &&
        (personal || user.roles.includes("EXECUTIVE_MANAGER") || user.roles.includes("LOCATION_MANAGER")));
    }),
    canReadTask: vi.fn(async () => true),
    canDecideLinked: vi.fn(async () => true),
    findActiveUser: vi.fn(
      async (userId: string) => managers.find((user) => user.id === userId && user.active) ?? null,
    ),
    listActiveUsersForLocation: vi.fn(async () => managers),
  } as unknown as PushDeliveryRepository;
  return {
    repository,
    resolver: new PushRecipientResolver(new AuthorizationService(), repository),
  };
}

describe("PushRecipientResolver", () => {
  it.each(["EXECUTIVE_MANAGER", "LOCATION_MANAGER"] as const)("excludes requester %s from own approval alerts, retaining another authorized manager", async role => {
    const other = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101";
    const { resolver } = createResolver([recipient(assigneeId, [role]), recipient(other, ["EXECUTIVE_MANAGER"])]);
    for (const linked of [false, true]) {
      const snapshot = requestSnapshot("APPROVAL_REQUEST");
      if (linked) snapshot.request.sourceTaskId = "67838862-429b-4c0c-a4c2-f6767fc57b82";
      expect(await resolver.resolveRequest(source("request.created", { kind: "APPROVAL_REQUEST", locationId }), snapshot)).toEqual([other]);
    }
  });
  it.each([false,true])("fails closed when approval requester identity is unavailable (linked=%s)", async linked => {
    const { resolver } = createResolver([recipient(assigneeId, ["EXECUTIVE_MANAGER"])]);
    const snapshot = requestSnapshot("APPROVAL_REQUEST");
    snapshot.request.reporterId = "";
    if (linked) snapshot.request.sourceTaskId = "67838862-429b-4c0c-a4c2-f6767fc57b82";
    expect(await resolver.resolveRequest(source("request.created", { kind: "APPROVAL_REQUEST", locationId }), snapshot)).toEqual([]);
  });
  it("compares UUID identity independent of letter case", async () => {
    const { resolver }=createResolver([recipient(assigneeId,["EXECUTIVE_MANAGER"])]);
    const snapshot=requestSnapshot("APPROVAL_REQUEST");snapshot.request.reporterId=assigneeId.toUpperCase();
    expect(await resolver.resolveRequest(source("request.created",{kind:"APPROVAL_REQUEST",locationId}),snapshot)).toEqual([]);
  });
  it.each([false,true])("still notifies the requester of a final approval decision (linked=%s)", async linked => {
    const { resolver } = createResolver([recipient(assigneeId, ["EXECUTIVE_MANAGER"])]);
    const snapshot = requestSnapshot("APPROVAL_REQUEST"); snapshot.request.status = "APPROVED";
    if (linked) snapshot.request.sourceTaskId = "67838862-429b-4c0c-a4c2-f6767fc57b82";
    expect(await resolver.resolveRequest(source("request.review_decided", { kind: "APPROVAL_REQUEST", locationId, decision: "APPROVED", reporterNotificationVersion: 1 }), snapshot)).toEqual([assigneeId]);
  });
  it("routes request review alerts only to active authorized managers in location scope", async () => {
    const expectedIds = [
      "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
      "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
      "4b7574ee-13a4-44a8-8ec0-d5a1da3e4103",
      "4b7574ee-13a4-44a8-8ec0-d5a1da3e4104",
    ];
    const { resolver } = createResolver([
      recipient(expectedIds[0]!, ["EXECUTIVE_MANAGER"]),
      recipient(expectedIds[1]!, ["DIVISION_MANAGER"]),
      recipient(expectedIds[2]!, ["LOCATION_MANAGER"]),
      recipient(expectedIds[3]!, ["DEPARTMENT_MANAGER"]),
      recipient("4b7574ee-13a4-44a8-8ec0-d5a1da3e4110", ["STAFF"]),
      recipient("4b7574ee-13a4-44a8-8ec0-d5a1da3e4111", ["EXECUTIVE_MANAGER"], [otherLocationId]),
      {
        ...recipient("4b7574ee-13a4-44a8-8ec0-d5a1da3e4112", ["DIVISION_MANAGER"]),
        active: false,
      },
    ]);

    await expect(
      resolver.resolveRequest(
        source("request.created", { kind: "SUGGESTION", locationId }),
        requestSnapshot(),
      ),
    ).resolves.toEqual([expectedIds[0], expectedIds[2]]);
  });

  it("routes PROBLEM_REPORT alerts through assignment approval authorization", async () => {
    const executiveId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101";
    const divisionId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102";
    const { resolver } = createResolver([
      recipient(executiveId, ["EXECUTIVE_MANAGER"]),
      recipient(divisionId, ["DIVISION_MANAGER"]),
      recipient("4b7574ee-13a4-44a8-8ec0-d5a1da3e4103", ["LOCATION_MANAGER"]),
      recipient("4b7574ee-13a4-44a8-8ec0-d5a1da3e4104", ["DEPARTMENT_MANAGER"]),
      recipient("4b7574ee-13a4-44a8-8ec0-d5a1da3e4110", ["STAFF"]),
      recipient("4b7574ee-13a4-44a8-8ec0-d5a1da3e4111", ["EXECUTIVE_MANAGER"], [otherLocationId]),
    ]);

    await expect(
      resolver.resolveRequest(
        source("request.created", { kind: "PROBLEM_REPORT", locationId }),
        requestSnapshot("PROBLEM_REPORT"),
      ),
    ).resolves.toEqual([executiveId, "4b7574ee-13a4-44a8-8ec0-d5a1da3e4103"]);
  });

  it("routes a final request decision only to its active original reporter", async () => {
    const unrelatedId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4110";
    const managerId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4111";
    const request = requestSnapshot();
    request.request.status = "ACCEPTED";
    const { resolver } = createResolver([
      recipient(unrelatedId, ["STAFF"]),
      recipient(managerId, ["EXECUTIVE_MANAGER"]),
      recipient(assigneeId, ["STAFF"]),
    ]);

    await expect(
      resolver.resolveRequest(
        source("request.review_decided", {
          decision: "ACCEPTED",
          kind: "SUGGESTION",
          locationId,
          reporterNotificationVersion: 1,
        }),
        request,
      ),
    ).resolves.toEqual([assigneeId]);
  });

  it("does not route a final request decision when the reporter is inactive", async () => {
    const request = requestSnapshot();
    request.request.status = "ACCEPTED";
    const { resolver } = createResolver([{ ...recipient(assigneeId, ["STAFF"]), active: false }]);

    await expect(
      resolver.resolveRequest(
        source("request.review_decided", {
          decision: "ACCEPTED",
          kind: "SUGGESTION",
          locationId,
          reporterNotificationVersion: 1,
        }),
        request,
      ),
    ).resolves.toEqual([]);
  });

  it("notifies a manager only when that manager is the original reporter", async () => {
    const managerReporterId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4111";
    const request = requestSnapshot();
    request.request.reporterId = managerReporterId;
    request.request.status = "REJECTED";
    const { resolver } = createResolver([
      recipient(assigneeId, ["LOCATION_MANAGER"]),
      recipient(managerReporterId, ["EXECUTIVE_MANAGER"]),
    ]);

    await expect(
      resolver.resolveRequest(
        source("request.review_decided", {
          decision: "REJECTED",
          kind: "SUGGESTION",
          locationId,
          reporterNotificationVersion: 1,
        }),
        request,
      ),
    ).resolves.toEqual([managerReporterId]);
  });

  it.each([
    ["task.assigned", { assigneeId }, assigneeId],
    ["task.blocked_clarification", { assigneeId }, assigneeId],
    ["task.resume_plan_confirmed", { assigneeId }, assigneeId],
    ["task.deadline_updated", { assigneeId }, assigneeId],
    ["task.deadline_overdue", { assigneeId }, assigneeId],
    ["task.blockage_review_scheduled", { assigneeId }, assigneeId],
    ["task.reopened", { assigneeId }, assigneeId],
    ["task.closed", { assigneeId }, assigneeId],
    ["task.admin_closed", { assigneeId }, assigneeId],
  ] as const)("routes %s only to the source assignee", async (type, payload, expected) => {
    const { repository, resolver } = createResolver();

    await expect(resolver.resolve(source(type, payload), snapshot())).resolves.toEqual([expected]);
    expect(repository.listActiveUsersForLocation).not.toHaveBeenCalled();
  });

  it("routes reassignment only to the new assignee, including a same-user reassignment", async () => {
    const { resolver } = createResolver();

    await expect(
      resolver.resolve(source("task.reassigned", { newAssigneeId: replacementId }), snapshot()),
    ).resolves.toEqual([replacementId]);
    await expect(
      resolver.resolve(source("task.reassigned", { newAssigneeId: assigneeId }), snapshot()),
    ).resolves.toEqual([assigneeId]);
  });

  it("routes blocked tasks only to Executive and Division managers with location access", async () => {
    const executiveId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101";
    const divisionId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4104";
    const { resolver } = createResolver([
      recipient(executiveId, ["EXECUTIVE_MANAGER"]),
      recipient(divisionId, ["DIVISION_MANAGER"]),
      recipient("4b7574ee-13a4-44a8-8ec0-d5a1da3e4103", ["LOCATION_MANAGER"]),
      recipient("4b7574ee-13a4-44a8-8ec0-d5a1da3e4102", ["STAFF"]),
      recipient("4b7574ee-13a4-44a8-8ec0-d5a1da3e4112", ["EXECUTIVE_MANAGER"], [otherLocationId]),
      { ...recipient("4b7574ee-13a4-44a8-8ec0-d5a1da3e4113", ["DIVISION_MANAGER"]), active: false },
    ]);

    await expect(resolver.resolve(source("task.block", {}), snapshot())).resolves.toEqual([
      executiveId,
      divisionId,
    ]);
    await expect(
      resolver.resolve(source("task.blockage_review_due", {}), snapshot()),
    ).resolves.toEqual([executiveId, divisionId]);
  });

  it("routes task.resume to active operational managers with matching location access", async () => {
    const expectedIds = [
      "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
      "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
      "4b7574ee-13a4-44a8-8ec0-d5a1da3e4103",
      "4b7574ee-13a4-44a8-8ec0-d5a1da3e4104",
    ] as const;
    const { resolver } = createResolver([
      recipient(expectedIds[0], ["EXECUTIVE_MANAGER"]),
      recipient(expectedIds[1], ["DIVISION_MANAGER"]),
      recipient(expectedIds[2], ["LOCATION_MANAGER"]),
      recipient(expectedIds[3], ["DEPARTMENT_MANAGER"]),
      recipient("4b7574ee-13a4-44a8-8ec0-d5a1da3e4110", ["STAFF"]),
      recipient("4b7574ee-13a4-44a8-8ec0-d5a1da3e4111", ["EXECUTIVE_MANAGER"], [otherLocationId]),
      { ...recipient("4b7574ee-13a4-44a8-8ec0-d5a1da3e4112", ["LOCATION_MANAGER"]), active: false },
    ]);

    await expect(
      resolver.resolve(source("task.resume", { dueAt: snapshot().task.dueAt }), snapshot()),
    ).resolves.toEqual(expectedIds);
  });

  it("uses the real resolution-verification roles, location access and Executive exception", async () => {
    const executiveId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101";
    const divisionId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4104";
    const locationManagerId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4103";
    const departmentManagerId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4105";
    const task = snapshot();
    task.task.assigneeId = executiveId;
    const { resolver } = createResolver([
      recipient(executiveId, ["EXECUTIVE_MANAGER"]),
      recipient(divisionId, ["DIVISION_MANAGER"]),
      recipient(locationManagerId, ["LOCATION_MANAGER"]),
      recipient(departmentManagerId, ["DEPARTMENT_MANAGER"]),
      recipient("4b7574ee-13a4-44a8-8ec0-d5a1da3e4110", ["EXECUTIVE_MANAGER"], [otherLocationId]),
      recipient("4b7574ee-13a4-44a8-8ec0-d5a1da3e4111", ["STAFF"]),
    ]);

    await expect(resolver.resolve(source("task.resolve", {}), task)).resolves.toEqual([
      executiveId,
      divisionId,
      locationManagerId,
      departmentManagerId,
    ]);
  });

  it("excludes a non-Executive manager from verifying their own resolution", async () => {
    const task = snapshot();
    task.task.assigneeId = replacementId;
    const { resolver } = createResolver([
      recipient(replacementId, ["DIVISION_MANAGER"]),
      recipient(assigneeId, ["LOCATION_MANAGER"]),
    ]);

    await expect(resolver.resolve(source("task.resolve", {}), task)).resolves.toEqual([assigneeId]);
  });
});
