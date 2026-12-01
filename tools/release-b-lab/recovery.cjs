"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const { randomUUID } = require("node:crypto"),
  { spawnSync } = require("node:child_process");
const { createRequire } = require("node:module");
const api = createRequire(path.resolve(__dirname, "../../apps/api/package.json"));
const { Pool } = api("pg"),
  sdk = api("@aws-sdk/client-s3");
const { objectsClient } = require("../recovery-v23/s3.cjs"),
  C = require("../recovery-v23/catalog.cjs");
const {
  BUCKET,
  storageSql,
  planStorage,
  verifyArchivedPlan,
} = require("../recovery-v23/photo-storage.cjs");
const { canonical } = require("../recovery-v23/checkpoint.cjs");
const { ConfigService } = api("@nestjs/config");
const { DatabaseService } = api("./dist/database/database.service");
const { CommunicationMediaService } = api("./dist/communications/communication-media.service");
const { SupabaseObjectStorageAdapter } = api("./dist/attachments/supabase-object-storage.adapter");
const { verifySchemaMigrationV23 } = api("./dist/database/schema-v23");
const { verifySchemaMigrationV22 } = api("./dist/database/schema-v22");
const credentials = {
  accessKeyId: process.env.BH_LAB_S3_ID,
  secretAccessKey: process.env.BH_LAB_S3_KEY,
};
const compose = path.join(__dirname, "compose.yaml");
const sourceName = "release_b_test",
  restored = "release_b_restore_test_" + randomUUID().replaceAll("-", "");
function db(port, database) {
  assert.ok([59114, 59115].includes(port));
  return new Pool({
    host: "127.0.0.1",
    user: "postgres",
    password: process.env.BH_LAB_PG,
    port,
    database,
  });
}
function pgtool(service, args, bytes) {
  assert.ok(["source-db", "restore-db"].includes(service), "local PG service");
  const p = spawnSync("docker", ["compose", "-f", compose, "exec", "-T", service, ...args], {
    input: bytes,
    maxBuffer: 96 * 1024 * 1024,
  });
  if (p.status !== 0) throw Error("LAB_PG_TOOL_" + args[0]);
  return p.stdout;
}
const config = (port) => ({
  endpoint: "http://127.0.0.1:" + port,
  region: "us-east-1",
  credentials,
  isolatedHost: port === 59110 ? "release-b-source" : "release-b-restore",
});
async function snapshot(client) {
  await client.query("SET LOCAL TIME ZONE 'UTC'");
  await verifySchemaMigrationV22(client, true);
  await verifySchemaMigrationV23(client, true);
  const relations = (await client.query(C.tablelist)).rows;
  assert.equal(relations.filter((r) => r.schema === "public" && r.rls).length, 28);
  const schema = (await client.query("SELECT origin FROM schema_initialization")).rows;
  const ledger = (
    await client.query("SELECT version FROM schema_migrations ORDER BY version")
  ).rows.map((row) => row.version);
  assert.deepEqual(
    ledger,
    Array.from({ length: 23 }, (_, i) => i + 1),
  );
  const rows = (await client.query(C.rowSQL(relations))).rows;
  const sequences = (await client.query(C.seqSQL((await client.query(C.seqList)).rows))).rows;
  const structure = (
    await client.query(
      require("node:fs").readFileSync(
        path.join(__dirname, "../recovery-v23/structure.sql"),
        "utf8",
      ),
    )
  ).rows;
  return { ledger, schema, rows, sequences, structure };
}
async function plan(client, s3, port) {
  const c = new sdk.S3Client({ ...config(port), forcePathStyle: true });
  try {
    const v = await c.send(new sdk.GetBucketVersioningCommand({ Bucket: BUCKET }));
    assert.equal(v.Status, undefined);
    try {
      await c.send(new sdk.GetBucketPolicyCommand({ Bucket: BUCKET }));
      throw Error("PUBLIC_POLICY");
    } catch (e) {
      if (e.name !== "NoSuchBucketPolicy") throw e;
    }
    const multi = await c.send(new sdk.ListMultipartUploadsCommand({ Bucket: BUCKET }));
    assert.ok(!multi.Uploads?.length);
    const objects = [];
    for (const item of await s3.list()) {
      const h = await c.send(new sdk.HeadObjectCommand({ Bucket: BUCKET, Key: item.key }));
      assert.equal(h.ContentLength, item.bytes);
      objects.push({
        bucket: BUCKET,
        key: item.key,
        etag: h.ETag,
        version: null,
        size: item.bytes,
        mime: h.ContentType,
      });
    }
    const photos = (await client.query(storageSql.photos)).rows,
      general = (await client.query(storageSql.general)).rows;
    return planStorage(
      {
        general,
        photos,
        objects,
        buckets: [
          { id: BUCKET, name: BUCKET, public: false, kind: "MINIO_LAB", versioning: "DISABLED" },
        ],
        unfinished: [{ multipart: multi.Uploads?.length ?? 0 }],
      },
      true,
    );
  } finally {
    c.destroy();
  }
}
async function recoveredAccess(database) {
  const conf = new ConfigService({
    DATA_STORE: "postgres",
    DATABASE_URL: "postgres://postgres:" + process.env.BH_LAB_PG + "@127.0.0.1:59115/" + database,
    API_SCHEMA_POLICY: "verify",
  });
  const service = new DatabaseService(conf);
  const s3 = new sdk.S3Client({ ...config(59113), forcePathStyle: true });
  try {
    await service.onModuleInit();
    const adapter = new SupabaseObjectStorageAdapter(
      {
        SUPABASE_STORAGE_S3_ENDPOINT: "http://127.0.0.1:59113/storage/v1/s3",
        SUPABASE_STORAGE_S3_REGION: "us-east-1",
        SUPABASE_STORAGE_S3_ACCESS_KEY_ID: credentials.accessKeyId,
        SUPABASE_STORAGE_S3_SECRET_ACCESS_KEY: credentials.secretAccessKey,
      },
      { allowInsecureLocalhost: true, client: s3 },
    );
    const media = new CommunicationMediaService(service, { enabled: true, storage: adapter });
    const rows = (
      await service.query(
        "SELECT id,conversation_id,sha256 FROM communication_media WHERE message_id IS NOT NULL AND kind='PDF'",
      )
    ).rows;
    assert.ok(rows.length);
    for (const row of rows) {
      const member = (
        await service.query(
          "SELECT user_id FROM communication_participants WHERE conversation_id=$1 LIMIT 1",
          [row.conversation_id],
        )
      ).rows[0].user_id;
      const outsider = (
        await service.query(
          "SELECT u.id FROM users u WHERE u.active AND NOT EXISTS(SELECT FROM communication_participants p WHERE p.user_id=u.id AND p.conversation_id=$1) LIMIT 1",
          [row.conversation_id],
        )
      ).rows[0];

      if (outsider)
        await assert.rejects(
          () => media.download(outsider.id, row.conversation_id, row.id, false),
          (e) => e.getStatus?.() === 404,
        );
      const signed = await media.download(member, row.conversation_id, row.id, false);
      const got = await fetch(signed.url, { redirect: "error" });
      assert.equal(got.status, 200);
      assert.equal(
        require("node:crypto")
          .createHash("sha256")
          .update(Buffer.from(await got.arrayBuffer()))
          .digest("hex"),
        row.sha256,
      );
    }
    return rows.length;
  } finally {
    await service.onApplicationShutdown();
    s3.destroy();
  }
}
async function main() {
  const src = db(59114, sourceName),
    targetAdmin = db(59115, sourceName),
    to = db(59115, restored);
  const fromStore = objectsClient(sdk, config(59110)),
    toStore = objectsClient(sdk, config(59113));
  let session, fence, reader;
  try {
    for (const pool of [src, targetAdmin])
      assert.equal(
        (await pool.query("SELECT current_setting('bh103.disposable_cluster',true) v")).rows[0].v,
        "on",
      );
    const open = (
      await src.query(
        "SELECT count(*)::int n FROM communication_media WHERE last_put_at+interval '610 seconds'>clock_timestamp()",
      )
    ).rows[0].n;
    assert.equal(open, 0, "PUT_DRAIN_REQUIRED");
    fence = await src.connect();
    await fence.query("BEGIN");
    await fence.query("SET LOCAL lock_timeout='3s'");
    const tables = (await fence.query(C.tablelist)).rows;
    assert.ok(tables.every((r) => r.schema === "public" && /^[a-z_]+$/.test(r.name)));
    await fence.query(
      "LOCK TABLE " + tables.map((t) => "public." + t.name).join(",") + " IN SHARE MODE",
    );
    session = await src.connect();
    await session.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const checkpoint = await snapshot(session),
      planA = await plan(session, fromStore, 59110);
    const { snapshot_id: sid } = (await session.query("SELECT pg_export_snapshot() AS snapshot_id"))
      .rows[0];
    assert.match(sid, /^[0-9A-F-]+$/i);
    const archive = pgtool("source-db", [
      "pg_dump",
      "-U",
      "postgres",
      "-d",
      sourceName,
      "--format=custom",
      "--snapshot=" + sid,
    ]);
    const binaries = new Map(),
      manifest = await fromStore.capture(planA, async (item, bytes) =>
        binaries.set(item.file, Buffer.from(bytes)),
      );
    verifyArchivedPlan(planA, manifest);
    await session.query("COMMIT");
    session.release();
    session = undefined;
    await fence.query("ROLLBACK");
    fence.release();
    fence = undefined;
    await targetAdmin.query('CREATE DATABASE "' + restored + '"');
    pgtool(
      "restore-db",
      ["pg_restore", "-U", "postgres", "-d", restored, "--exit-on-error", "--single-transaction"],
      archive,
    );
    reader = await to.connect();
    await reader.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    assert.equal(canonical(await snapshot(reader)), canonical(checkpoint), "SQL_RESTORE_PARITY");
    let existing = false;
    try {
      await toStore.createPrivate();
    } catch (e) {
      if (e.message !== "RESTORE_BUCKET_EXISTS") throw e;
      existing = true;
    }
    if (!existing) {
      for (const item of manifest) await toStore.put(item, binaries.get(item.file));
    }
    const proof = await toStore.readback(manifest);
    verifyArchivedPlan(await plan(reader, toStore, 59113), manifest);
    await reader.query("COMMIT");
    reader.release();
    reader = undefined;
    const authorized = await recoveredAccess(restored);
    console.log(
      JSON.stringify({
        result: "PASS",
        tables: checkpoint.rows.length,
        ledger: checkpoint.ledger.length,
        authorizedOriginals: authorized,
        ...proof,
      }),
    );
  } finally {
    for (const c of [session, reader, fence])
      if (c) {
        await c.query("ROLLBACK").catch(() => {});
        c.release();
      }
    fromStore.destroy();
    toStore.destroy();
    await Promise.all([src.end(), targetAdmin.end(), to.end()]);
  }
}
main().catch((e) => {
  console.error("LOCAL_RECOVERY_FAILED", String(e.message).split("\n")[0].slice(0, 140));
  process.exitCode = 1;
});
