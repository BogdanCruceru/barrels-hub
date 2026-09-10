import { HistoricalV16DatabaseService as DatabaseService } from "../../test/historical-v16-database";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { ConfigService } from "@nestjs/config";
import { afterEach, describe, expect, it } from "vitest";
import { PostgresTestHarness } from "../../test/postgres-test-harness";
import { seedScopeFixture, scopeIds as ids } from "../../test/management-scopes.fixture";
import { POSTGRES_SCHEMA_V16_LOCK_SQL, SCHEMA_MIGRATION_V16_SQL } from "./database.service";

interface Internals {
  runSchemaMigrationV16(): Promise<void>;
  applySchemaMigrationV16(executor: unknown): Promise<void>;
  verifySchemaMigrationV16(executor: unknown): Promise<void>;
}
const internal = (db: DatabaseService) => db as unknown as Internals;
const harness = new PostgresTestHarness({ allowRemote: false, prefixRoot: "bh103_v16",
  sourceConnectionString: process.env.BH103_V16_POSTGRES_URL });
const requestColumns = ["source_task_id", "approval_location_id", "approval_authority_type",
  "approval_division_id", "fulfillment_division_id", "blocks_completion", "approval_decided_by_id",
  "approval_decided_at", "approval_decision_reason", "supersedes_approval_id"];
const ledger = async (db: DatabaseService) =>
  (await db.query<{ version: number }>("SELECT version FROM schema_migrations ORDER BY version")).rows.map(r => r.version);
const expectedLedger = Array.from({ length: 16 }, (_, i) => i + 1);

async function fixture(engine: "pglite" | "postgres", version = 16) {
  if (engine === "postgres") await harness.ensureDisposableClusterRoles();
  const directory = engine === "pglite" ? mkdtempSync(join(tmpdir(), "barrels-v16-test-")) : undefined;
  const created = engine === "postgres" ? await harness.createDatabase("bh103_v16_schema") : undefined;
  const config = created ? { DATA_STORE: "postgres", DATABASE_URL: created.connectionString }
    : { DATA_STORE: "pglite", PGLITE_DATA_DIR: directory };
  const handles: DatabaseService[] = [];
  const make = () => {
    const db = new DatabaseService(new ConfigService(config));
    const shutdown = db.onApplicationShutdown.bind(db);
    let closed = false;
    db.onApplicationShutdown = async () => { if (!closed) { await shutdown(); closed = true; } };
    handles.push(db);
    return db;
  };
  const cleanup = async () => {
    if (created) await harness.closeAndDrop(created, handles);
    else {
      await Promise.all(handles.map(db => db.onApplicationShutdown()));
      if (directory) {
        const exact = resolve(directory);
        if (!exact.startsWith(resolve(tmpdir()) + sep + "barrels-v16-test-")) throw new Error("unsafe cleanup");
        rmSync(exact, { recursive: true, force: true });
      }
    }
  };
  const db = make();
  const migrate = internal(db).runSchemaMigrationV16.bind(db);
  if (version === 15) internal(db).runSchemaMigrationV16 = async () => undefined;
  try { await db.onModuleInit(); } catch (error) { await cleanup(); throw error; }
  finally { internal(db).runSchemaMigrationV16 = migrate; }
  return { db, make, cleanup };
}

async function request(db: DatabaseService, fields: Record<string, unknown> = {}) {
  const id = randomUUID();
  const names = Object.keys(fields);
  // Test-owned keys only; callers below never use external data.
  if (names.some(n => !requestColumns.includes(n))) throw new Error("invalid fixture column");
  await db.query(`INSERT INTO work_requests (id, reporter_id, idempotency_key, payload, created_at, updated_at
    ${names.map(n => `, ${n}`).join("")}) VALUES ($1::uuid,$2,$1::text,'{"kind":"APPROVAL_REQUEST","status":"SUBMITTED"}',
    '2026-01-01Z','2026-01-01Z' ${names.map((_, i) => `, $${i + 3}`).join("")})`,
    [id, ids.dm, ...Object.values(fields)]);
  return id;
}
async function parent(db: DatabaseService) {
  await seedScopeFixture(db);
  return (await db.query<{ id: string }>("SELECT id FROM tasks ORDER BY id LIMIT 1")).rows[0]!.id;
}
async function fingerprint(db: DatabaseService) {
  const result: Record<string, unknown> = {};
  for (const table of ["users", "locations", "divisions", "location_divisions", "user_location_divisions",
    "user_management_scopes", "tasks", "work_requests", "audit_events", "manager_notifications", "outbox_events"]) {
    const excluded = table === "work_requests" ? requestColumns : table === "tasks" ? ["fulfillment_approval_id"] : [];
    result[table] = (await db.query(`SELECT count(*)::int AS count,
      md5(COALESCE(jsonb_agg(to_jsonb(t) - $1::text[] ORDER BY id)::text, '[]')) AS hash FROM ${table} t`, [excluded])).rows;
  }
  return result;
}
async function security(db: DatabaseService) {
  return (await db.query(`SELECT c.relname, c.relrowsecurity, c.relacl::text,
    (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS policies
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname IN ('tasks','work_requests') ORDER BY c.relname`)).rows;
}

for (const engine of ["pglite", "postgres"] as const) {
  describe.skipIf(engine === "postgres" && !harness.target.allowed)(`v16 foundation ${engine}`, () => {
    let current: Awaited<ReturnType<typeof fixture>> | undefined;
    afterEach(async () => { await current?.cleanup(); current = undefined; }, 60_000);
    const start = async (version = 16) => { current = await fixture(engine, version); return current.db; };

    it("clean start has exact ledger, column types/defaults, validated FKs and indexes", async () => {
      const db = await start();
      expect(await ledger(db)).toEqual(expectedLedger);
      const columns = await db.query(`SELECT column_name, data_type, is_nullable, column_default
        FROM information_schema.columns WHERE table_schema='public' AND table_name='work_requests'
        AND column_name = ANY($1::text[]) ORDER BY column_name`, [requestColumns]);
      expect(columns.rows).toEqual(requestColumns.map(name => ({ column_name: name,
        data_type: name === "blocks_completion" ? "boolean" : name === "approval_decided_at" ? "timestamp with time zone"
          : ["approval_authority_type", "approval_decision_reason"].includes(name) ? "text" : "uuid",
        is_nullable: name === "blocks_completion" ? "NO" : "YES", column_default: name === "blocks_completion" ? "false" : null,
      })).sort((a,b) => a.column_name.localeCompare(b.column_name)));
      expect((await db.query(`SELECT data_type, is_nullable, column_default FROM information_schema.columns
        WHERE table_schema='public' AND table_name='tasks' AND column_name='fulfillment_approval_id'`)).rows)
        .toEqual([{ data_type: "uuid", is_nullable: "YES", column_default: null }]);
      const fks = (await db.query(`SELECT confdeltype, confmatchtype, convalidated FROM pg_constraint
        WHERE conname LIKE '%v16%fk'`)).rows;
      expect(fks).toHaveLength(11);
      expect(fks.every(f => f.confdeltype === "r" && f.confmatchtype === "s" && f.convalidated)).toBe(true);
      expect((await db.query("SELECT * FROM tasks")).rows).toEqual([]);
      expect((await db.query("SELECT * FROM work_requests")).rows).toEqual([]);
      await internal(db).runSchemaMigrationV16();
      expect(await ledger(db)).toEqual(expectedLedger);
    }, 60_000);

    it("v15 upgrade preserves fingerprints/counts, legacy approvals, zero backfill and security; restart is idempotent", async () => {
      const db = await start(15);
      await parent(db);
      for (const status of ["SUBMITTED", "IN_REVIEW", "APPROVED", "REJECTED"]) {
        const id = randomUUID();
        await db.query(`INSERT INTO work_requests (id,reporter_id,idempotency_key,payload,created_at,updated_at)
          VALUES ($1::uuid,$2,$1::text,$3::jsonb,now(),now())`, [id, ids.dm, JSON.stringify({kind:"APPROVAL_REQUEST",status})]);
      }
      const before = await fingerprint(db), acl = await security(db);
      expect(await ledger(db)).toEqual(expectedLedger.slice(0,15));
      await internal(db).runSchemaMigrationV16();
      expect(await fingerprint(db)).toEqual(before);
      expect(await security(db)).toEqual(acl);
      expect((await db.query(`SELECT count(*)::int AS count FROM work_requests WHERE blocks_completion
        OR ${requestColumns.filter(n => n !== "blocks_completion").map(n => `${n} IS NOT NULL`).join(" OR ")}`)).rows)
        .toEqual([{count:0}]);
      expect((await db.query("SELECT count(*)::int AS count FROM tasks WHERE fulfillment_approval_id IS NOT NULL")).rows).toEqual([{count:0}]);
      const marker = (await db.query("SELECT * FROM schema_migrations WHERE version=16")).rows;
      await db.onApplicationShutdown();
      const restarted = current!.make();
      await restarted.onModuleInit();
      expect(await ledger(restarted)).toEqual(expectedLedger);
      expect(await fingerprint(restarted)).toEqual(before);
      expect((await restarted.query("SELECT * FROM schema_migrations WHERE version=16")).rows).toEqual(marker);
      if (engine === "postgres") {
        expect(acl.every(r => r.relrowsecurity === true && r.policies === 0)).toBe(true);
        for (const role of ["anon", "authenticated"]) {
          const exists = (await restarted.query("SELECT rolname FROM pg_roles WHERE rolname=$1", [role])).rows.length;
          expect(exists).toBe(1);
          for (const table of ["tasks", "work_requests"]) {
            expect((await restarted.query(`SELECT has_table_privilege($1,$2,'SELECT,INSERT,UPDATE,DELETE') AS access,
              has_any_column_privilege($1,$2,'SELECT,INSERT,UPDATE') AS column_access`, [role, table])).rows)
              .toEqual([{access:false,column_access:false}]);
          }
        }
      }
    }, 60_000);

    it("enforces all single FKs, parent same-location, approval/fulfillment mapping and permits inactive catalog", async () => {
      const db = await start(), task = await parent(db);
      const linked = { source_task_id: task, approval_location_id: ids.location };
      for (const fields of [
        {source_task_id:randomUUID(),approval_location_id:ids.location},
        {source_task_id:task,approval_location_id:randomUUID()},
        {source_task_id:task,approval_location_id:ids.otherLocation},
        {...linked,approval_authority_type:"DIVISION",approval_division_id:randomUUID()},
        {...linked,approval_authority_type:"DIVISION",approval_division_id:ids.otherDivision},
        {...linked,fulfillment_division_id:randomUUID()},
        {...linked,fulfillment_division_id:ids.otherDivision},
        {...linked,approval_decided_by_id:randomUUID(),approval_decided_at:"2026-01-01Z"},
        {...linked,supersedes_approval_id:randomUUID()},
      ]) await expect(request(db, fields)).rejects.toMatchObject({code:"23503"});
      await db.query("UPDATE location_divisions SET active=false WHERE id=$1", [ids.mapping]);
      await db.query("UPDATE divisions SET active=false WHERE id=$1", [ids.division]);
      await db.query("UPDATE locations SET active=false WHERE id=$1", [ids.location]);
      const approval = await request(db, {...linked, approval_authority_type:"DIVISION",
        approval_division_id:ids.division,fulfillment_division_id:ids.division});
      expect(approval).toBeTruthy();
      // PostgreSQL versions used by PGlite may report RESTRICT_VIOLATION (23001).
      await expect(db.query("DELETE FROM tasks WHERE id=$1", [task])).rejects.toMatchObject({code:expect.stringMatching(/^(23503|23001)$/)});
      await expect(db.query("DELETE FROM location_divisions WHERE id=$1", [ids.mapping])).rejects.toMatchObject({code:expect.stringMatching(/^(23503|23001)$/)});
    }, 60_000);

    it("enforces authority/null shapes, linked location, blocking and decision coherence without requiring runtime fields", async () => {
      const db = await start(), task = await parent(db);
      const linked = {source_task_id:task,approval_location_id:ids.location};
      for (const fields of [
        {source_task_id:task}, {blocks_completion:true},
        {...linked,approval_authority_type:"OTHER"},
        {...linked,approval_authority_type:"DIVISION"},
        {...linked,approval_authority_type:"EXECUTIVE",approval_division_id:ids.division},
        {...linked,approval_division_id:ids.division},
        {...linked,approval_decided_by_id:ids.dm},
        {...linked,approval_decided_at:"2026-01-01Z"},
      ]) await expect(request(db, fields)).rejects.toMatchObject({code:"23514"});
      for (const fields of [{}, linked, {...linked,blocks_completion:true},
        {...linked,approval_authority_type:"EXECUTIVE"},
        {...linked,approval_authority_type:"DIVISION",approval_division_id:ids.division},
        {...linked,approval_decided_by_id:ids.dm,approval_decided_at:"2026-01-01Z"},
      ]) expect(await request(db,fields)).toBeTruthy();
    }, 60_000);

    it("rejects self supersession and duplicate successors while retaining independent legacy rows", async () => {
      const db = await start(); await parent(db);
      const first = await request(db);
      await expect(db.query("UPDATE work_requests SET supersedes_approval_id=id WHERE id=$1", [first]))
        .rejects.toMatchObject({code:"23514"});
      expect(await request(db,{supersedes_approval_id:first})).toBeTruthy();
      await expect(request(db,{supersedes_approval_id:first})).rejects.toMatchObject({code:"23505"});
      expect(await request(db)).toBeTruthy();
      await expect(db.query("DELETE FROM work_requests WHERE id=$1", [first])).rejects.toMatchObject({code:expect.stringMatching(/^(23503|23001)$/)});
    }, 60_000);

    it("fulfillment is unique, equals source request, has valid FK and same approval location; legacy tasks stay valid", async () => {
      const db = await start(), task = await parent(db);
      const approval = await request(db,{source_task_id:task,approval_location_id:ids.location});
      const other = await request(db);
      const child = async (source: string, fulfillment: string | null, location = ids.location) => {
        const id = randomUUID();
        await db.query(`INSERT INTO tasks(id,source_request_id,assignee_id,location_id,payload,created_at,updated_at,fulfillment_approval_id)
          VALUES ($1,$2,$3,$4,'{}',now(),now(),$5)`, [id,source,ids.dm,location,fulfillment]);
        return id;
      };
      await expect(child(other,approval)).rejects.toMatchObject({code:"23514"});
      await expect(child(approval,approval,ids.otherLocation)).rejects.toMatchObject({code:"23503"});
      await expect(child(other,other)).rejects.toMatchObject({code:"23503"});
      const missing = randomUUID();
      await expect(child(missing,missing)).rejects.toMatchObject({code:"23503"});
      expect(await child(approval,approval)).toBeTruthy();
      await expect(child(approval,approval)).rejects.toMatchObject({code:"23505"});
      expect(await child(other,null)).toBeTruthy();
      expect(await child(other,null)).toBeTruthy();
      await expect(db.query("DELETE FROM work_requests WHERE id=$1", [approval])).rejects.toMatchObject({code:"23503"});
    }, 60_000);

    it("rolls back all DDL and ledger on verification failure and can retry", async () => {
      const db = await start(15);
      const verify = internal(db).verifySchemaMigrationV16.bind(db);
      internal(db).verifySchemaMigrationV16 = async () => { throw new Error("controlled v16 failure"); };
      await expect(internal(db).runSchemaMigrationV16()).rejects.toThrow("controlled v16 failure");
      expect(await ledger(db)).toEqual(expectedLedger.slice(0,15));
      expect((await db.query(`SELECT column_name FROM information_schema.columns WHERE table_name='work_requests'
        AND column_name='source_task_id'`)).rows).toEqual([]);
      internal(db).verifySchemaMigrationV16 = verify;
      await internal(db).runSchemaMigrationV16();
      expect(await ledger(db)).toEqual(expectedLedger);
    }, 60_000);

    it("detects schema drift instead of silently repairing a marked migration", async () => {
      const db = await start();
      await db.query("DROP INDEX work_requests_v16_blocking_idx");
      await expect(internal(db).runSchemaMigrationV16()).rejects.toThrow("v16 invariant");
    }, 60_000);

    it("serializes concurrent v15 upgrades with one ledger marker", async () => {
      let db = await start(15);
      await parent(db);
      const before = await fingerprint(db);
      if (engine === "postgres") {
        await db.onApplicationShutdown();
        db = current!.make();
        const second = current!.make();
        await Promise.all([db.onModuleInit(), second.onModuleInit()]);
      } else await Promise.all([internal(db).runSchemaMigrationV16(), internal(db).runSchemaMigrationV16()]);
      expect(await ledger(db)).toEqual(expectedLedger);
      expect(await fingerprint(db)).toEqual(before);
    }, 60_000);
  });
}

describe("v16 dormant declaration", () => {
  it("has a dedicated migration lock, no backfill/destructive DDL/policies or lifecycle operations", () => {
    expect(POSTGRES_SCHEMA_V16_LOCK_SQL).toContain("barrels-hub-schema-v16");
    expect(SCHEMA_MIGRATION_V16_SQL).not.toMatch(/\b(INSERT|UPDATE|DELETE FROM|DROP|TRUNCATE|CREATE POLICY|CREATE TABLE)\b/i);
    expect(SCHEMA_MIGRATION_V16_SQL).not.toContain("active");
    expect(SCHEMA_MIGRATION_V16_SQL).not.toContain("payload");
  });
});
