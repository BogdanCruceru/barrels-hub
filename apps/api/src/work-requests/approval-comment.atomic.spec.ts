import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WorkRequestDto } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import { describe, expect, it, vi } from "vitest";
import { AuditService } from "../audit/audit.service";
import { DatabaseService } from "../database/database.service";
import { WorkRequestsRepository } from "./work-requests.repository";
import { LinkedApprovalsService } from "./linked-approvals.service";

describe("approval decision transaction", () => {
  it("fails closed when a memory approval has no reliable requester identity", async () => {
    const repo = new WorkRequestsRepository();
    const now = new Date().toISOString();
    const request = { id: randomUUID(), reporterId: "invalid", kind: "APPROVAL_REQUEST", status: "IN_REVIEW", createdAt: now, updatedAt: now } as WorkRequestDto;
    await repo.save(request, randomUUID());
    await expect(repo.decideReview({ ...request, status: "APPROVED" }, now, undefined, randomUUID())).rejects.toMatchObject({ status: 403 });
    expect((await repo.findById(request.id))?.status).toBe("IN_REVIEW");
  });
  it("reads linked comments on the existing PGlite transaction, including concurrent calls and errors", async () => {
    const dir = mkdtempSync(join(tmpdir(), "approval-comment-read-"));
    const db = new DatabaseService(new ConfigService({ DATA_STORE: "pglite", PGLITE_DATA_DIR: dir, API_SCHEMA_POLICY: "apply" }));
    try {
      await db.onModuleInit();
      const actor = randomUUID(), taskId = randomUUID(), requestId = randomUUID(), locationId = randomUUID();
      const principal = { userId: actor, displayName: "Synthetic", roles: [], locationIds: [locationId] };
      const audit = new AuditService(db);
      await audit.record({ actorId: actor, action: "task.approval_approved", resourceId: taskId, resourceType: "task",
        metadata: { approvalRequestId: requestId, decisionComment: "Synthetic comment", decidedAt: new Date().toISOString() } });
      const repository = {
        withTaskForUpdate: (_id: string, fn: (task: unknown, tx: unknown) => Promise<unknown>) =>
          db.transaction(tx => fn({ id: taskId, assigneeId: actor, locationId }, tx)),
        listLinkedApprovals: async () => [{ id: requestId, reporter: { id: actor }, decidedById: actor }],
      } as unknown as WorkRequestsRepository;
      const service = new LinkedApprovalsService(repository, undefined as never, undefined as never, audit);
      const results = await Promise.all(Array.from({ length: 8 }, () => service.list(taskId, principal)));
      expect(results.every(items => items[0]?.decisionComment === "Synthetic comment")).toBe(true);
      const fail = vi.spyOn(audit, "approvalDecisionComment").mockRejectedValueOnce(new Error("synthetic read failure"));
      await expect(service.list(taskId, principal)).rejects.toThrow("synthetic read failure");
      fail.mockRestore();
      expect((await service.list(taskId, principal))[0]?.decisionComment).toBe("Synthetic comment");
    } finally {
      await db.onApplicationShutdown();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
  it("rolls back the request and audit together when a later operation fails", async () => {
    const dir = mkdtempSync(join(tmpdir(), "approval-atomic-"));
    const db = new DatabaseService(new ConfigService({ DATA_STORE: "pglite", PGLITE_DATA_DIR: dir, API_SCHEMA_POLICY: "apply" }));
    try {
      await db.onModuleInit();
      const user = randomUUID(), id = randomUUID(), at = "2026-01-01T00:00:00.000Z";
      await db.query(`INSERT INTO users (id,display_name,employee_code,secret_hash,roles,location_ids,created_at,updated_at)
        VALUES ($1,'Synthetic user','synthetic','test','[]'::jsonb,'[]'::jsonb,$2,$2)`, [user, at]);
      const request = { id, reporterId: user, kind: "APPROVAL_REQUEST", status: "IN_REVIEW", updatedAt: at } as WorkRequestDto;
      await db.query(`INSERT INTO work_requests(id,reporter_id,idempotency_key,payload,created_at,updated_at)
        VALUES($1,$2,'synthetic',$3::jsonb,$4,$4)`, [id,user,JSON.stringify(request),at]);
      const repo = new WorkRequestsRepository(db), audit = new AuditService(db);
      await expect(repo.decideReview({ ...request, status: "APPROVED", decisionComment: "Synthetic", updatedAt: "2026-01-02T00:00:00.000Z" }, at, async tx => {
        await audit.record({ actorId: user, action: "request.review_decided", resourceId: id, resourceType: "work_request" }, tx);
        throw new Error("synthetic outbox failure");
      }, randomUUID())).rejects.toThrow("synthetic outbox failure");
      const row = await db.query<{ payload: WorkRequestDto }>("SELECT payload FROM work_requests WHERE id=$1", [id]);
      expect(row.rows[0]?.payload.status).toBe("IN_REVIEW");
      expect(row.rows[0]?.payload.decisionComment).toBeUndefined();
      expect(await audit.list()).toHaveLength(0);
    } finally {
      await db.onApplicationShutdown();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
