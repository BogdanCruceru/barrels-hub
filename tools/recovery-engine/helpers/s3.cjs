"use strict";

const {
  BUCKET,
  LIMIT,
  verifyInventory,
  verifyBytes,
  etag,
  requireValue,
} = require("./photo-storage.cjs");
function objectsClient(sdk, config) {
  requireValue(config && Object.keys(config).every(key => ["side", "bucket", "credentials", "seed"].includes(key)), "PRIVATE_S3_TARGET");
  const { side, bucket, credentials, seed = false } = config;
  requireValue(typeof seed === "boolean", "PRIVATE_S3_TARGET");
  requireValue(
    side === "source" && /^lab-source-v2[23]$/.test(bucket) ||
      side === "restore" && !seed && /^lab-restore-[a-z][a-z0-9-]{2,29}$/.test(bucket),
    "PRIVATE_S3_TARGET",
  );
  requireValue(/^[a-f0-9]{48}$/.test(credentials?.accessKeyId) && /^[a-f0-9]{48}$/.test(credentials?.secretAccessKey), "LAB_S3_CREDENTIAL");
  const writable = side === "restore" || seed;
  const endpoint = "http://" + side + "-store:9000";
  return boundObjectsClient(sdk, { endpoint, region: "us-east-1", bucket, credentials, writable });
}

/** Release B's fixed hosted source. Only the disposable lab constructor allows writes. */
function devtestCheckpointObjects(sdk, { project, region, credentials }) {
  requireValue(project === "ogjorcenpvkrknjvarve" && region === "eu-west-1", "HOSTED_S3_BINDING");
  requireValue([credentials?.accessKeyId, credentials?.secretAccessKey].every(value =>
    typeof value === "string" && /^[!-~]{12,512}$/.test(value)), "S3_CREDENTIAL_REQUIRED");
  return boundObjectsClient(sdk, { endpoint: "https://" + project + ".storage.supabase.co/storage/v1/s3",
    region, bucket: BUCKET, credentials, writable: false, hosted: true });
}

function boundObjectsClient(sdk, { endpoint, region, bucket, credentials, writable, hosted = false }) {
  const uri = new URL(endpoint);
  const client = new sdk.S3Client({
    endpoint,
    region,
    credentials,
    forcePathStyle: true,
    maxAttempts: 1,
    followRegionRedirects: false,
  });
  const allow = new Set([
    "HeadBucketCommand",
    "ListObjectsV2Command",
    "HeadObjectCommand",
    "GetObjectCommand",
    "GetBucketVersioningCommand",
    "GetBucketPolicyCommand",
    "ListMultipartUploadsCommand",
  ]);
  if (writable) for (const name of ["CreateBucketCommand", "PutObjectCommand"]) allow.add(name);
  client.middlewareStack.add(
    (next, ctx) => async (args) => {
      const r = args.request;
      requireValue(
        allow.has(ctx.commandName) &&
          r.hostname === uri.hostname &&
          r.protocol === uri.protocol &&
          String(r.port || "") === String(uri.port || "") &&
          (!hosted || r.path === uri.pathname + "/" + bucket || r.path.startsWith(uri.pathname + "/" + bucket + "/")) &&
          (writable || ["HEAD", "GET"].includes(r.method)),
        "OBJECT_DESTINATION_OR_WRITE",
      );
      return next(args);
    },
    { step: "finalizeRequest", name: "checkpointReadTarget", priority: "high" },
  );
  const send = (name, input = {}) => {
    requireValue(allow.has(name), "OBJECT_OPERATION");
    return client.send(new sdk[name]({ ...input, Bucket: bucket }), {
      abortSignal: AbortSignal.timeout(45000),
    });
  };
  async function list() {
    const found = [],
      seen = new Set();
    let cursor;
    do {
      const page = await send("ListObjectsV2Command", { ContinuationToken: cursor });
      for (const v of page.Contents || [])
        found.push({
          key: v.Key,
          bytes: v.Size,
          etag: v.ETag,
          modified: v.LastModified?.toISOString(),
        });
      cursor = page.IsTruncated ? page.NextContinuationToken : undefined;
      if (page.IsTruncated) {
        requireValue(cursor && !seen.has(cursor), "INVALID_PAGINATION");
        seen.add(cursor);
      }
    } while (cursor);
    return found.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  }
  async function verifyPrivateBucket() {
    await send("HeadBucketCommand");
    if (hosted) return;
    const version = await send("GetBucketVersioningCommand");
    requireValue(!version.Status, "LAB_BUCKET_VERSIONING");
    const multipart = await send("ListMultipartUploadsCommand");
    requireValue(!multipart.IsTruncated && !multipart.Uploads?.length, "LAB_MULTIPART_IN_FLIGHT");
    try {
      await send("GetBucketPolicyCommand");
      throw Error("LAB_BUCKET_POLICY_PRESENT");
    } catch (error) {
      if (error.name !== "NoSuchBucketPolicy") throw error;
    }
    const anonymous = await fetch(endpoint + "/" + bucket + "?list-type=2", {
      redirect: "error", signal: AbortSignal.timeout(5000),
    });
    await anonymous.body?.cancel();
    requireValue(anonymous.status === 403, "LAB_PRIVATE_BUCKET_REQUIRED");
  }
  async function capture(plan, store) {
    const listA = await list();
    verifyInventory(plan, listA);
    const byKey = new Map(listA.map((o) => [o.key, o]));
    const saved = [];
    for (const item of plan) {
      const prior = byKey.get(item.key),
        head = await send("HeadObjectCommand", { Key: item.key, IfMatch: prior.etag }),
        obj = await send("GetObjectCommand", { Key: item.key, IfMatch: prior.etag });
      requireValue(
        [head, obj].every(
          (v) => v.ContentLength === item.bytes && etag(v.ETag) === etag(prior.etag),
        ),
        "S3_CONDITIONAL_READ",
      );
      if (item.mime) requireValue(obj.ContentType === item.mime, "S3_MIME_MISMATCH");
      if(item.kind==="document") requireValue(obj.ContentDisposition==="attachment" && obj.CacheControl==="private, no-store","PDF_HEADERS");
      const chunks = [];
      let size = 0;
      for await (const chunk of obj.Body) {
        size += chunk.length;
        requireValue(size <= item.bytes && size <= LIMIT, "S3_LENGTH_BOUND");
        chunks.push(chunk);
      }
      const bytes = Buffer.concat(chunks),
        digest = verifyBytes(item, bytes);
      const headers = {};
      for (const k of [
        "ContentType",
        "CacheControl",
        "ContentDisposition",
        "ContentEncoding",
        "ContentLanguage",
        "Metadata",
      ])
        if (obj[k] != null) headers[k] = obj[k];
      await store(item, bytes);
      saved.push({ ...item, sha256: digest, headers });
    }
    const listB = await list();
    requireValue(JSON.stringify(listA) === JSON.stringify(listB), "S3_CHANGED_DURING_CAPTURE");
    return saved;
  }
  async function createPrivate() {
    requireValue(writable, "ONLY_DISPOSABLE_BUCKET");
    try {
      await send("HeadBucketCommand");
      throw Error("RESTORE_BUCKET_EXISTS");
    } catch (e) {
      if (e?.$metadata?.httpStatusCode !== 404) throw e;
    }
    await send("CreateBucketCommand");
  }
  async function put(item, bytes) {
    requireValue(writable, "ONLY_DISPOSABLE_BUCKET");
    verifyBytes(item, bytes);
    await send("PutObjectCommand", { ...item.headers, Key: item.key, Body: bytes });
  }
  async function readback(manifest) {
    await verifyPrivateBucket();
    const inventory = await list();
    verifyInventory(
      manifest.map((x) => ({ ...x, etag: "" })),
      inventory,
    );
    for (const item of manifest) {
      const r = await send("GetObjectCommand", { Key: item.key });
      requireValue(r.ContentLength === item.bytes, "RESTORED_OBJECT_LENGTH");
      const bytes = Buffer.from(await r.Body.transformToByteArray());
      requireValue(verifyBytes(item, bytes) === item.sha256, "RESTORED_BYTES");
      for (const [k, v] of Object.entries(item.headers || {})) {
        const sorted = (a) => JSON.stringify(Object.entries(a || {}).sort());
        requireValue(
          k === "Metadata" ? sorted(v) === sorted(r[k]) : v === r[k],
          "RESTORED_OBJECT_HEADERS",
        );
      }
      const http = await fetch(
        endpoint + "/" + bucket + "/" + item.key.split("/").map(encodeURIComponent).join("/"),
        { redirect: "error", signal: AbortSignal.timeout(5000) },
      );
      await http.body?.cancel();
      requireValue(http.status === 403, "PRIVATE_OBJECT_REQUIRED");
    }
    return {
      objects: manifest.length,
      bytes: manifest.reduce((a, i) => a + i.bytes, 0),
      sha256Verified: manifest.length,
      private: true,
    };
  }
  const source = { list, capture, verifyPrivateBucket, destroy: () => client.destroy() };
  return hosted ? Object.freeze(source) : { ...source, createPrivate, put, readback };
}
module.exports = { objectsClient, devtestCheckpointObjects };
