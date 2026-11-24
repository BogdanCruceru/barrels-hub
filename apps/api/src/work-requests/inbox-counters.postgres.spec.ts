import type { AuthPrincipal, AttentionOverviewDto } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { inboxCounterFixture } from "../../test/inbox-counter-fixture";
import { seedLegacyLinkedApproval } from "../../test/legacy-linked-approval-fixture";
import { AdminTaskResponsibleDivisionRepository } from "./admin-task-responsible-division.repository";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { DatabaseService } from "../database/database.service";
import { AuditService, OutboxService } from "../audit/audit.service";
import { IdentityService } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { TaskManagementScopeAuthorization } from "../authorization/task-management-scope.authorization";
import { OrganizationService } from "../organization/organization.service";
import { WorkRequestsRepository } from "./work-requests.repository";
import { WorkRequestsService } from "./work-requests.service";
import { TaskAttentionService } from "./task-attention.service";
import { TaskConversationService } from "./task-conversation.service";
import { TaskJustificationsService } from "./task-justifications.service";
import { AttentionOverviewService } from "./attention-overview.service";

const harness = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_inbox", sourceConnectionString: process.env.BH103_TASK_READ_POSTGRES_URL });

function detailedBadge(result: AttentionOverviewDto): number {
  const tasks = new Set(result.taskActions.map(row => row.task.id));
  for (const entry of result.entries) if (entry.action && entry.taskId) tasks.add(entry.taskId);
  const unread = result.entries.filter(e => !e.read && e.taskId && !tasks.has(e.taskId)
    && (e.kind === "conversation" || e.assignmentType === "TASK_STARTED" || e.assignmentType === "TASK_ACKNOWLEDGED"));
  return result.actionCount + new Set(unread.map(e => e.taskId)).size;
}

describe.skipIf(!harness.target.allowed)("Inbox counter projections, real disposable PostgreSQL", () => {
  let created: CreatedPostgresTestDatabase, db: DatabaseService, requests: WorkRequestsService;
  let overview: AttentionOverviewService, chat: TaskConversationService, f: Awaited<ReturnType<typeof inboxCounterFixture>>;
  beforeAll(async () => {
    await harness.ensureDisposableClusterRoles();
    created = await harness.createDatabase("bh103_inbox_projection");
    const cfg = new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: created.connectionString, API_SCHEMA_POLICY: "apply", TASK_CONVERSATION_ENABLED: "true" });
    db = new DatabaseService(cfg);
    await db.onModuleInit();
    const repo = new WorkRequestsRepository(db), audit = new AuditService(db);
    const auth = new AuthorizationService(), scopes = new TaskManagementScopeAuthorization(auth);
    requests = new WorkRequestsService(audit, auth, new OrganizationService(), new OutboxService(db), repo, new IdentityService(cfg, db));
    chat = new TaskConversationService(db, repo, cfg);
    overview = new AttentionOverviewService(new TaskAttentionService(db, repo, scopes, requests), new TaskJustificationsService(db, repo, scopes, audit), requests, repo, db, chat);
    f = await inboxCounterFixture(db, repo);
  }, 60_000);
  afterAll(async () => { if (created) await harness.closeAndDrop(created, [db]); }, 60_000);

  async function parity(actor: AuthPrincipal) {
    const detail = await overview.overview(actor, true, true, true);
    expect((await overview.badge(actor)).signalCount).toBe(detailedBadge(detail));
    const manager = await requests.listManagerNotifications(actor);
    expect(new Set(manager.map(n => n.taskId)).size).toBe(manager.length);
    expect((await requests.getManagerNotificationSummary(actor)).unread).toBe(manager.filter(n => !n.read).length);
    const readable = await requests.listTasks(actor);
    const active = readable.filter(t => t.assigneeId === actor.userId && !["RESOLVED", "ADMIN_CLOSED"].includes(t.status));
    expect(await requests.getTaskSummary(actor)).toMatchObject({ active: active.length, singleActiveTaskId: active.length === 1 ? active[0]!.id : null });
    return detail;
  }
  it("matches all eleven roles, overlapping roles, empty location, reporter and membership without scope", async () => {
    for (const actor of Object.values(f.actors)) await parity(actor);
    const reporter = await parity(f.reporter);
    expect(reporter.entries.filter(e => e.kind === "decision" && !e.action && !e.read)).toHaveLength(4);
    expect(reporter.entries.some(e => e.kind === "conversation")).toBe(false);
    expect((await parity(f.actors["membership-only"]!)).tasks).toEqual([]);
    const inbox = await requests.listInbox(f.executive);
    expect(new Set(inbox.map(r => r.kind))).toEqual(new Set(["APPROVAL_REQUEST", "SUGGESTION", "PROBLEM_REPORT"]));
    expect(inbox.every(r => r.status === "SUBMITTED" || r.status === "AWAITING_TRIAGE")).toBe(true);
  });
  it("keeps SQL result rows bounded when 4,000 old notices are added to the same Tasks", async () => {
    async function sizes() {
      const reads = vi.spyOn(db, "query");
      try {
        await requests.getTaskSummary(f.executive);
        await requests.getManagerNotificationSummary(f.executive);
        await overview.badge(f.executive);
        return reads.mock.settledResults.map(response => {
          if (response.type !== "fulfilled") throw Error("Summary read did not complete");
          return response.value.rows.length;
        }).sort((a, b) => a - b);
      } finally { reads.mockRestore(); }
    }
    const before = await sizes();
    expect(before.length).toBeGreaterThan(2);
    await f.addHistory(4000);
    expect(await sizes()).toEqual(before);
    await parity(f.executive);
  });
  it("keeps a manager action after reading, suppresses an obsolete resolution and the user's own closure", async () => {
    const notices = await requests.listManagerNotifications(f.executive);
    for (const task of [f.tasks[0]!, f.tasks[4]!]) expect(notices.find(n => n.taskId === task.id)?.read).toBe(true);
    const blocked = notices.find(n => n.taskId === f.tasks[2]!.id)!;
    expect(blocked.read).toBe(false);
    await requests.markManagerNotificationRead(blocked.id, f.executive);
    expect((await parity(f.executive)).entries.find(e => e.id === blocked.id)).toMatchObject({ read: true, action: true });
  });
  it("counts two linked approvals on one Task as a single action even with unread communication", async () => {
    const repo = new WorkRequestsRepository(db), catalog = new AdminTaskResponsibleDivisionRepository(db, repo);
    const parent = f.tasks[0]!, input = { title: "Synthetic decision", description: "Local only",
      requestedDecision: "Synthetic permission", approvalAuthorityType: "EXECUTIVE", blocksCompletion: false };
    for (let i = 0; i < 2; i++) await seedLegacyLinkedApproval(repo, catalog, new AuditService(db), parent, f.staff, input);
    const detail = await parity(f.executive);
    expect(detail.entries.filter(e => e.kind === "decision" && e.taskId === parent.id && e.action)).toHaveLength(2);
    expect(detail.taskActions.some(state => state.task.id === parent.id)).toBe(false);
    expect((await parity(f.actors["membership-only"]!)).entries.some(e => e.taskId === parent.id)).toBe(false);
  });
  it("deduplicates unread communication and checks grants again after reassignment, scope, location and role revocation", async () => {
    const task = f.tasks[0]!;
    const before = await parity(f.staff);
    const own = before.entries.filter(e => e.taskId === task.id && e.kind === "conversation");
    expect(own).toHaveLength(1);
    await chat.markRead(own.map(e => e.id), f.staff);
    expect((await parity(f.staff)).entries.find(e => e.id === own[0]!.id)?.read).toBe(true);
    await db.query("UPDATE tasks SET assignee_id=$2 WHERE id=$1", [task.id, f.actors.unassigned!.userId]);
    expect((await parity(f.staff)).entries.some(e => e.taskId === task.id)).toBe(false);
    await db.query("UPDATE user_management_scopes SET active=false WHERE user_id=$1", [f.dm.userId]);
    expect((await parity(f.dm)).tasks).toHaveLength(0);
    await db.query("UPDATE users SET location_ids='[]'::jsonb WHERE id=$1", [f.executive.userId]);
    expect((await parity(f.executive)).tasks).toHaveLength(0);
    await db.query("UPDATE users SET roles='[\"STAFF\"]'::jsonb WHERE id=$1", [f.actors.LOCATION_MANAGER!.userId]);
    expect((await parity(f.actors.LOCATION_MANAGER!)).entries).toEqual([]);
  });
});
