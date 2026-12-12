import { randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import type { AuthPrincipal, TaskDto, WorkRequestDto } from "@barrels/contracts";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  PostgresTestHarness,
  type CreatedPostgresTestDatabase,
} from "../../test/postgres-test-harness";
import { DatabaseService } from "../database/database.service";
import { applySchemaMigrationV24 } from "../database/schema-v24";
import { AuditService, OutboxService } from "../audit/audit.service";
import { IdentityService } from "../auth/identity.service";
import { OrganizationService } from "../organization/organization.service";
import { AttentionOverviewService } from "./attention-overview.service";
import { WorkRequestsService } from "./work-requests.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { TaskManagementScopeAuthorization } from "../authorization/task-management-scope.authorization";
import { WorkRequestsRepository } from "./work-requests.repository";
import { TaskJustificationsService } from "./task-justifications.service";
import { TaskAttentionService } from "./task-attention.service";
import {
  recordAssignmentNotification,
  scanAssignmentReminders,
} from "./task-assignment-notifications";
import { PushDeliveryRepository } from "../push/push-delivery.repository";
import { PushDeliveryService } from "../push/push-delivery.service";
import { PushDeliveryConfig } from "../push/push-delivery.config";
import { PushRecipientResolver } from "../push/push-recipient-resolver";
import { ReleaseState } from "../release/release-state";
import type { ClaimedPushDelivery, DerivedPushEventPayload } from "../push/push-delivery.types";

const harness = new PostgresTestHarness({
  allowRemote: false,
  prefixRoot: "bh103_attention",
  sourceConnectionString: process.env.BH103_V14_POSTGRES_URL,
});
describe.skipIf(!harness.target.allowed)(
  "assignment cycles, Inbox and managerial workload on disposable PostgreSQL",
  () => {
    let created: CreatedPostgresTestDatabase,
      db: DatabaseService,
      repo: WorkRequestsRepository,
      attention: TaskAttentionService,
      justifications: TaskJustificationsService,
      push: PushDeliveryRepository;
    beforeAll(async () => {
      vi.stubEnv("TASK_ASSIGNMENT_NOTIFICATIONS_ENABLED", "true");
      await harness.ensureDisposableClusterRoles();
      created = await harness.createDatabase("bh103_attention_workflow");
      const config = { DATA_STORE: "postgres", DATABASE_URL: created.connectionString };
      db = new DatabaseService(new ConfigService({ ...config, API_SCHEMA_POLICY: "apply" }));
      await db.onModuleInit();
      await db.transaction(tx => applySchemaMigrationV24({
        query: tx.query.bind(tx), exec: async sql => { await tx.query(sql); },
      }, true));
      await db.onApplicationShutdown();
      db = new DatabaseService(new ConfigService({ ...config, API_SCHEMA_POLICY: "verify" }));
      await db.onModuleInit();
      repo = new WorkRequestsRepository(db);
      attention = new TaskAttentionService(db, repo);
      push = new PushDeliveryRepository(db);
      justifications = new TaskJustificationsService(
        db,
        repo,
        new TaskManagementScopeAuthorization(new AuthorizationService()),
        new AuditService(db),
      );
      expect(
        (await db.query("SELECT current_setting('bh103.disposable_cluster') marker")).rows[0]!
          .marker,
      ).toBe("on");
    }, 60000);
    afterAll(async () => {
      vi.unstubAllEnvs();
      if (created) await harness.closeAndDrop(created, [db]);
    });
    async function fixture(native = true, selfAssigned = false) {
      const location = randomUUID(),
        stamp = new Date().toISOString();
      await db.query("INSERT INTO locations(id,code,name) VALUES($1,$2,'Synthetic')", [
        location,
        `L_${location.replaceAll("-", "").toUpperCase()}`,
      ]);
      async function user(role: AuthPrincipal["roles"][number]): Promise<AuthPrincipal> {
        const id = randomUUID();
        await db.query(
          `INSERT INTO users(id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at)
        VALUES($1::uuid,'Synthetic',$1::text,'not-a-login',true,$2::jsonb,$3::jsonb,now(),now())`,
          [id, JSON.stringify([role]), JSON.stringify([location])],
        );
        return { userId: id, displayName: "Synthetic", roles: [role], locationIds: [location] };
      }
      const manager = await user("EXECUTIVE_MANAGER"),
        actor = selfAssigned ? manager : await user("TECHNICAL"),
        other = await user("TECHNICAL");
      const request: WorkRequestDto = {
        id: randomUUID(),
        code: "SYNTHETIC",
        title: "Synthetic",
        description: "Synthetic",
        locationId: location,
        reporterId: other.userId,
        kind: "PROBLEM_REPORT",
        status: "ASSIGNED",
        createdAt: stamp,
        updatedAt: stamp,
      };
      await repo.save(request, randomUUID());
      const task: TaskDto = {
        id: randomUUID(),
        code: "SYNTHETIC",
        title: "Synthetic",
        description: "Synthetic",
        sourceRequestId: request.id,
        sourceRequestCode: request.code,
        assigneeId: actor.userId,
        assigneeName: "Synthetic",
        locationId: location,
        status: "ASSIGNED",
        blockedReviewAt: null,
        createdAt: stamp,
        updatedAt: stamp,
      };
      await repo.saveTask(task, undefined, native ? manager.userId : undefined);
      const cycle = (
        await db.query<{ id: string }>(
          "SELECT current_assignment_cycle_id id FROM tasks WHERE id=$1",
          [task.id],
        )
      ).rows[0]!.id;
      const age = async (minutes: number) => {
        await db.query(
          "UPDATE task_assignment_cycles SET assigned_at=clock_timestamp()-($2*interval '1 minute') WHERE id=$1",
          [cycle, minutes],
        );
      };
      const scan = () => db.transaction(scanAssignmentReminders);
      const notices = () =>
        db.query(
          "SELECT * FROM manager_notifications WHERE task_id=$1 AND notification_type IN ('TASK_ASSIGNED','TASK_UNACKNOWLEDGED_REMINDER') ORDER BY created_at",
          [task.id],
        );
      return { task, request, actor, other, manager, cycle, location, age, scan, notices };
    }
    it("persists one immediate event in the assignment transaction, visible only to its executor", async () => {
      const f = await fixture();
      expect((await f.notices()).rows.map((r) => r.notification_type)).toEqual(["TASK_ASSIGNED"]);
      expect(await attention.inbox(f.actor)).toHaveLength(1);
      expect(await attention.inbox(f.other)).toEqual([]);
      expect(await attention.inbox(f.manager)).toEqual([]);
      await db.transaction((tx) => recordAssignmentNotification(tx, f.task.id));
      expect((await f.notices()).rows).toHaveLength(1);
    });
    it("keeps the takeover action and delayed reminder for a self-assigned Task", async () => {
      const f = await fixture(true, true);
      expect((await f.notices()).rows).toEqual([]);
      const state = (await attention.states(f.actor, [])).find(item => item.task.id === f.task.id);
      expect(state?.reasons).toContain("De preluat");
      await f.age(6);
      await f.scan();
      expect((await f.notices()).rows.map(row => row.notification_type)).toEqual([
        "TASK_UNACKNOWLEDGED_REMINDER",
      ]);
    });

    it("records one acknowledgement for the authorized author and reuses Inbox read state", async () => {
      const f = await fixture();
      const requests = new WorkRequestsService(
        new AuditService(db), new AuthorizationService(), new OrganizationService(),
        new OutboxService(db), repo, new IdentityService(new ConfigService({ NODE_ENV: "test" }), db),
      );
      const overview = new AttentionOverviewService(attention, justifications, requests, repo, db);
      const attempts = await Promise.allSettled([
        requests.transitionTask(f.task.id, { action: "ACKNOWLEDGE" }, f.actor),
        requests.transitionTask(f.task.id, { action: "ACKNOWLEDGE" }, f.actor),
      ]);
      expect(attempts.filter(result => result.status === "fulfilled")).toHaveLength(1);
      expect(attempts.find(result => result.status === "rejected")).toMatchObject({ reason: { status: 409 } });
      expect((await repo.findTaskById(f.task.id))?.status).toBe("ACKNOWLEDGED");
      expect(await attention.inbox(f.manager)).toEqual([]);
      const notices = await attention.inbox(f.manager, true);
      expect(notices).toEqual([expect.objectContaining({
        type: "TASK_ACKNOWLEDGED", task: expect.objectContaining({ id: f.task.id }),
      })]);
      expect(await attention.inbox(f.other, true)).toEqual([]);
      expect((await attention.inbox(f.actor, true)).map(item => item.type)).toEqual(["TASK_ASSIGNED"]);
      const notice = { kind: "assignment", id: notices[0]!.id };
      const readState = async () => (await overview.overview(f.manager, false, true))
        .entries.find(entry => entry.id === notice.id)?.read;
      const selection = { items: [notice] };
      expect(await overview.markInformationRead(selection, f.other)).toEqual({
        results: [{ ...notice, status: "skipped" }],
      });
      expect(await readState()).toBe(false);
      expect(await overview.markInformationRead(selection, f.manager)).toEqual({
        results: [{ ...notice, status: "read" }],
      });
      expect(await readState()).toBe(true);
      await db.query("UPDATE users SET active=false WHERE id=$1", [f.manager.userId]);
      expect(await attention.inbox(f.manager, true)).toEqual([]);
    });

    it("publishes one start notice per authorized manager after a real executor transition", async () => {
      const f = await fixture();
      await db.query("UPDATE users SET roles=$2::jsonb WHERE id=$1", [
        f.other.userId, JSON.stringify(["EXECUTIVE_MANAGER", "LOCATION_MANAGER"]),
      ]);
      await db.query(
        "INSERT INTO user_management_scopes(id,user_id,location_id) VALUES($1,$2,$3)",
        [randomUUID(), f.other.userId, f.location],
      );
      const requests = new WorkRequestsService(
        new AuditService(db), new AuthorizationService(), new OrganizationService(),
        new OutboxService(db), repo, new IdentityService(new ConfigService({ NODE_ENV: "test" }), db),
      );
      const overview = new AttentionOverviewService(attention, justifications, requests, repo, db);
      const started = () => db.query<{ id: string; recipient: string }>(
        "SELECT id,payload->>'recipientUserId' AS recipient FROM manager_notifications WHERE task_id=$1 AND notification_type='TASK_STARTED'",
        [f.task.id],
      );

      await requests.transitionTask(f.task.id, { action: "MARK_SEEN" }, f.actor);
      await expect(requests.transitionTask(f.task.id, { action: "START" }, f.actor)).rejects.toMatchObject({ status: 409 });
      expect((await started()).rows).toEqual([]);
      await requests.transitionTask(f.task.id, { action: "ACKNOWLEDGE" }, f.actor);
      expect((await started()).rows).toEqual([]);
      await expect(requests.transitionTask(f.task.id, { action: "START" }, f.other)).rejects.toMatchObject({ status: 404 });
      await db.query("UPDATE users SET location_ids='[]'::jsonb WHERE id=$1", [f.actor.userId]);
      await expect(requests.transitionTask(f.task.id, { action: "START" }, f.actor)).rejects.toMatchObject({ status: 404 });
      await db.query("UPDATE users SET location_ids=$2::jsonb WHERE id=$1", [f.actor.userId, JSON.stringify([f.location])]);

      const attempts = await Promise.allSettled([
        requests.transitionTask(f.task.id, { action: "START" }, f.actor),
        requests.transitionTask(f.task.id, { action: "START" }, f.actor),
      ]);
      expect(attempts.filter(result => result.status === "fulfilled")).toHaveLength(1);
      expect(attempts.find(result => result.status === "rejected")).toMatchObject({ reason: { status: 409 } });
      expect((await repo.findTaskById(f.task.id))?.status).toBe("IN_PROGRESS");
      expect((await repo.findById(f.request.id))?.status).toBe("IN_PROGRESS");

      const rows = (await started()).rows;
      expect(rows.map(row => row.recipient).sort()).toEqual([f.manager.userId, f.other.userId].sort());
      expect((await attention.inbox(f.manager, true)).map(item => item.type)).toEqual(["TASK_ACKNOWLEDGED"]);
      expect((await attention.inbox(f.manager, true, true)).map(item => item.type).sort())
        .toEqual(["TASK_ACKNOWLEDGED", "TASK_STARTED"]);
      expect((await attention.inbox(f.actor, true, true)).some(item => item.type === "TASK_STARTED")).toBe(false);
      expect(await requests.listManagerNotifications(f.manager)).toEqual([]);
      const otherNotice = rows.find(row => row.recipient === f.other.userId)!;
      expect(await overview.markInformationRead({ items: [{ kind: "assignment", id: otherNotice.id }] }, f.other))
        .toEqual({ results: [{ kind: "assignment", id: otherNotice.id, status: "read" }] });

      // The reporter still has Task read access after losing the managerial scope.
      await db.query("UPDATE users SET roles='[\"STAFF\"]'::jsonb WHERE id=$1", [f.other.userId]);
      expect(await attention.inbox(f.other, true, true)).toEqual([]);
      expect(await overview.markInformationRead({ items: [{ kind: "assignment", id: otherNotice.id }] }, f.other))
        .toEqual({ results: [{ kind: "assignment", id: otherNotice.id, status: "skipped" }] });
    });

    it("delivers the start notice when the assignee also has managerial authority", async () => {
      const f = await fixture(true, true);
      const requests = new WorkRequestsService(
        new AuditService(db), new AuthorizationService(), new OrganizationService(),
        new OutboxService(db), repo, new IdentityService(new ConfigService({ NODE_ENV: "test" }), db),
      );

      await requests.transitionTask(f.task.id, { action: "ACKNOWLEDGE" }, f.actor);
      await requests.transitionTask(f.task.id, { action: "START" }, f.actor);

      expect((await attention.inbox(f.actor, true, true)).map(item => item.type)).toEqual(["TASK_STARTED"]);
    });

    it("uses assigned_at rather than due_at, waits five minutes, and survives repository restart", async () => {
      const f = await fixture();
      await f.age(4.9);
      await f.scan();
      expect((await f.notices()).rows).toHaveLength(1);
      await f.age(5.1);
      await new PushDeliveryRepository(db).scanAssignmentReminders();
      await f.scan();
      expect((await f.notices()).rows.map((r) => r.notification_type)).toEqual([
        "TASK_ASSIGNED",
        "TASK_UNACKNOWLEDGED_REMINDER",
      ]);
      expect(await new TaskAttentionService(db, repo).inbox(f.actor)).toHaveLength(2);
      expect((await attention.workload(f.manager))[0]!.reasons).toContain("unacknowledged");
    });
    it.each(["ACKNOWLEDGED", "BLOCKED", "RESOLVED", "ADMIN_CLOSED"])(
      "does not remind a %s Task",
      async (status) => {
        const f = await fixture();
        await f.age(6);
        await db.query("UPDATE tasks SET payload=payload||$2::jsonb WHERE id=$1", [
          f.task.id,
          JSON.stringify({
            status,
            acknowledgedAt: status === "ACKNOWLEDGED" ? new Date().toISOString() : null,
          }),
        ]);
        await f.scan();
        expect((await f.notices()).rows).toHaveLength(1);
      },
    );
    it("does not remind an ASSIGNED task with ACK history, or a legacy cycle without assigned_at", async () => {
      const f = await fixture();
      await f.age(6);
      await db.query(
        "UPDATE tasks SET payload=payload||jsonb_build_object('acknowledgedAt',now()) WHERE id=$1",
        [f.task.id],
      );
      await f.scan();
      expect((await f.notices()).rows).toHaveLength(1);
      const legacy = await fixture(false);
      await legacy.scan();
      expect((await legacy.notices()).rows).toHaveLength(0);
    });
    it("deduplicates simultaneous scans and rolls back Inbox together with outbox", async () => {
      const f = await fixture();
      await f.age(6);
      await Promise.all([f.scan(), f.scan(), f.scan()]);
      expect((await f.notices()).rows).toHaveLength(2);
      const rollback = await fixture();
      await rollback.age(6);
      await expect(
        db.transaction(async (tx) => {
          await tx.query("SELECT id FROM tasks WHERE id=$1 FOR UPDATE", [rollback.task.id]);
          await recordAssignmentNotification(tx, rollback.task.id, true);
          throw new Error("synthetic rollback");
        }),
      ).rejects.toThrow("synthetic rollback");
      expect((await rollback.notices()).rows).toHaveLength(1);
      expect(
        (
          await db.query("SELECT count(*)::int n FROM outbox_events WHERE deduplication_key=$1", [
            `assignment:TASK_UNACKNOWLEDGED_REMINDER:${rollback.cycle}:${rollback.actor.userId}`,
          ])
        ).rows[0]!.n,
      ).toBe(0);
    });
    it("reassignment to the same person starts a fresh cycle and hides prior-cycle Inbox", async () => {
      const f = await fixture();
      await f.age(6);
      await f.scan();
      const updated = await repo.reassignTask({
        actorId: f.manager.userId,
        authorizeTaskWrite: async () => {},
        taskId: f.task.id,
        assigneeId: f.actor.userId,
        assigneeName: "Synthetic",
        dueAt: new Date(Date.now() + 3600000).toISOString(),
        expectedTaskUpdatedAt: f.task.updatedAt,
        updatedAt: new Date(Date.now() + 1000).toISOString(),
        operationId: randomUUID(),
        validateEligibility: async () => {},
      });
      expect(updated.assigneeId).toBe(f.actor.userId);
      await f.scan();
      expect((await f.notices()).rows).toHaveLength(3);
      expect((await attention.inbox(f.actor)).map((x) => x.type)).toEqual(["TASK_ASSIGNED"]);
      expect(await attention.workload(f.manager)).toEqual([]);
    });
    it("revocation/inactivation removes Inbox and workload and prevents new reminders", async () => {
      const f = await fixture();
      await f.age(6);
      await db.query("UPDATE users SET location_ids='[]' WHERE id=$1", [f.actor.userId]);
      await f.scan();
      expect((await f.notices()).rows).toHaveLength(1);
      expect(await attention.inbox(f.actor)).toEqual([]);
      await db.query("UPDATE users SET active=false WHERE id=$1", [f.manager.userId]);
      expect(await attention.workload(f.manager)).toEqual([]);
      expect(await attention.workload(f.other)).toEqual([]);
    });
    it("uses current management scopes and never treats empty Location access as global", async () => {
      const f = await fixture();
      await f.age(6);
      await db.query("UPDATE users SET roles='[\"LOCATION_MANAGER\"]' WHERE id=$1", [
        f.manager.userId,
      ]);
      expect(await attention.workload(f.manager)).toEqual([]);
      const scope = randomUUID();
      await db.query(
        "INSERT INTO user_management_scopes(id,user_id,location_id) VALUES($1,$2,$3)",
        [scope, f.manager.userId, f.location],
      );
      expect(await attention.workload(f.manager)).toHaveLength(1);
      await db.query("UPDATE user_management_scopes SET active=false WHERE id=$1", [scope]);
      expect(await attention.workload(f.manager)).toEqual([]);
      await db.query(
        "UPDATE users SET roles='[\"EXECUTIVE_MANAGER\"]',location_ids='[]' WHERE id=$1",
        [f.manager.userId],
      );
      expect(await attention.workload(f.manager)).toEqual([]);
    });
    it("includes manual requests, waits for executor clarification, then shows the reply exactly once", async () => {
      const f = await fixture();
      expect(await attention.workload(f.manager)).toEqual([]);
      const created = await justifications.create(
          f.task.id,
          { assignmentCycleId: f.cycle },
          f.manager,
        ),
        id = created.requests[0]!.id;
      expect((await attention.workload(f.manager))[0]!.reasons).toEqual(["manual"]);
      await justifications.respond(f.task.id, id, { reason: "Synthetic" }, f.actor);
      expect((await attention.workload(f.manager))[0]!.reasons).toEqual(["review"]);
      const clarification = randomUUID();
      await justifications.review(
        f.task.id,
        id,
        {
          operationId: clarification,
          predecessorId: null,
          kind: "CLARIFICATION_REQUESTED",
          message: "Synthetic question",
        },
        f.manager,
      );
      expect(await attention.workload(f.manager)).toEqual([]);
      const reply = randomUUID();
      await justifications.review(
        f.task.id,
        id,
        {
          operationId: reply,
          predecessorId: clarification,
          kind: "CLARIFICATION_RESPONDED",
          message: "Synthetic reply",
        },
        f.actor,
      );
      expect(await attention.workload(f.manager)).toHaveLength(1);
      await justifications.review(
        f.task.id,
        id,
        { operationId: randomUUID(), predecessorId: reply, kind: "ANALYZED" },
        f.manager,
      );
      expect(await attention.workload(f.manager)).toEqual([]);
    });
    it("deduplicates workload categories and excludes blocked Tasks from overdue", async () => {
      const f = await fixture();
      await f.age(6);
      await db.query("UPDATE tasks SET due_at=now()-interval '1 minute' WHERE id=$1", [f.task.id]);
      const rows = await attention.workload(f.manager);
      expect(rows).toHaveLength(1);
      expect(rows[0]!.reasons).toEqual(["unacknowledged", "overdue"]);
      await db.query(
        'UPDATE tasks SET payload=payload||\'{"status":"BLOCKED"}\'::jsonb WHERE id=$1',
        [f.task.id],
      );
      expect((await attention.workload(f.manager))[0]!.reasons).toEqual(["blocked"]);
    });
    async function reminderClaim(
      f: Awaited<ReturnType<typeof fixture>>,
    ): Promise<ClaimedPushDelivery> {
      await f.age(6);
      await f.scan();
      const row = (
        await db.query<{ id: string; payload: DerivedPushEventPayload }>(
          "SELECT id,payload FROM outbox_events WHERE aggregate_id=$1 AND event_type='push.task.unacknowledged_reminder'",
          [f.task.id],
        )
      ).rows[0]!;
      return {
        event: row.payload,
        deliveryId: randomUUID(),
        outboxEventId: row.id,
        subscriptionId: await subscribe(f),
        attemptCount: 1,
      };
    }
    it("rechecks ACK/BLOCK/access before Push dispatch", async () => {
      const f = await fixture(),
        claim = await reminderClaim(f),
        send = vi.fn(async () => {});
      expect(await push.withGuardedTaskDelivery(claim, send)).toBe(true);
      expect(send).toHaveBeenCalledTimes(1);
      await db.query("UPDATE users SET location_ids='[]' WHERE id=$1", [f.actor.userId]);
      expect(await push.withGuardedTaskDelivery(claim, send)).toBe(false);
      expect(send).toHaveBeenCalledTimes(1);
    });
    it.each(["revoke", "ack", "block"])(
      "serializes %s with a real in-flight send",
      async (action) => {
        const f = await fixture(),
          claim = await reminderClaim(f);
        let entered!: () => void, release!: () => void;
        const started = new Promise<void>((r) => (entered = r)),
          pause = new Promise<void>((r) => (release = r));
        const delivery = push.withGuardedTaskDelivery(claim, async () => {
          entered();
          await pause;
        });
        await started;
        let revoked = false;
        const sql =
          action === "revoke"
            ? "UPDATE users SET location_ids='[]' WHERE id=$1"
            : `UPDATE tasks SET payload=payload||$2::jsonb WHERE id=$1`;
        const params =
          action === "revoke"
            ? [f.actor.userId]
            : [
                f.task.id,
                JSON.stringify(
                  action === "ack"
                    ? { status: "ACKNOWLEDGED", acknowledgedAt: new Date().toISOString() }
                    : { status: "BLOCKED" },
                ),
              ];
        const revoke = db
          .query(`/* synthetic_attention_lock */ ${sql}`, params)
          .then(() => (revoked = true));
        try {
          let waiting = false;
          for (let i = 0; i < 100; i++) {
            waiting =
              (
                await db.query(
                  "SELECT 1 FROM pg_stat_activity WHERE query LIKE '/* synthetic_attention_lock */%' AND wait_event_type='Lock'",
                )
              ).rows.length > 0;
            if (waiting) break;
            await new Promise((r) => setTimeout(r, 10));
          }
          expect(waiting).toBe(true);
          expect(revoked).toBe(false);
        } finally {
          release();
        }
        await delivery;
        await revoke;
        expect(
          await push.withGuardedTaskDelivery(claim, async () => {
            throw new Error("must not send");
          }),
        ).toBe(false);
      },
    );
    async function subscribe(f: Awaited<ReturnType<typeof fixture>>) {
      const id = randomUUID();
      await db.query(
        `INSERT INTO push_subscriptions(id,endpoint,user_id,payload,created_at,updated_at)
    VALUES($1,$2,$3,$4::jsonb,now(),now())`,
        [
          id,
          `https://synthetic.invalid/${randomUUID()}`,
          f.actor.userId,
          JSON.stringify({ keys: { auth: "synthetic", p256dh: "synthetic" } }),
        ],
      );
      return id;
    }
    function worker(send: ReturnType<typeof vi.fn>, enabled = true) {
      const authorization = new AuthorizationService();
      const service = new PushDeliveryService(
        authorization,
        new PushDeliveryConfig(
          new ConfigService({ WEB_PUSH_DELIVERY_ENABLED: enabled ? "true" : "false" }),
        ),
        new PushRecipientResolver(authorization, push),
        push,
        { assertConfigured: () => {}, send } as never,
        () => 0.5,
      );
      service.attachRelease(new ReleaseState());
      return service;
    }
    it("delivers distinct assignment/reminder payloads through the existing worker using only a synthetic sender", async () => {
      const f = await fixture();
      await subscribe(f);
      const send = vi.fn(async () => ({ statusCode: 201 }));
      const service = worker(send);
      const own = () =>
        send.mock.calls
          .map((call) => (call as unknown as [unknown, { taskId: string; type: string }])[1])
          .filter((payload) => payload.taskId === f.task.id);
      await service.runOnce();
      expect(own()).toHaveLength(1);
      await f.age(6);
      await service.runOnce();
      expect(own()).toHaveLength(2);
      const types = own().map((payload) => payload.type);
      expect(types).toEqual(["TASK_ASSIGNED", "TASK_UNACKNOWLEDGED_REMINDER"]);
      await service.runOnce();
      expect(own()).toHaveLength(2);
    });
    it("generates Inbox while Push is disabled and never auto-replays uncertain sends after restart", async () => {
      const f = await fixture();
      await subscribe(f);
      await f.age(6);
      const never = vi.fn();
      await worker(never, false).runOnce();
      expect(never).not.toHaveBeenCalled();
      expect((await f.notices()).rows).toHaveLength(2);
      const uncertain = vi.fn(async () => {
        throw new Error("synthetic lost response");
      });
      // Release-aware production workers retain UNKNOWN; a new worker must not reclaim its lease.
      const service = worker(uncertain);
      await service.runOnce();
      const calls = uncertain.mock.calls.length;
      expect(calls).toBe(1);
      await db.query(
        "UPDATE push_deliveries SET lease_expires_at=now()-interval '1 minute' WHERE status='PROCESSING'",
      );
      await worker(uncertain).runOnce();
      // The other distinct event may be delivered, but no event/subscription pair is replayed.
      const deliveries = await db.query(
        "SELECT outbox_event_id,count(*)::int n FROM push_deliveries WHERE subscription_id IN (SELECT id FROM push_subscriptions WHERE user_id=$1) GROUP BY outbox_event_id",
        [f.actor.userId],
      );
      expect(deliveries.rows.every((row) => row.n === 1)).toBe(true);
      expect(uncertain.mock.calls.length).toBeLessThanOrEqual(2);
      const ids = uncertain.mock.calls.map(
        (call) => (call as unknown as [unknown, { eventId: string }])[1].eventId,
      );
      expect(new Set(ids).size).toBe(ids.length);
    });
    it("reclaims unattempted reservations but fences a durably marked dispatch", async () => {
      const f = await fixture(),
        subscriptionId = await subscribe(f);
      const event = (
        await db.query<{ id: string }>(
          "SELECT id FROM outbox_events WHERE aggregate_id=$1 AND event_type='push.task.assignment_cycle'",
          [f.task.id],
        )
      ).rows[0]!;
      await push.materializeDeliveries(event.id, f.actor.userId);
      const first = (await push.claimDeliveries("synthetic-first", 500, 90)).find(
        (row) => row.subscriptionId === subscriptionId,
      )!;
      expect(first).toBeDefined();
      await db.query(
        "UPDATE push_deliveries SET lease_expires_at=now()-interval '1 minute' WHERE id=$1",
        [first.deliveryId],
      );
      const second = (await push.claimDeliveries("synthetic-second", 500, 90)).find(
        (row) => row.deliveryId === first.deliveryId,
      )!;
      expect(second).toBeDefined();
      expect(await push.markGuardedDispatchStarted(second, "synthetic-second")).toBe(true);
      await db.query(
        "UPDATE push_deliveries SET lease_expires_at=now()-interval '1 minute' WHERE id=$1",
        [second.deliveryId],
      );
      expect(
        (await push.claimDeliveries("synthetic-third", 500, 90)).some(
          (row) => row.deliveryId === second.deliveryId,
        ),
      ).toBe(false);
    });
  },
);
