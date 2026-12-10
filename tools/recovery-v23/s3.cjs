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
  const { endpoint, region, credentials, project, isolatedHost } = config,
    uri = new URL(endpoint);
  const local = Boolean(isolatedHost);
  if (local)
    requireValue(
      ((/^bh-photo22-[a-z]+-[a-z0-9]+$/.test(isolatedHost) && endpoint === "http://" + isolatedHost + ":9000") ||
        (isolatedHost==="release-b-source" && endpoint==="http://127.0.0.1:59110") ||
        (isolatedHost==="release-b-restore" && endpoint==="http://127.0.0.1:59113") ||
        (isolatedHost==="ux-v26-lab-source" && endpoint==="http://127.0.0.1:59310") ||
        (isolatedHost==="ux-v26-lab-restore" && endpoint==="http://127.0.0.1:59313")) &&
        region === "us-east-1",
      "PRIVATE_S3_TARGET",
    );
  else
    requireValue(
      /^[a-z]{20}$/.test(project) &&
        endpoint === "https://" + project + ".storage.supabase.co/storage/v1/s3" &&
        /^([a-z]+-)+\d+$/.test(region),
      "HOSTED_S3_BINDING",
    );
  requireValue(credentials?.accessKeyId && credentials.secretAccessKey, "S3_CREDENTIAL_REQUIRED");
  const client = new sdk.S3Client({
    endpoint,
    region,
    credentials,
    forcePathStyle: true,
    maxAttempts: 2,
    followRegionRedirects: false,
  });
  const allow = new Set([
    "HeadBucketCommand",
    "ListObjectsV2Command",
    "HeadObjectCommand",
    "GetObjectCommand",
  ]);
  if (local && !["release-b-source", "ux-v26-lab-source"].includes(isolatedHost))
    for (const name of ["CreateBucketCommand", "PutObjectCommand", "GetBucketPolicyCommand"])
      allow.add(name);
  client.middlewareStack.add(
    (next, ctx) => async (args) => {
      const r = args.request;
      requireValue(
        allow.has(ctx.commandName) &&
          r.hostname === uri.hostname &&
          r.protocol === uri.protocol &&
          String(r.port || "") === String(uri.port || "") &&
          (local || ["HEAD", "GET"].includes(r.method)),
        "OBJECT_DESTINATION_OR_WRITE",
      );
      return next(args);
    },
    { step: "finalizeRequest", name: "checkpointReadTarget", priority: "high" },
  );
  const send = (name, input = {}) => {
    requireValue(allow.has(name), "OBJECT_OPERATION");
    return client.send(new sdk[name]({ ...input, Bucket: BUCKET }), {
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
      const historicalDispositionAbsent = !local && project==="ogjorcenpvkrknjvarve" &&
        item.kind==="document" && item.mime==="application/pdf" &&
        (item.key==="communications/"+item.attachment+"/document.pdf" ||
          item.key==="objects/"+item.attachment+"/document.pdf") &&
        /^[0-9a-f-]{36}$/.test(item.attachment) &&
        head.ContentDisposition == null && obj.ContentDisposition == null;
      if(item.kind==="document") requireValue((obj.ContentDisposition==="attachment" || historicalDispositionAbsent) && obj.CacheControl==="private, no-store","PDF_HEADERS");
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
      saved.push({ ...item, sha256: digest, headers, ...(historicalDispositionAbsent ? {historicalDispositionAbsent: true} : {}) });
    }
    const listB = await list();
    requireValue(JSON.stringify(listA) === JSON.stringify(listB), "S3_CHANGED_DURING_CAPTURE");
    return saved;
  }
  async function createPrivate() {
    requireValue(local, "ONLY_DISPOSABLE_BUCKET");
    try {
      await send("HeadBucketCommand");
      throw Error("RESTORE_BUCKET_EXISTS");
    } catch (e) {
      if (e?.$metadata?.httpStatusCode !== 404) throw e;
    }
    await send("CreateBucketCommand");
  }
  async function put(item, bytes) {
    requireValue(local, "ONLY_DISPOSABLE_BUCKET");
    verifyBytes(item, bytes);
    await send("PutObjectCommand", { ...item.headers, Key: item.key, Body: bytes });
  }
  async function readback(manifest) {
    const inventory = await list();
    verifyInventory(
      manifest.map((x) => ({ ...x, etag: "" })),
      inventory,
    );
    for (const item of manifest) {
      const r = await send("GetObjectCommand", { Key: item.key });
      if(item.historicalDispositionAbsent) requireValue(r.ContentDisposition == null,"RESTORED_LEGACY_PDF_DISPOSITION");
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
        endpoint + "/" + BUCKET + "/" + item.key.split("/").map(encodeURIComponent).join("/"),
        { redirect: "error", signal: AbortSignal.timeout(5000) },
      );
      await http.body?.cancel();
      requireValue(http.status === 403, "PRIVATE_OBJECT_REQUIRED");
    }
    try {
      await send("GetBucketPolicyCommand");
      throw Error("RESTORED_POLICY_PRESENT");
    } catch (e) {
      if (e.name !== "NoSuchBucketPolicy") throw e;
    }
    return {
      objects: manifest.length,
      bytes: manifest.reduce((a, i) => a + i.bytes, 0),
      sha256Verified: manifest.length,
      private: true,
    };
  }
  return { list, capture, createPrivate, put, readback, destroy: () => client.destroy() };
}
module.exports = { objectsClient };
