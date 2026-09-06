import { randomUUID } from "node:crypto";
import type { AuthPrincipal, RoleCode, TaskDto, WorkRequestDto } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  PostgresTestHarness,
  type CreatedPostgresTestDatabase,
} from "../../test/postgres-test-harness";
import { DatabaseService } from "../database/database.service";
import { WorkRequestsRepository } from "../work-requests/work-requests.repository";
import { WorkRequestsService } from "../work-requests/work-requests.service";
import { AuditService, OutboxService } from "../audit/audit.service";
import { IdentityService } from "../auth/identity.service";
import { OrganizationService } from "../organization/organization.service";
import { AuthorizationService } from "./authorization.service";
import { PushDeliveryRepository } from "../push/push-delivery.repository";
import { PushRecipientResolver } from "../push/push-recipient-resolver";
import { AttachmentsRepository } from "../attachments/attachments.repository";
import { AttachmentsService } from "../attachments/attachments.service";
import type { AttachmentRuntime } from "../attachments/attachment-runtime.provider";

const harness = new PostgresTestHarness({
  allowRemote: false,
  prefixRoot: "bh103_taskread",
  sourceConnectionString: process.env.BH103_TASK_READ_POSTGRES_URL,
});

describe.skipIf(!harness.target.allowed)("canonical Task READ — real PostgreSQL only", () => {
  let created: CreatedPostgresTestDatabase;
  let db: DatabaseService;
  let repo: WorkRequestsRepository;
  let service: WorkRequestsService;
  let push: PushDeliveryRepository;
  beforeAll(async () => {
    created = await harness.createDatabase("bh103_taskread_policy");
    db = new DatabaseService(
      new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: created.connectionString }),
    );
    await db.onModuleInit();
    repo = new WorkRequestsRepository(db);
    push = new PushDeliveryRepository(db);
    service = new WorkRequestsService(
      new AuditService(db),
      new AuthorizationService(),
      new OrganizationService(),
      new OutboxService(db),
      repo,
      new IdentityService(new ConfigService({ NODE_ENV: "test" }), db),
    );
  }, 60_000);
  afterAll(async () => {
    if (created) await harness.closeAndDrop(created, [db]);
  }, 60_000);

  async function fixture(roles: RoleCode[] = ["DIVISION_MANAGER"]) {
    const location = randomUUID(),
      otherLocation = randomUUID(),
      division = randomUUID(),
      otherDivision = randomUUID();
    for (const id of [location, otherLocation])
      await db.query("INSERT INTO locations(id,code,name) VALUES($1,$2,'Synthetic location')", [
        id,
        `L_${id.replaceAll("-", "").toUpperCase()}`,
      ]);
    for (const id of [division, otherDivision]) {
      await db.query("INSERT INTO divisions(id,code,name) VALUES($1,$2,'Synthetic division')", [
        id,
        `D_${id.replaceAll("-", "").toUpperCase()}`,
      ]);
      for (const loc of [location, otherLocation])
        await db.query(
          "INSERT INTO location_divisions(id,location_id,division_id) VALUES($1,$2,$3)",
          [randomUUID(), loc, id],
        );
    }
    const actor: AuthPrincipal = {
      userId: randomUUID(),
      displayName: "Synthetic actor",
      roles,
      locationIds: [location],
    };
    const reporter = randomUUID(),
      assignee = randomUUID();
    for (const [id, userRoles] of [
      [actor.userId, roles],
      [reporter, ["STAFF"]],
      [assignee, ["STAFF"]],
    ] as const) {
      await db.query(
        `INSERT INTO users(id,display_name,employee_code,secret_hash,roles,location_ids,active,created_at,updated_at)
        VALUES($1,'Synthetic user',$2,'test:test',$3::jsonb,$4::jsonb,true,now(),now())`,
        [id, `taskread.${id}`, JSON.stringify(userRoles), JSON.stringify([location])],
      );
    }
    const time = new Date().toISOString();
    async function taskAt(loc: string, div: string | null) {
      const request: WorkRequestDto = {
        id: randomUUID(),
        code: `BR-${randomUUID()}`,
        title: "Synthetic source",
        description: "Local only",
        locationId: loc,
        reporterId: reporter,
        kind: "PROBLEM_REPORT",
        status: "ASSIGNED",
        createdAt: time,
        updatedAt: time,
      };
      await repo.save(request, randomUUID());
      const task: TaskDto = {
        id: randomUUID(),
        code: `BT-${randomUUID()}`,
        title: "Synthetic secret Task",
        description: "Local only",
        locationId: loc,
        responsibleDivisionId: div,
        assigneeId: assignee,
        assigneeName: "Synthetic assignee",
        sourceRequestId: request.id,
        sourceRequestCode: request.code,
        status: "BLOCKED",
        blockedAt: time,
        blockedReviewAt: null,
        createdAt: time,
        updatedAt: time,
      };
      await repo.saveTask(task);
      return task;
    }
    const task = await taskAt(location, division);
    const sibling = await taskAt(location, otherDivision);
    const outside = await taskAt(otherLocation, division);
    const scope = async (div: string | null = division, loc = location) => {
      const id = randomUUID();
      await db.query(
        "INSERT INTO user_management_scopes(id,user_id,location_id,division_id) VALUES($1,$2,$3,$4)",
        [id, actor.userId, loc, div],
      );
      return id;
    };
    return {
      actor,
      task,
      sibling,
      outside,
      reporter,
      assignee,
      location,
      otherLocation,
      division,
      otherDivision,
      scope,
    };
  }
  type Fixture = Awaited<ReturnType<typeof fixture>>;
  async function sees(f: Fixture, task = f.task) {
    const visible = await service.listTasks(f.actor);
    const result = visible.some((t) => t.id === task.id);
    expect(await repo.canReadTask(f.actor, task)).toBe(result);
    expect(await push.canReadTask(f.actor.userId, task.id)).toBe(result);
    return result;
  }
  async function linkedChild(f: Fixture) {
    // The sibling is the parent; approval reporter deliberately equals the actor.
    await db.query(
      `UPDATE work_requests SET source_task_id=$2, approval_location_id=$3, approval_authority_type='EXECUTIVE',
      reporter_id=$4, payload=payload || '{"kind":"APPROVAL_REQUEST","status":"APPROVED"}'::jsonb
      WHERE id=$1`,
      [f.task.sourceRequestId, f.sibling.id, f.location, f.actor.userId],
    );
    await db.query("UPDATE tasks SET fulfillment_approval_id=source_request_id WHERE id=$1", [
      f.task.id,
    ]);
  }

  it("DM reads exact division, not same-location other division or other location", async () => {
    const f = await fixture();
    await f.scope();
    expect(await sees(f)).toBe(true);
    expect(await sees(f, f.sibling)).toBe(false);
    expect(await sees(f, f.outside)).toBe(false);
    expect((await service.getTaskSummary(f.actor)).blockedActive).toBe(1);
  });
  it.each([
    "scope",
    "division",
    "location",
    "mapping",
    "user",
    "location-access",
    "role",
    "classification",
  ] as const)(
    "DM revocation: %s takes effect with the old principal, including queued push eligibility",
    async (cause) => {
      const f = await fixture();
      const id = await f.scope();
      expect(await sees(f)).toBe(true);
      switch (cause) {
        case "scope":
          await db.query("UPDATE user_management_scopes SET active=false WHERE id=$1", [id]);
          break;
        case "division":
          await db.query("UPDATE divisions SET active=false WHERE id=$1", [f.division]);
          break;
        case "location":
          await db.query("UPDATE locations SET active=false WHERE id=$1", [f.location]);
          break;
        case "mapping":
          await db.query(
            "UPDATE location_divisions SET active=false WHERE location_id=$1 AND division_id=$2",
            [f.location, f.division],
          );
          break;
        case "user":
          await db.query("UPDATE users SET active=false WHERE id=$1", [f.actor.userId]);
          break;
        case "location-access":
          await db.query("UPDATE users SET location_ids='[]' WHERE id=$1", [f.actor.userId]);
          break;
        case "role":
          await db.query("UPDATE users SET roles='[\"STAFF\"]' WHERE id=$1", [f.actor.userId]);
          break;
        case "classification":
          await db.query("UPDATE tasks SET responsible_division_id=$2 WHERE id=$1", [
            f.task.id,
            f.otherDivision,
          ]);
          break;
      }
      expect(await sees(f)).toBe(false);
      expect((await service.getTaskSummary(f.actor)).blockedActive).toBe(0);
      await expect(service.getTaskResumePlan(f.task.id, f.actor)).rejects.toMatchObject({
        status: 404,
      });
    },
  );
  it.each(["membership", "location-wide", "null", "absent"] as const)(
    "DM cannot use %s fallback",
    async (variant) => {
      const f = await fixture();
      if (variant === "membership")
        await db.query(
          "INSERT INTO user_location_divisions(id,user_id,location_id,division_id) VALUES($1,$2,$3,$4)",
          [randomUUID(), f.actor.userId, f.location, f.division],
        );
      if (variant === "location-wide") await f.scope(null);
      if (variant === "null") {
        await f.scope();
        await db.query("UPDATE tasks SET responsible_division_id=NULL WHERE id=$1", [f.task.id]);
      }
      expect(await sees(f)).toBe(false);
    },
  );
  it.each(["valid", "missing", "inactive", "specific", "inactive-location"] as const)(
    "LM scope %s",
    async (variant) => {
      const f = await fixture(["LOCATION_MANAGER"]);
      if (variant !== "missing") {
        const id = await f.scope(variant === "specific" ? f.division : null);
        if (variant === "inactive")
          await db.query("UPDATE user_management_scopes SET active=false WHERE id=$1", [id]);
        if (variant === "inactive-location")
          await db.query("UPDATE locations SET active=false WHERE id=$1", [f.location]);
      }
      await db.query("UPDATE tasks SET responsible_division_id=NULL WHERE id=$1", [f.task.id]);
      expect(await sees(f)).toBe(variant === "valid");
      expect(await sees(f, f.sibling)).toBe(variant === "valid");
      expect(await sees(f, f.outside)).toBe(false);
    },
  );
  it.each([
    "ACCOUNTING",
    "MARKETING",
    "DEPARTMENT_MANAGER",
    "STAFF",
    "EXTERNAL_PARTNER",
  ] as RoleCode[])("%s has no generic authority", async (role) => {
    const f = await fixture([role]);
    expect(await sees(f)).toBe(false);
  });
  it.each([false, true])("DM + LM location-wide grant present=%s", async (valid) => {
    const f = await fixture(["DIVISION_MANAGER", "LOCATION_MANAGER"]);
    await f.scope();
    if (valid) await f.scope(null);
    expect(await sees(f, f.sibling)).toBe(valid);
  });
  it("DM + ACCOUNTING has no broad fallback", async () => {
    const f = await fixture(["DIVISION_MANAGER", "ACCOUNTING"]);
    await f.scope();
    expect(await sees(f, f.sibling)).toBe(false);
  });
  it("Executive reads authorized historical NULL and fulfillment, never unauthorized location", async () => {
    const f = await fixture(["EXECUTIVE_MANAGER"]);
    await linkedChild(f);
    expect(await sees(f)).toBe(true);
    expect(await sees(f, f.outside)).toBe(false);
    await db.query("UPDATE tasks SET responsible_division_id=NULL WHERE id=$1", [f.task.id]);
    await db.query("UPDATE locations SET active=false WHERE id=$1", [f.location]);
    expect(await sees(f)).toBe(true);
  });
  it.each(["assignee", "reporter"] as const)(
    "personal %s requires current location and active identity, not scopes",
    async (relationship) => {
      const f = await fixture(["STAFF"]);
      if (relationship === "assignee")
        await db.query(
          "UPDATE tasks SET assignee_id=$2, responsible_division_id=NULL WHERE id=$1",
          [f.task.id, f.actor.userId],
        );
      else {
        await db.query("UPDATE work_requests SET reporter_id=$2 WHERE id=$1", [
          f.task.sourceRequestId,
          f.actor.userId,
        ]);
        await db.query("UPDATE tasks SET responsible_division_id=NULL WHERE id=$1", [f.task.id]);
      }
      expect(await sees(f)).toBe(true);
      await db.query("UPDATE users SET location_ids='[]' WHERE id=$1", [f.actor.userId]);
      expect(await sees(f)).toBe(false);
      await db.query("UPDATE users SET location_ids=$2::jsonb, active=false WHERE id=$1", [
        f.actor.userId,
        JSON.stringify([f.location]),
      ]);
      expect(await sees(f)).toBe(false);
    },
  );
  it("historical finalAssigneeId is not personal authority", async () => {
    const f = await fixture(["STAFF"]);
    await db.query(
      "UPDATE work_requests SET payload=payload || jsonb_build_object('assignmentProposal',jsonb_build_object('finalAssigneeId',$2::text)) WHERE id=$1",
      [f.task.sourceRequestId, f.actor.userId],
    );
    expect(await sees(f)).toBe(false);
  });
  it("fulfillment uses child Division, not approval requester/parent/approval Division", async () => {
    const f = await fixture();
    await linkedChild(f);
    await f.scope(f.otherDivision);
    expect(await sees(f)).toBe(false);
    await f.scope();
    expect(await sees(f)).toBe(true);
    await db.query("UPDATE users SET roles='[\"STAFF\"]' WHERE id=$1", [f.actor.userId]);
    expect(await sees(f)).toBe(false);
    await db.query("UPDATE tasks SET assignee_id=$2 WHERE id=$1", [f.task.id, f.actor.userId]);
    expect(await sees(f)).toBe(true);
  });
  it("notifications and counts disappear on revocation; UUID read cannot recover their data", async () => {
    const f = await fixture();
    const scope = await f.scope();
    const id = randomUUID();
    await repo.saveManagerNotification({
      id,
      type: "TASK_BLOCKED",
      taskId: f.task.id,
      taskCode: f.task.code,
      requestId: f.task.sourceRequestId,
      requestCode: f.task.sourceRequestCode,
      title: f.task.title,
      assigneeName: f.task.assigneeName,
      locationId: f.location,
      message: "Sensitive synthetic message",
      createdAt: f.task.createdAt,
      readAtByUserId: {},
    });
    expect((await service.listManagerNotifications(f.actor)).map((n) => n.id)).toContain(id);
    expect((await service.getManagerNotificationSummary(f.actor)).unread).toBe(1);
    await db.query("UPDATE user_management_scopes SET active=false WHERE id=$1", [scope]);
    expect(await service.listManagerNotifications(f.actor)).toEqual([]);
    expect((await service.getManagerNotificationSummary(f.actor)).unread).toBe(0);
    await expect(service.markManagerNotificationRead(id, f.actor)).rejects.toMatchObject({
      status: 404,
    });
  });
  it("attachments, blockage history, source report and download deny hidden UUIDs", async () => {
    const f = await fixture();
    // No storage call is reached: these real service paths deny before reading objects.
    const attachments = new AttachmentsRepository(db);
    const runtime = { enabled: true } as AttachmentRuntime;
    const sut = new AttachmentsService(
      new AuditService(db),
      new AuthorizationService(),
      runtime,
      attachments,
      repo,
    );
    await expect(sut.listForTask(f.task.id, f.actor)).rejects.toMatchObject({ status: 404 });
    await expect(sut.listTaskBlockageHistory(f.task.id, f.actor)).rejects.toMatchObject({
      status: 404,
    });
    await expect(sut.listSourceReportForTask(f.task.id, f.actor)).rejects.toMatchObject({
      status: 404,
    });
    const id = randomUUID();
    // Exercise download authorization with a real persisted attachment identity.
    const record = await attachments.createInitiated({
      id,
      taskId: f.task.id,
      uploadedByUserId: f.assignee,
      role: "PROGRESS",
      declaredMimeType: "image/jpeg",
      declaredSizeBytes: 10,
      stagingObjectKey: `staging/${id}`,
      idempotencyKey: randomUUID(),
      createdAt: f.task.createdAt,
    });
    await expect(sut.createDownload(record.id, f.actor)).rejects.toMatchObject({ status: 404 });
  });
  it("Task push selection rechecks exact current authority, no broad manager fallback", async () => {
    const f = await fixture();
    const id = await f.scope();
    const resolver = new PushRecipientResolver(new AuthorizationService(), push);
    const source = {
      id: randomUUID(),
      aggregateId: f.task.id,
      occurredAt: f.task.createdAt,
      type: "task.block" as const,
      payload: { blockedAt: f.task.blockedAt },
    };
    const snapshot = (await push.findTask(f.task.id))!;
    expect(await resolver.resolve(source, snapshot)).toContain(f.actor.userId);
    await db.query("UPDATE user_management_scopes SET active=false WHERE id=$1", [id]);
    expect(await resolver.resolve(source, snapshot)).not.toContain(f.actor.userId);
  });
});
