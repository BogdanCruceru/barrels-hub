"use strict";

const { randomUUID, createHash } = require("node:crypto");
const { createRequire } = require("node:module");
const path = require("node:path");
const app = createRequire(path.join(__dirname, "../../apps/api/package.json"));
const { sha256, check } = require("./local-files.cjs");
const { BUCKET } = require("./helpers/photo-storage.cjs");

// The provider catalog shape comes from the isolated Client v22 rehearsal. Every row below is synthetic.
const storageSchema = [
  "CREATE SCHEMA storage",
  "CREATE TABLE storage.buckets (id text PRIMARY KEY, name text NOT NULL, public boolean NOT NULL, file_size_limit bigint, type text NOT NULL, versioning_status text NOT NULL)",
  "CREATE TABLE storage.objects (bucket_id text NOT NULL REFERENCES storage.buckets(id), name text NOT NULL, version text NOT NULL, metadata jsonb, is_delete_marker boolean NOT NULL, is_versioned boolean NOT NULL, archived_at timestamptz, PRIMARY KEY(bucket_id,name))",
  ...["s3_multipart_uploads", "s3_multipart_uploads_parts", "buckets_analytics", "buckets_vectors", "vector_indexes"]
    .map(name => "CREATE TABLE storage." + name + " (id bigint PRIMARY KEY)"),
  "CREATE SCHEMA vault",
  "CREATE TABLE vault.secrets (id uuid PRIMARY KEY)",
  "CREATE SCHEMA lab_inventory",
  "CREATE TABLE lab_inventory.events (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, description text NOT NULL)",
  "INSERT INTO lab_inventory.events(description) VALUES ('synthetic checkpoint marker')",
  "ALTER TABLE lab_inventory.events ENABLE ROW LEVEL SECURITY",
  "GRANT USAGE ON SCHEMA lab_inventory TO recovery_lab_reader",
  "GRANT SELECT ON lab_inventory.events TO recovery_lab_reader",
  "CREATE POLICY laboratory_reader ON lab_inventory.events FOR SELECT TO recovery_lab_reader USING (true)",
].join(";\n");

function syntheticPdf() {
  const page = "BT /F1 12 Tf 12 30 Td (Synthetic recovery evidence) Tj ET\n";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 220 50] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " + Buffer.byteLength(page) + " >>\nstream\n" + page + "endstream",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [];
  for (const [index, item] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += (index + 1) + " 0 obj\n" + item + "\nendobj\n";
  }
  const xref = Buffer.byteLength(pdf);
  pdf += "xref\n0 6\n0000000000 65535 f \n" + offsets.map(offset => String(offset).padStart(10, "0") + " 00000 n \n").join("") +
    "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n";
  return Buffer.from(pdf);
}
function row(item, bytes, type, kind) {
  const headers = { ContentType: type };
  if (kind === "document") Object.assign(headers, { ContentDisposition: "attachment", CacheControl: "private, no-store" });
  return { item: { key: item, bytes: bytes.length, sha256: sha256(bytes), kind, headers }, bytes };
}

async function communications(client) {
  const sharp = app("sharp");
  const pixel = () => sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 10, g: 30, b: 70 } } });
  const image = await pixel().png().toBuffer();
  const thumb = await pixel().jpeg().toBuffer();
  const document = syntheticPdf();
  const [user, conversation, message, photo, pdf] = Array.from({ length: 5 }, () => randomUUID());
  await client.query("INSERT INTO public.users (id,employee_code,display_name,active,roles,location_ids,secret_hash,created_at,updated_at) VALUES ($1,'lab-phase2','Synthetic sender',true,'[\"STAFF\"]','[]','LAB_NO_LOGIN',now(),now())", [user]);
  await client.query("INSERT INTO public.communications (id,creator_id,subject,last_seq) VALUES ($1,$2,'Synthetic recovery',1)", [conversation, user]);
  await client.query("INSERT INTO public.communication_participants(conversation_id,user_id) VALUES ($1,$2)", [conversation, user]);
  await client.query("INSERT INTO public.communication_messages(id,conversation_id,seq,author_id,operation_id,operation_hash,kind,body) VALUES($1,$2,1,$3,$4,$5,'FIRST','Synthetic message with photo and PDF')",
    [message, conversation, user, randomUUID(), sha256(Buffer.from("synthetic message"))]);
  for (const [id, kind, mime, bytes, cleaned] of [
    [photo, "PHOTO", "image/png", image, false],
    [pdf, "PDF", "application/pdf", document, true],
  ]) {
    await client.query("INSERT INTO public.communication_media(id,conversation_id,owner_id,message_id,kind,filename,declared_bytes,status,bytes,mime,sha256,last_put_at,staging_clean) VALUES($1,$2,$3,$4,$5,$6,$7,'READY',$7,$8,$9,clock_timestamp()-interval '30 minutes',$10)",
      [id, conversation, user, message, kind, kind === "PHOTO" ? "synthetic.png" : "synthetic.pdf",
        bytes.length, mime, sha256(bytes), cleaned]);
  }
  return [
    row("communications/" + photo + "/photo", image, "image/png", "original"),
    row("communications/" + photo + "/thumbnail.jpg", thumb, "image/jpeg", "thumbnail"),
    row("communications/" + photo + "/raw", image, "image/png", "staging"),
    row("communications/" + pdf + "/document.pdf", document, "application/pdf", "document"),
    row(".emptyFolderPlaceholder", Buffer.alloc(0), "application/octet-stream", "placeholder"),
  ];
}
async function globals(lab, side) {
  const client = await lab.connect(side, "postgres");
  try {
    await client.query("BEGIN");
    const { rows } = await client.query("SELECT rolname,rolcanlogin,rolsuper FROM pg_roles WHERE rolname IN ('recovery_lab_reader','recovery_lab_auditor')");
    if (!rows.length) {
      await client.query("CREATE ROLE recovery_lab_reader NOLOGIN; CREATE ROLE recovery_lab_auditor NOLOGIN; GRANT recovery_lab_reader TO recovery_lab_auditor");
    } else {
      check(rows.length === 2 && rows.every(item => !item.rolcanlogin && !item.rolsuper) &&
        (await client.query("SELECT pg_has_role('recovery_lab_auditor','recovery_lab_reader','MEMBER') AS valid")).rows[0].valid,
      "LAB_FIXTURE_ROLE_DRIFT");
    }
    await client.query("COMMIT");
  } finally { await client.end(); }
}
async function createFixture(lab, version) {
  const database = lab.sourceDatabase(version);
  const control = await lab.connect("source", "postgres");
  try {
    const { rows } = await control.query("SELECT datname FROM pg_database WHERE datname=$1", [database]);
    check(!rows.length, "LAB_FIXTURE_ALREADY_EXISTS");
    await globals(lab, "source");
    await globals(lab, "restore");
    lab.fixture(version);
    const client = await lab.connect("source", database);
    let objects;
    try {
      await client.query("BEGIN");
      await client.query(storageSchema);
      // Same marker shape as ensureCutoverMarker. No Push sender runs in the fixture.
      await client.query("INSERT INTO public.outbox_events(id,aggregate_id,event_type,occurred_at,payload,deduplication_key) VALUES($1,$1,'push.cutover',now(),$2::jsonb,'push.cutover.v1')",
        [randomUUID(), JSON.stringify({ v: 1 })]);
      await client.query("GRANT CONNECT ON DATABASE " + database + " TO recovery_lab_reader");
      await client.query("INSERT INTO storage.buckets VALUES($1,$1,false,10485760,'STANDARD','DISABLED')", [BUCKET]);
      if (version === 22) {
        await client.query("INSERT INTO public.locations(id,code,name) VALUES($1,'RECOVERY_V22','Synthetic location')", [randomUUID()]);
      }
      objects = version === 23 ? await communications(client) : [];
      for (const { item, bytes } of objects) {
        await client.query("INSERT INTO storage.objects VALUES ($1,$2,'synthetic-v1',$3,false,false,NULL)",
          [BUCKET, item.key, JSON.stringify({
            size: bytes.length, mimetype: item.headers.ContentType, eTag: createHash("md5").update(bytes).digest("hex"),
          })]);
      }
      await client.query("COMMIT");
    } finally { await client.end(); }
    const bucket = lab.storage("source", "lab-source-v" + version, true);
    await bucket.createPrivate();
    for (const { item, bytes } of objects) await bucket.put(item, bytes);
    await bucket.verifyPrivateBucket();
    await control.query("CREATE TABLE IF NOT EXISTS public.recovery_lab_guard(version integer PRIMARY KEY, epoch uuid NOT NULL, active boolean NOT NULL, last_possible_put timestamptz NOT NULL)");
    await control.query("INSERT INTO public.recovery_lab_guard VALUES ($1,$2,true,clock_timestamp()-interval '30 minutes')",
      [version, randomUUID()]);
    return { schema: "LEGACY", version, objects: objects.length, synthetic: true };
  } finally { await control.end(); }
}

module.exports = { createFixture };
