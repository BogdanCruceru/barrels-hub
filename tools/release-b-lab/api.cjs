"use strict";
// Lab entry point only. Production keeps its existing S3 endpoint and TLS checks.
const { createRequire } = require("node:module");
const api = createRequire(require("node:path").resolve(__dirname, "../../apps/api/package.json"));
async function start() {
  const { Pool } = api("pg");
  const url = new URL(process.env.DATABASE_URL);
  if (
    process.env.NODE_ENV !== "development" ||
    url.hostname !== "source-db" ||
    url.pathname !== "/release_b_test" ||
    url.port !== "5432" ||
    url.search ||
    url.hash ||
    process.env.SUPABASE_STORAGE_S3_ENDPOINT !== "http://127.0.0.1:59110/storage/v1/s3"
  )
    throw Error("LAB_TARGET");
  const pool = new Pool({ connectionString: url.href });
  try {
    const marker = await pool.query(
      "SELECT current_setting('bh103.disposable_cluster',true) AS marker",
    );
    if (marker.rows[0].marker !== "on") throw Error("LAB_MARKER");
  } finally {
    await pool.end();
  }
  const sdk = api("@aws-sdk/client-s3");
  const adapter = api("./dist/attachments/supabase-object-storage.adapter.js");
  const config = {
    endpoint: "http://127.0.0.1:59110",
    region: "us-east-1",
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env.SUPABASE_STORAGE_S3_ACCESS_KEY_ID,
      secretAccessKey: process.env.SUPABASE_STORAGE_S3_SECRET_ACCESS_KEY,
    },
  };
  const s3 = new sdk.S3Client(config);
  let ready = false;
  for (let attempt = 0; attempt < 20 && !ready; attempt++) {
    try {
      await s3.send(new sdk.HeadBucketCommand({ Bucket: adapter.ATTACHMENTS_BUCKET }));
      ready = true;
    } catch (e) {
      if (e.$metadata?.httpStatusCode === 404) {
        await s3.send(new sdk.CreateBucketCommand({ Bucket: adapter.ATTACHMENTS_BUCKET }));
        ready = true;
      } else if (attempt === 19) throw e;
      else await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  api(
    "./dist/attachments/attachment-runtime.provider.js",
  ).defaultAttachmentRuntimeLoaders.createStorage = async (env) =>
    new adapter.SupabaseObjectStorageAdapter(env, { client: s3, allowInsecureLocalhost: true });
  api("./dist/main.js");
}
start().catch(() => {
  console.error("LOCAL_API_START_FAILED");
  process.exitCode = 1;
});
