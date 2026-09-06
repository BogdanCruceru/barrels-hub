import { randomUUID } from "node:crypto";
import { requestReportExportQuerySchema } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import type { QueryResultRow } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  PostgresTestHarness,
  type CreatedPostgresTestDatabase,
} from "../../test/postgres-test-harness";
import { DatabaseService } from "../database/database.service";
import { RequestReportingRepository } from "./request-reporting.repository";
import { normalizeRequestFilters } from "./request-reporting.service";

const harness = new PostgresTestHarness({
  allowRemote: false,
  prefixRoot: "bh103_rreport",
  sourceConnectionString: process.env.BH103_REQUEST_REPORT_POSTGRES_URL,
});
describe.skipIf(!harness.target.allowed)(
  "Request Reporting — real disposable PostgreSQL v16",
  () => {
    let created: CreatedPostgresTestDatabase;
    let db: DatabaseService;
    let repo: RequestReportingRepository;
    const loc = randomUUID(),
      foreign = randomUUID(),
      div = randomUUID(),
      reporter = randomUUID(),
      outsider = randomUUID(),
      parent = randomUUID();
    const ids: Record<string, string> = {};
    const moment = "2026-03-29T10:00:00.000Z";
    async function request(
      key: string,
      kind: string,
      status: string,
      payload: Record<string, unknown> = {},
      linked = false,
      location = loc,
    ) {
      const id = randomUUID();
      ids[key] = id;
      await db.query(
        `INSERT INTO work_requests (id,reporter_id,idempotency_key,payload,created_at,updated_at,source_task_id,approval_location_id,approval_authority_type,blocks_completion)
      VALUES ($1::uuid,$2,$1::text,$3::jsonb,$4,$4,$5,$6,$7,$8)`,
        [
          id,
          location === foreign ? outsider : reporter,
          JSON.stringify({
            id,
            code: key,
            kind,
            status,
            title: "Titlu istoric",
            description: "Descriere",
            locationId: location,
            requestedDecision: "Decizie",
            expectedBenefit: "Beneficiu",
            ...payload,
          }),
          moment,
          linked ? parent : null,
          linked ? location : null,
          linked ? "EXECUTIVE" : null,
          linked,
        ],
      );
      return id;
    }
    async function task(
      requestId: string,
      status = "ASSIGNED",
      managerDecision: string | null = null,
      fulfillment = false,
      id = randomUUID(),
      location = loc,
    ) {
      await db.query(
        `INSERT INTO tasks (id,source_request_id,assignee_id,location_id,payload,created_at,updated_at,responsible_division_id,fulfillment_approval_id)
      VALUES ($1,$2,$3,$4,$5::jsonb,$6,$6,$7,$8)`,
        [
          id,
          requestId,
          reporter,
          location,
          JSON.stringify({ code: `BT-${id}`, status, managerDecision }),
          moment,
          div,
          fulfillment ? requestId : null,
        ],
      );
      return id;
    }
    const find = (
      query: Record<string, unknown> = {},
      locations = [loc],
      page = 1,
      pageSize = 200,
    ) =>
      repo.findRequests({
        effectiveLocationIds: locations,
        filters: normalizeRequestFilters(requestReportExportQuerySchema.parse(query)),
        page,
        pageSize,
      });
    beforeAll(async () => {
      created = await harness.createDatabase("bh103_rreport_rows");
      db = new DatabaseService(
        new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: created.connectionString }),
      );
      await db.onModuleInit();
      repo = new RequestReportingRepository(db);
      for (const [id, code] of [
        [loc, "LOCAL"],
        [foreign, "FOREIGN"],
      ])
        await db.query("INSERT INTO locations (id,code,name) VALUES ($1,$2,$2)", [id, code]);
      await db.query(
        "INSERT INTO divisions (id,code,name) VALUES ($1,'HISTORIC','Divizie istorică')",
        [div],
      );
      for (const location of [loc, foreign])
        await db.query(
          "INSERT INTO location_divisions (id,location_id,division_id) VALUES ($1,$2,$3)",
          [randomUUID(), location, div],
        );
      for (const id of [reporter, outsider])
        await db.query(
          `INSERT INTO users (id,display_name,employee_code,secret_hash,roles,location_ids,active,created_at,updated_at) VALUES ($1::uuid,$2,$1::text,'synthetic:test','[]','[]',false,now(),now())`,
          [id, id === reporter ? "Reporter istoric" : "Reporter străin"],
        );
      const source = await request("PARENT_SOURCE", "PROBLEM_REPORT", "ASSIGNED");
      await task(source, "IN_PROGRESS", null, false, parent);
      await request("UNASSIGNED", "PROBLEM_REPORT", "NEW");
      const assigned = await request("ASSIGNED", "PROBLEM_REPORT", "ASSIGNED", {
        assignmentProposal: { status: "APPROVED" },
      });
      const assignedId = await task(assigned);
      await task(assigned); // source_request_id is not unique!
      await db.query(
        "UPDATE work_requests SET payload=payload || jsonb_build_object('assignedTaskId',$2::text) WHERE id=$1",
        [assigned, assignedId],
      );
      await request("WRONG_TASK", "PROBLEM_REPORT", "ASSIGNED", { assignedTaskId: parent });
      await request("MALFORMED_TASK", "PROBLEM_REPORT", "ASSIGNED", { assignedTaskId: "not-uuid" });
      await request("INDEPENDENT", "APPROVAL_REQUEST", "APPROVED", {
        decidedAt: moment,
        decidedById: reporter,
        decisionReason: "Do not trust",
      });
      await request("SUGGESTION", "SUGGESTION", "ACCEPTED");
      const a = await request("REJECTED_A", "APPROVAL_REQUEST", "REJECTED", {}, true);
      const b = await request(
        "SUBMITTED_B",
        "APPROVAL_REQUEST",
        "SUBMITTED",
        { locationId: foreign },
        true,
      );
      await db.query("UPDATE work_requests SET supersedes_approval_id=$2 WHERE id=$1", [b, a]);
      await db.query(
        "UPDATE work_requests SET approval_decided_by_id=$2,approval_decided_at=$3,approval_decision_reason='Motiv canonic',approval_authority_type='DIVISION',approval_division_id=$4 WHERE id=$1",
        [a, reporter, moment, div],
      );
      for (const [code, state, decision] of [
        ["NONE", null, null],
        ["NOT_CREATED", null, null],
        ["ACTIVE", "ASSIGNED", null],
        ["PROGRESS", "IN_PROGRESS", null],
        ["AWAITING", "RESOLVED", null],
        ["VERIFIED", "RESOLVED", "CLOSED"],
        ["ADMIN_CLOSED", "ADMIN_CLOSED", "CLOSED"],
      ] as const) {
        const id = await request(code, "APPROVAL_REQUEST", "APPROVED", {}, true);
        if (code !== "NONE")
          await db.query("UPDATE work_requests SET fulfillment_division_id=$2 WHERE id=$1", [
            id,
            div,
          ]);
        if (state) await task(id, state, decision, true);
      }
      await request("FOREIGN", "SUGGESTION", "SUBMITTED", {}, false, foreign);
      const foreignSource = await request(
        "FOREIGN_SOURCE",
        "PROBLEM_REPORT",
        "ASSIGNED",
        {},
        false,
        foreign,
      );
      const foreignParent = await task(
        foreignSource,
        "ASSIGNED",
        null,
        false,
        randomUUID(),
        foreign,
      );
      const foreignLinked = randomUUID();
      ids.FOREIGN_LINKED = foreignLinked;
      await db.query(
        `INSERT INTO work_requests (id,reporter_id,idempotency_key,payload,created_at,updated_at,source_task_id,approval_location_id,approval_authority_type)
      VALUES ($1::uuid,$2,$1::text,$3::jsonb,$4,$4,$5,$6,'EXECUTIVE')`,
        [
          foreignLinked,
          outsider,
          JSON.stringify({
            kind: "APPROVAL_REQUEST",
            code: "FOREIGN_LINKED",
            status: "SUBMITTED",
            locationId: loc,
          }),
          moment,
          foreignParent,
          foreign,
        ],
      );
      // v16 permits cross-parent supersedes FK; projection must still suppress foreign metadata.
      await db.query("UPDATE work_requests SET supersedes_approval_id=$2 WHERE id=$1", [
        foreignLinked,
        ids.INDEPENDENT,
      ]);
      for (const [key, date] of [
        ["DST_BEFORE", "2026-03-28T21:59:59.999Z"],
        ["DST_START", "2026-03-28T22:00:00.000Z"],
        ["DST_END", "2026-03-29T20:59:59.999Z"],
        ["DST_AFTER", "2026-03-29T21:00:00.000Z"],
        ["FALL_START", "2026-10-24T21:00:00.000Z"],
        ["FALL_END", "2026-10-25T21:59:59.999Z"],
        ["FALL_AFTER", "2026-10-25T22:00:00.000Z"],
      ]) {
        const id = await request(key!, "SUGGESTION", "NEW");
        await db.query("UPDATE work_requests SET created_at=$2,updated_at=$2 WHERE id=$1", [
          id,
          date,
        ]);
      }
      await db.query("UPDATE locations SET active=false WHERE id=$1", [loc]);
      await db.query("UPDATE divisions SET active=false WHERE id=$1", [div]);
      await db.query("UPDATE location_divisions SET active=false WHERE location_id=$1", [loc]);
    }, 60000);
    afterAll(async () => {
      if (created) await harness.closeAndDrop(created, [db]);
    });
    it("one row per request, historical inactive names, no raw/sensitive fields and no foreign joins", async () => {
      const result = await find();
      const rows = result.items;
      expect(new Set(rows.map((r) => r.id)).size).toBe(result.total);
      expect(rows.every((r) => r.locationId === loc)).toBe(true);
      expect(rows.some((r) => r.id === ids.FOREIGN_LINKED)).toBe(false);
      expect(rows.find((r) => r.id === ids.SUBMITTED_B)).toMatchObject({
        locationId: loc,
        locationCode: "LOCAL",
        sourceTaskId: parent,
      });
      expect(rows.find((r) => r.id === ids.INDEPENDENT)?.supersededByApprovalId).toBeNull();
      expect(JSON.stringify(rows)).not.toMatch(/secret_hash|employee_code|"payload"|"roles"/);
      expect(rows.find((r) => r.id === ids.ASSIGNED)).toMatchObject({
        assignedTaskResponsibleDivisionCode: "HISTORIC",
        assignedTaskAssigneeName: "Reporter istoric",
        assignmentProposalStatus: "APPROVED",
        assignedTaskCreatedAt: moment,
      });
      for (const key of ["UNASSIGNED", "WRONG_TASK", "MALFORMED_TASK"])
        expect(rows.find((r) => r.id === ids[key])).toMatchObject({
          assignedTaskId: null,
          assignedTaskResponsibleDivisionId: null,
        });
    });
    it("independent/suggestion decisions never fabricated; linked decisions canonical and revisions retained", async () => {
      const { items } = await find();
      const by = (key: string) => items.find((r) => r.id === ids[key]);
      expect(by("INDEPENDENT")).toMatchObject({
        linked: false,
        decision: "APPROVED",
        decisionActorId: null,
        decisionAt: null,
        decisionReason: null,
        fulfillmentState: null,
      });
      expect(by("SUGGESTION")).toMatchObject({
        expectedBenefit: "Beneficiu",
        decision: "ACCEPTED",
        decisionAt: null,
      });
      expect(by("REJECTED_A")).toMatchObject({
        status: "REJECTED",
        isSuperseded: true,
        supersededByApprovalId: ids.SUBMITTED_B,
        decisionActorId: reporter,
        decisionActorName: "Reporter istoric",
        decisionAt: moment,
        decisionReason: "Motiv canonic",
        approvalDivisionId: div,
      });
      expect(by("SUBMITTED_B")).toMatchObject({
        status: "SUBMITTED",
        supersedesApprovalId: ids.REJECTED_A,
        supersedesApprovalCode: "REJECTED_A",
        isSuperseded: false,
      });
    });
    it.each([
      ["NONE", "NONE"],
      ["NOT_CREATED", "NOT_CREATED"],
      ["ACTIVE", "IN_PROGRESS"],
      ["PROGRESS", "IN_PROGRESS"],
      ["AWAITING", "AWAITING_VERIFICATION"],
      ["VERIFIED", "VERIFIED_COMPLETE"],
      ["ADMIN_CLOSED", "ADMIN_CLOSED"],
    ])("fulfillment %s is %s without changing approval status", async (code, state) => {
      const result = await find({
        requestType: "APPROVAL_REQUEST",
        approvalLinkage: "LINKED",
        fulfillmentState: state,
      });
      expect(result.items.find((r) => r.id === ids[code])).toMatchObject({
        status: "APPROVED",
        fulfillmentState: state,
      });
      expect(result.items.every((r) => r.fulfillmentState === state)).toBe(true);
    });
    it("intersects every advanced field using canonical location and exact parent code", async () => {
      const query = {
        createdFrom: "2026-03-29",
        createdTo: "2026-03-29",
        requestType: "APPROVAL_REQUEST",
        requestStatus: "REJECTED",
        reporterId: reporter,
        approvalLinkage: "LINKED",
        sourceTaskCode: `BT-${parent}`,
        approvalAuthorityType: "DIVISION",
        approvalDivisionId: div,
        fulfillmentState: "NONE",
      };
      expect((await find(query)).items.map((r) => r.id)).toEqual([ids.REJECTED_A]);
      expect((await find({ ...query, sourceTaskCode: "BT-" })).total).toBe(0);
      expect((await find({ ...query, sourceTaskCode: "ALL" })).total).toBe(0);
      expect(
        (await find({ requestType: "APPROVAL_REQUEST", approvalLinkage: "INDEPENDENT" })).items.map(
          (r) => r.id,
        ),
      ).toEqual([ids.INDEPENDENT]);
      expect(
        (
          await find({
            requestType: "APPROVAL_REQUEST",
            approvalLinkage: "LINKED",
            fulfillmentDivisionId: div,
            fulfillmentState: "VERIFIED_COMPLETE",
          })
        ).items.map((r) => r.id),
      ).toEqual([ids.VERIFIED]);
    });
    it("scopes reporters and supports multiple/no effective locations", async () => {
      expect(await repo.listReporters([loc])).toEqual([
        { id: reporter, displayName: "Reporter istoric" },
      ]);
      expect(await repo.listReporters([])).toEqual([]);
      expect((await find({}, [])).total).toBe(0);
      expect((await find({}, [loc, foreign])).total).toBe((await find()).total + 3);
      expect(await repo.listReporters([loc, foreign])).toHaveLength(2);
    });
    it("inclusive calendar end is DST-safe for 23h and 25h days", async () => {
      const spring = (await find({ createdFrom: "2026-03-29", createdTo: "2026-03-29" })).items.map(
        (r) => r.code,
      );
      expect(spring).toContain("DST_START");
      expect(spring).toContain("DST_END");
      expect(spring).not.toContain("DST_BEFORE");
      expect(spring).not.toContain("DST_AFTER");
      expect(
        (await find({ createdFrom: "2026-10-25", createdTo: "2026-10-25" })).items
          .map((r) => r.code)
          .sort(),
      ).toEqual(["FALL_END", "FALL_START"]);
    });
    it("stable pagination and read-only repeatable snapshot; export uses same result", async () => {
      const all = await find();
      const first = await find({}, [loc], 1, 5);
      const second = await find({}, [loc], 2, 5);
      expect([...first.items, ...second.items]).toEqual(all.items.slice(0, 10));
      expect(first.total).toBe(all.total);
      const sameTime = all.items.filter((r) => r.createdAt === moment).map((r) => r.id);
      expect(sameTime).toEqual([...sameTime].sort().reverse());
      const spy = vi.spyOn(db, "transaction");
      const exported = await repo.findRequests({
        effectiveLocationIds: [loc],
        filters: normalizeRequestFilters(requestReportExportQuerySchema.parse({})),
        maxRows: 10000,
      });
      expect(exported).toEqual(all);
      expect(spy).toHaveBeenCalledTimes(1);
      spy.mockRestore();
      const tooLarge = await repo.findRequests({
        effectiveLocationIds: [loc],
        filters: normalizeRequestFilters(requestReportExportQuerySchema.parse({})),
        maxRows: 1,
      });
      expect(tooLarge).toEqual({ total: all.total, items: [] });
    });
    it("count and rows retain the same read-only snapshot despite a committed update between them", async () => {
      const original = db.transaction.bind(db);
      let queries = 0;
      const spy = vi.spyOn(db, "transaction").mockImplementation((work) =>
        original(async (tx) =>
          work({
            query: async <Row extends QueryResultRow>(sql: string, values?: readonly unknown[]) => {
              queries += 1;
              const result = await tx.query<Row>(sql, values);
              if (sql.includes("SELECT count(*) AS total")) {
                const settings = await tx.query<{ isolation: string; readonly: string }>(
                  "SELECT current_setting('transaction_isolation') AS isolation, current_setting('transaction_read_only') AS readonly",
                );
                expect(settings.rows[0]).toEqual({ isolation: "repeatable read", readonly: "on" });
                await db.query(
                  "UPDATE work_requests SET payload=jsonb_set(payload,'{status}','\"CANCELLED\"'::jsonb) WHERE id=$1",
                  [ids.SUGGESTION],
                );
              }
              return result;
            },
          }),
        ),
      );
      try {
        const result = await find({ requestType: "SUGGESTION", requestStatus: "ACCEPTED" });
        expect(result.total).toBe(1);
        expect(result.items).toHaveLength(1);
        expect(result.items[0]?.status).toBe("ACCEPTED");
        expect(queries).toBe(3); // SET + count + page, independent of row count; no N+1.
      } finally {
        spy.mockRestore();
        await db.query(
          "UPDATE work_requests SET payload=jsonb_set(payload,'{status}','\"ACCEPTED\"'::jsonb) WHERE id=$1",
          [ids.SUGGESTION],
        );
      }
    });
  },
);
