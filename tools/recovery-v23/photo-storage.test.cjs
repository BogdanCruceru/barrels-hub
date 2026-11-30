"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  BUCKET,
  LIMIT,
  hash,
  planStorage,
  verifyBytes,
  verifyInventory,
  verifyArchivedPlan,
} = require("./photo-storage.cjs");
const { objectsClient } = require("./s3.cjs");

const id = "af0f3858-8787-421a-9528-9bb4d71278a3";
const task = "addd3713-3d2a-4da1-b901-b9d844f617e4";
const image = Buffer.from([0xff, 0xd8, 1, 2, 0xff, 0xd9]);
const thumb = Buffer.from([0xff, 0xd8, 3, 0xff, 0xd9]);

function fixture() {
  const original = "conversation/" + id + "/image";
  const thumbnail = "conversation/" + id + "/thumbnail.jpg";
  const object = (key, bytes) => ({
    bucket: BUCKET,
    key,
    version: "fixture",
    size: String(bytes.length),
    mime: "image/jpeg",
    etag: '"test"',
    is_versioned: false,
    is_delete_marker: false,
  });
  return {
    buckets: [
      {
        id: BUCKET,
        name: BUCKET,
        public: false,
        limit_bytes: String(LIMIT),
        kind: "STANDARD",
        versioning: "DISABLED",
      },
    ],
    photos: [
      {
        id,
        role: "CONVERSATION",
        status: "AVAILABLE",
        task_id: task,
        work_request_id: null,
        message_id: null,
        staging: "quarantine/" + id + "/raw",
        original,
        attempt: 1,
        mime: "image/jpeg",
        size: String(image.length),
        sha256: hash(image),
        request_exists: true,
        task_exists: true,
        message_matches: true,
      },
    ],
    objects: [object(original, image), object(thumbnail, thumb)],
    unfinished: [{ multipart: 0, parts: 0, analytics: 0, vectors: 0, vector_indexes: 0 }],
  };
}

test("matches original and derived thumbnail with the restored metadata and actual bytes", () => {
  const data = fixture();
  const plan = planStorage(data);
  assert.deepEqual(
    plan.map((x) => x.kind),
    ["original", "thumbnail"],
  );
  verifyInventory(
    plan,
    data.objects.map((o) => ({ key: o.key, bytes: Number(o.size), etag: o.etag })),
  );
  const archive = plan.map((item) => ({
    ...item,
    sha256: verifyBytes(item, item.kind === "original" ? image : thumb),
  }));
  verifyArchivedPlan(plan, archive);
  for (const o of archive)
    assert.equal(verifyBytes(o, o.kind === "original" ? image : thumb), o.sha256);
});

const invalidCases = [
  ["missing thumbnail", (d) => d.objects.pop(), "REQUIRED_OBJECT_MISSING"],
  [
    "existing upload",
    (d) => {
      d.photos[0].status = "UPLOADED";
    },
    "PHOTO_OPERATION_IN_FLIGHT",
  ],
  [
    "wrong record type",
    (d) => {
      d.photos[0].role = "REPORT";
    },
    "ATTACHMENT_REFERENCE",
  ],
  [
    "foreign conversation",
    (d) => {
      d.photos[0].message_matches = false;
    },
    "ATTACHMENT_REFERENCE",
  ],
  [
    "unknown object",
    (d) => {
      d.objects.push({ ...d.objects[0], key: "unlinked" });
    },
    "UNREFERENCED_STORAGE_OBJECT",
  ],
  [
    "unexpected provider object version",
    (d) => {
      d.objects[0].is_versioned = true;
    },
    "OBJECT_METADATA_REVIEW",
  ],
  [
    "public bucket",
    (d) => {
      d.buckets[0].public = true;
    },
    "PRIVATE_BUCKET_PROFILE",
  ],
  [
    "uncommitted multipart upload",
    (d) => {
      d.unfinished[0].multipart++;
    },
    "PROVIDER_STORAGE_REVIEW",
  ],
];
for (const [label, change, reason] of invalidCases) {
  test("stops on " + label, () => {
    const data = fixture();
    change(data);
    assert.throws(() => planStorage(data), { message: reason });
  });
}
test("detects replaced bytes, corrupt thumbnail and inconsistent archive references", () => {
  const plan = planStorage(fixture());
  assert.throws(() => verifyBytes(plan[0], Buffer.alloc(image.length)), { message: "OBJECT_HASH" });
  assert.throws(() => verifyBytes(plan[1], Buffer.alloc(thumb.length)), {
    message: "THUMBNAIL_JPEG",
  });
  assert.throws(() => verifyInventory(plan, []), { message: "S3_INVENTORY_COUNT" });
  const entries = plan.map((o) => ({ ...o, sha256: hash(o.kind === "original" ? image : thumb) }));
  entries[1].attachment = task;
  assert.throws(() => verifyArchivedPlan(plan, entries), { message: "ARCHIVED_OBJECT_REFERENCE" });
});

test("hosted clients reject writes before dispatch, and reject unrelated endpoint names", async () => {
  class NoNetworkClient {
    middlewareStack = { add() {} };
    send() {
      throw new Error("UNEXPECTED_SDK_DISPATCH");
    }
    destroy() {}
  }
  const project = "a".repeat(20);
  const config = {
    project,
    endpoint: "https://" + project + ".storage.supabase.co/storage/v1/s3",
    region: "eu-central-1",
    credentials: { accessKeyId: "test", secretAccessKey: "test" },
  };
  const sdk = { S3Client: NoNetworkClient };
  const client = objectsClient(sdk, config);
  await assert.rejects(client.createPrivate(), { message: "ONLY_DISPOSABLE_BUCKET" });
  await assert.rejects(client.put({}, image), { message: "ONLY_DISPOSABLE_BUCKET" });
  assert.throws(() => objectsClient(sdk, { ...config, endpoint: "https://example.invalid" }), {
    message: "HOSTED_S3_BINDING",
  });
  client.destroy();
});

test("preserves drained private draft bytes and requires the exact published PDF",()=>{
  const data=fixture(),bytes=Buffer.from("%PDF-lab"),prefix="communications/"+id+"/";
  const raw={...data.objects[0],key:prefix+"raw",mime:"application/octet-stream",size:String(bytes.length)};
  data.objects.push(raw);
  const row={id,conversation_id:task,message_id:null,kind:"PDF",linked:true,status:"RESERVED",put_open:true,staging_clean:false};
  data.general=[row];assert.throws(()=>planStorage(data),/OPEN_PUT/);
  row.put_open=false;assert.equal(planStorage(data).find(o=>o.key===raw.key).kind,"staging");
  Object.assign(row,{status:"READY",bytes:bytes.length,mime:"application/pdf",sha256:hash(bytes),message_id:task});
  assert.throws(()=>planStorage(data),/REQUIRED_OBJECT_MISSING/);
  data.objects.push({...raw,key:prefix+"document.pdf",mime:row.mime});
  const document=planStorage(data).find(o=>o.kind==="document");
  assert.equal(verifyBytes(document,bytes),row.sha256);assert.throws(()=>verifyBytes(document,Buffer.alloc(bytes.length)),/OBJECT_HASH/);
});
