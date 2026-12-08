import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { holdLegacyV24Fence, reconcileLegacyV24, type LegacyV24Fence } from "./devtest-v24-fence";
import type { SchemaExecutor } from "./schema-contract";

const sourceConnectionString = process.env.BH103_UX_V25_POSTGRES_URL;
const harness = new PostgresTestHarness({ prefixRoot: "bh103_fence", allowRemote: false, sourceConnectionString });
const authRowId = "00000000-0000-4000-8000-000000000176";
let fixture: CreatedPostgresTestDatabase;
let operator: Client;
let observer: Client;
let independentWriter: Client;
let fence: LegacyV24Fence | undefined;

function executor(client: Client, fault?: (sql: string) => void): SchemaExecutor {
  return {
    query: (sql, values) => client.query(sql, values ? [...values] : undefined),
    async exec(sql) {
      await client.query(sql);
      fault?.(sql);
    },
  };
}

async function shape(client: Client) {
  return (await client.query(`
    SELECT
      (SELECT array_agg(version ORDER BY version) FROM public.schema_migrations) AS ledger,
      (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid='public.attachments'::regclass) AS rls,
      (SELECT count(*)::int FROM pg_constraint WHERE conrelid='public.attachments'::regclass AND contype='f') AS fks,
      (SELECT array_agg(indexdef ORDER BY indexname) FROM pg_indexes WHERE schemaname='public' AND tablename='attachments') AS indexes,
      (SELECT relacl::text FROM pg_class WHERE oid='public.attachments'::regclass) AS acl,
      (SELECT count(*)::int FROM pg_attribute WHERE attrelid='public.attachments'::regclass AND attname='pdf_filename' AND NOT attisdropped) AS pdf_columns,
      (SELECT md5(string_agg((to_jsonb(a)-'pdf_filename')::text,'' ORDER BY a.id)) FROM public.attachments a) AS historical_photos
  `)).rows[0];
}

async function seedHistoricPhoto() {
  const who = randomUUID(), location = randomUUID(), request = randomUUID(), id = randomUUID();
  await observer.query("INSERT INTO locations(id, code, name) VALUES($1,'FENCE','Fixture')", [location]);
  await observer.query(`INSERT INTO users(id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at)
    VALUES($1,'Fixture','FENCE','synthetic',true,'["STAFF"]'::jsonb,$2,now(),now())`, [who, JSON.stringify([location])]);
  await observer.query(`INSERT INTO work_requests(id,reporter_id,idempotency_key,payload,created_at,updated_at)
    VALUES($1,$2,$3,$4,now(),now())`, [request, who, randomUUID(), { id: request, locationId: location, reporterId: who }]);
  await observer.query(`INSERT INTO attachments(id,work_request_id,attachment_role,uploaded_by_user_id,status,
    idempotency_key,declared_mime_type,declared_size_bytes,size_bytes,detected_mime_type,normalized_mime_type,
    normalized_size_bytes,width,height,sha256,staging_object_key,object_key,available_at,created_at,updated_at)
    VALUES($1,$2,'REPORT',$3,'AVAILABLE',$4,'image/jpeg',700,700,'image/jpeg','image/jpeg',
      600,60,40,repeat('a',64),$5,$6,now(),now(),now())`,
    [id, request, who, randomUUID(), "quarantine/"+id+"/raw", "objects/"+id+"/attempt-1/image.jpg"]);
  await observer.query("INSERT INTO storage.buckets(id,public) VALUES('barrels-hub-attachments',false) ON CONFLICT DO NOTHING");
  await observer.query(`INSERT INTO storage.objects(id,bucket_id,name,metadata) VALUES($1,'barrels-hub-attachments',$2,'{"size":600}')`,
    [id, "objects/"+id+"/attempt-1/image.jpg"]);
}

describe.skipIf(!sourceConnectionString)("protected LEGACY v24 migration on synthetic PostgreSQL", () => {
  beforeEach(async () => {
    if (!harness.target.allowed) throw Error("DISPOSABLE_DATABASE_REQUIRED");
    fixture = await harness.createDatabase("bh103_fence_v24");
    const open = async () => {
      const connection = new Client({ connectionString: fixture.connectionString });
      await connection.connect();
      return connection;
    };
    operator = await open();
    observer = await open();
    independentWriter = await open();
    expect((await observer.query("SELECT current_setting('bh103.disposable_cluster',true) AS local")).rows[0]?.local).toBe("on");
    await observer.query("INSERT INTO auth.users(id,label) VALUES($1,'Synthetic baseline')", [authRowId]);
    await seedHistoricPhoto();
  });

  afterEach(async () => {
    await fence?.abort().catch(() => undefined);
    fence = undefined;
    await Promise.all([operator?.end(), observer?.end(), independentWriter?.end()]);
    if (fixture) await harness.closeAndDrop(fixture, []);
  });

  it("exports a readable snapshot and preserves the same real lock set until one commit", async () => {
    const before = await shape(observer);
    expect(before.historical_photos).toMatch(/^[a-f0-9]{32}$/);
    fence = await holdLegacyV24Fence(executor(operator), fixture.databaseName);
    expect(fence.lockedRelations).toBeGreaterThan(28);
    await observer.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await observer.query("SET TRANSACTION SNAPSHOT '" + fence.snapshotId + "'");
    expect(await shape(observer)).toEqual(before);
    await observer.query("COMMIT");
    await independentWriter.query("SET lock_timeout='150ms'");
    for (const sql of [
      "UPDATE auth.users SET label='Concurrent synthetic write'",
      "UPDATE storage.objects SET version='concurrent'",
      "UPDATE public.attachments SET caption='concurrent'",
    ]) {
      await expect(independentWriter.query(sql)).rejects.toMatchObject({ code: "55P03" });
    }
    await fence.migrateAfterVerifiedCheckpoint();
    expect(await reconcileLegacyV24(executor(observer), fixture.databaseName)).toBe(24);
    expect(await shape(observer)).toEqual({ ...before, ledger: [...before.ledger, 24], pdf_columns: 1 });
  });

  it("rolls back transactional DDL when an injected failure occurs before COMMIT", async () => {
    const before = await shape(observer);
    let commits = 0;
    fence = await holdLegacyV24Fence(executor(operator, sql => {
      if (sql === "COMMIT") commits++;
      if (sql.includes("ALTER TABLE public.attachments")) throw new Error("Synthetic pre-COMMIT interruption");
    }), fixture.databaseName);
    await expect(fence.migrateAfterVerifiedCheckpoint()).rejects.toMatchObject({ code: "MIGRATION_FAILED_ROLLED_BACK" });
    expect(commits).toBe(0);
    expect(await reconcileLegacyV24(executor(observer), fixture.databaseName)).toBe(23);
    expect(await shape(observer)).toEqual(before);
  });

  it("reconciles one lost acknowledgement without issuing a second COMMIT", async () => {
    const before = await shape(observer);
    let commits = 0;
    fence = await holdLegacyV24Fence(executor(operator, sql => {
      if (sql === "COMMIT") {
        commits++;
        throw new Error("Synthetic loss after server commit");
      }
    }), fixture.databaseName);
    await expect(fence.migrateAfterVerifiedCheckpoint()).rejects.toMatchObject({ code: "COMMIT_OUTCOME_UNKNOWN" });
    expect(await reconcileLegacyV24(executor(observer), fixture.databaseName)).toBe(24);
    expect(await shape(observer)).toEqual({ ...before, ledger: [...before.ledger, 24], pdf_columns: 1 });
    expect(commits).toBe(1);
  });
});
