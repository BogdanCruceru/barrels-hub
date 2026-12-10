"use strict";

const { createHash } = require("node:crypto");
const BUCKET = "barrels-hub-attachments";
const LIMIT = 10 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA = /^[0-9a-f]{64}$/;
const hash = (data) => createHash("sha256").update(data).digest("hex");
const requireValue = (value, code) => {
  if (!value) throw new Error(code);
};

// These queries also run on the independent restored database.
const storageSql = {
  buckets:
    "SELECT id,name,public,file_size_limit::text AS limit_bytes,type::text AS kind,versioning_status::text AS versioning FROM storage.buckets ORDER BY id",
  objects:
    "SELECT bucket_id AS bucket,name AS key,version,metadata->>'size' AS size,metadata->>'mimetype' AS mime,COALESCE(metadata->>'eTag',metadata->>'etag') AS etag,is_delete_marker,is_versioned,archived_at FROM storage.objects ORDER BY bucket_id COLLATE \"C\",name COLLATE \"C\"",
  photos:
    "SELECT a.id,a.attachment_role AS role,a.status,a.task_id,a.work_request_id,a.conversation_message_id AS message_id,a.staging_object_key AS staging,a.object_key AS original,a.processing_attempt_count::int AS attempt,a.normalized_mime_type AS mime,a.normalized_size_bytes::text AS size,a.sha256,(a.work_request_id IS NULL OR r.id IS NOT NULL) AS request_exists,(a.task_id IS NULL OR t.id IS NOT NULL) AS task_exists,(a.conversation_message_id IS NULL OR (m.id IS NOT NULL AND m.task_id=a.task_id)) AS message_matches FROM public.attachments a LEFT JOIN public.work_requests r ON r.id=a.work_request_id LEFT JOIN public.tasks t ON t.id=a.task_id LEFT JOIN public.task_conversation_messages m ON m.id=a.conversation_message_id ORDER BY a.id",
  general: "SELECT a.id,a.conversation_id,a.message_id,a.status,a.kind,a.bytes,a.mime,a.sha256,a.staging_clean, a.last_put_at+interval '610 seconds'>clock_timestamp() AS put_open, (c.id IS NOT NULL AND (a.message_id IS NULL OR (m.id IS NOT NULL AND m.conversation_id=c.id AND m.author_id=a.owner_id))) AS linked FROM public.communication_media a LEFT JOIN public.communications c ON c.id=a.conversation_id LEFT JOIN public.communication_messages m ON m.id=a.message_id ORDER BY a.id",
  unfinished:
    "SELECT (SELECT count(*)::int FROM storage.s3_multipart_uploads) AS multipart,(SELECT count(*)::int FROM storage.s3_multipart_uploads_parts) AS parts,(SELECT count(*)::int FROM storage.buckets_analytics) AS analytics,(SELECT count(*)::int FROM storage.buckets_vectors) AS vectors,(SELECT count(*)::int FROM storage.vector_indexes) AS vector_indexes",
};

const storageSqlLegacyV24 = {
  ...storageSql,
  photos: storageSql.photos.replace(
    "a.status,",
    "a.status,a.pdf_filename,a.declared_mime_type,a.detected_mime_type,a.declared_size_bytes::text AS declared_size,a.width,a.height,",
  ),
};

const etag = (value) => String(value ?? "").replace(/^"|"$/g, "");
function planStorage(data, localMinio = false) {
  return planStorageForProfile(data, localMinio, false);
}

function planStorageLegacyV24(data) {
  return planStorageForProfile(data, false, true);
}

function planStorageForProfile(data, localMinio, legacyV24) {
  const { buckets, objects, photos, unfinished } = data;
  requireValue(
    buckets.length === 1 &&
      buckets[0].id === BUCKET &&
      buckets[0].name === BUCKET &&
      buckets[0].public === false &&
      (localMinio ? buckets[0].kind==="MINIO_LAB" && buckets[0].versioning==="DISABLED" :
        Number(buckets[0].limit_bytes) === LIMIT && buckets[0].kind === "STANDARD" && buckets[0].versioning === "DISABLED"),
    "PRIVATE_BUCKET_PROFILE",
  );
  requireValue(
    unfinished.length === 1 && Object.values(unfinished[0]).every((n) => n === 0),
    "PROVIDER_STORAGE_REVIEW",
  );
  const inventory = new Map(),
    actual = new Map(),
    optional = new Map();
  for (const obj of objects) {
    requireValue(
      obj.bucket === BUCKET &&
        obj.key &&
        !inventory.has(obj.key) &&
        ((localMinio && obj.version===null) || (typeof obj.version==="string" && obj.version)) &&
        obj.size != null &&
        Number.isSafeInteger(Number(obj.size)) &&
        Number(obj.size) >= 0 &&
        Number(obj.size) <= LIMIT &&
        !obj.archived_at &&
        !obj.is_versioned &&
        !obj.is_delete_marker,
      "OBJECT_METADATA_REVIEW",
    );
    inventory.set(obj.key, obj);
  }
  function add(key, value) {
    requireValue(!actual.has(key), "DUPLICATE_APPLICATION_KEY");
    actual.set(key, value);
  }
  for (const a of photos) {
    requireValue(
      UUID.test(a.id) &&
        a.request_exists &&
        a.task_exists &&
        a.message_matches &&
        ["REPORT", "PROGRESS", "RESOLUTION", "CONVERSATION"].includes(a.role) &&
        a.staging === "quarantine/" + a.id + "/raw" &&
        Boolean(a.work_request_id) !== Boolean(a.task_id) &&
        (a.role === "REPORT" ? Boolean(a.work_request_id) : Boolean(a.task_id)) &&
        (!a.message_id || a.role === "CONVERSATION"),
      "ATTACHMENT_REFERENCE",
    );
    requireValue(
      ["AVAILABLE", "CANCELLED", "REJECTED", "FAILED", "DELETED"].includes(a.status),
      "PHOTO_OPERATION_IN_FLIGHT",
    );
    optional.set(a.staging, { kind: "staging", attachment: a.id });
    if (a.status !== "AVAILABLE") {
      requireValue(!a.message_id && !a.original, "NONAVAILABLE_OBJECT_REVIEW");
      continue;
    }
    if (legacyV24 && a.pdf_filename !== null && a.pdf_filename !== undefined) {
      const key = "objects/" + a.id + "/document.pdf";
      requireValue(
        typeof a.pdf_filename === "string" && a.pdf_filename.length >= 5 &&
          [...a.pdf_filename].length <= 148 && a.pdf_filename.endsWith(".pdf") &&
          a.declared_mime_type === "application/pdf" && a.detected_mime_type === "application/pdf" &&
          a.mime === "application/pdf" && a.width === null && a.height === null &&
          SHA.test(a.sha256) && Number.isSafeInteger(Number(a.size)) &&
          Number(a.size) > 0 && Number(a.size) <= LIMIT && Number(a.size) === Number(a.declared_size),
        "APPLICATION_PDF_METADATA",
      );
      requireValue(a.original === key, "APPLICATION_PDF_KEY");
      add(key, { kind: "document", attachment: a.id, sha256: a.sha256, size: Number(a.size), mime: a.mime });
      continue;
    }
    requireValue(
      SHA.test(a.sha256) &&
        Number(a.size) > 0 &&
        Number(a.size) <= LIMIT &&
        ["image/jpeg", "image/png"].includes(a.mime),
      "ORIGINAL_METADATA",
    );
    const conversation = a.role === "CONVERSATION";
    const canonical = conversation
      ? "conversation/" + a.id + "/image"
      : "objects/" +
        a.id +
        "/attempt-" +
        a.attempt +
        "/image." +
        (a.mime === "image/png" ? "png" : "jpg");
    requireValue(
      a.original === canonical && Number.isInteger(a.attempt) && a.attempt >= 1 && a.attempt <= 3,
      "ORIGINAL_KEY",
    );
    add(canonical, {
      kind: "original",
      attachment: a.id,
      sha256: a.sha256,
      size: Number(a.size),
      mime: a.mime,
    });
    if (conversation)
      add("conversation/" + a.id + "/thumbnail.jpg", {
        kind: "thumbnail",
        attachment: a.id,
        mime: "image/jpeg",
      });
  }
  for (const a of data.general ?? []) {
    requireValue(UUID.test(a.id) && UUID.test(a.conversation_id) && a.linked && !a.put_open, "GENERAL_REFERENCE_OR_OPEN_PUT");
    requireValue(["READY","CLEANED","CANCELLED","RESERVED"].includes(a.status), "GENERAL_OPERATION_IN_FLIGHT");
    const prefix="communications/"+a.id+"/";
    if (!a.staging_clean) optional.set(prefix+"raw",{kind:"staging",attachment:a.id});
    if (a.status==="CLEANED") { requireValue(!a.message_id && a.staging_clean, "GENERAL_CLEANED");continue; }
    requireValue(["PHOTO","PDF"].includes(a.kind),"GENERAL_KIND");
    const original=prefix+(a.kind==="PDF"?"document.pdf":"photo");
    if(a.status==="CANCELLED" || a.status==="RESERVED") {
      requireValue(!a.message_id,"PUBLISHED_MEDIA_CANCELLED");
      optional.set(original,{kind:"unpublished",attachment:a.id});
      if(a.kind==="PHOTO") optional.set(prefix+"thumbnail.jpg",{kind:"unpublished",attachment:a.id});
      continue;
    }
    requireValue(SHA.test(a.sha256) && Number.isSafeInteger(a.bytes) && a.bytes>0 && a.bytes<=LIMIT &&
      (a.kind==="PDF"?a.mime==="application/pdf":["image/jpeg","image/png"].includes(a.mime)), "GENERAL_METADATA");
    add(original,{kind:a.kind==="PDF"?"document":"original",attachment:a.id,sha256:a.sha256,size:a.bytes,mime:a.mime});
    if(a.kind==="PHOTO") add(prefix+"thumbnail.jpg",{kind:"thumbnail",attachment:a.id,mime:"image/jpeg"});
  }
  for (const [key, item] of actual) {
    const meta = inventory.get(key);
    requireValue(meta, "REQUIRED_OBJECT_MISSING");
    requireValue(
      meta.mime === item.mime && (item.size === undefined || Number(meta.size) === item.size),
      "OBJECT_APPLICATION_METADATA",
    );
    if (item.kind === "thumbnail")
      requireValue(Number(meta.size) > 0 && Number(meta.size) <= 12 * 1024, "THUMBNAIL_SIZE");
  }
  return [...inventory]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, meta], index) => {
      let link = actual.get(key) || optional.get(key);
      if (
        !link &&
        (key === ".emptyFolderPlaceholder" || key.endsWith("/.emptyFolderPlaceholder")) &&
        Number(meta.size) === 0
      )
        link = { kind: "placeholder" };
      requireValue(link, "UNREFERENCED_STORAGE_OBJECT");
      return {
        key,
        file: "objects/" + String(index + 1).padStart(6, "0") + ".bin",
        version: meta.version,
        bytes: Number(meta.size),
        etag: etag(meta.etag),
        mime: meta.mime,
        ...link,
      };
    });
}
function verifyBytes(item, bytes) {
  requireValue(Buffer.isBuffer(bytes) && bytes.length === item.bytes, "OBJECT_LENGTH");
  const digest = hash(bytes);
  requireValue(!item.sha256 || digest === item.sha256, "OBJECT_HASH");
  if (item.kind === "thumbnail")
    requireValue(
      bytes.length >= 4 &&
        bytes[0] === 255 &&
        bytes[1] === 216 &&
        bytes.at(-2) === 255 &&
        bytes.at(-1) === 217,
      "THUMBNAIL_JPEG",
    );
  return digest;
}
function verifyInventory(plan, listed) {
  requireValue(
    plan.length === listed.length && new Set(listed.map((o) => o.key)).size === listed.length,
    "S3_INVENTORY_COUNT",
  );
  const byKey = new Map(listed.map((o) => [o.key, o]));
  for (const item of plan) {
    const remote = byKey.get(item.key);
    requireValue(
      remote &&
        remote.bytes === item.bytes &&
        remote.etag &&
        (!item.etag || etag(remote.etag) === item.etag),
      "S3_INVENTORY_MISMATCH",
    );
  }
}
function verifyArchivedPlan(plan, manifest) {
  requireValue(plan.length === manifest.length, "ARCHIVED_OBJECT_COUNT");
  const byKey = new Map(manifest.map((item) => [item.key, item]));
  requireValue(byKey.size === manifest.length, "DUPLICATE_ARCHIVED_OBJECT");
  for (const item of plan) {
    const archived = byKey.get(item.key);
    requireValue(
      archived &&
        SHA.test(archived.sha256) &&
        Object.entries(item).every(([key, value]) => archived[key] === value),
      "ARCHIVED_OBJECT_REFERENCE",
    );
  }
}
module.exports = {
  BUCKET,
  LIMIT,
  hash,
  etag,
  storageSql,
  storageSqlLegacyV24,
  planStorage,
  planStorageLegacyV24,
  verifyBytes,
  verifyInventory,
  verifyArchivedPlan,
  requireValue,
};
