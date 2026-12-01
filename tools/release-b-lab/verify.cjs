"use strict";
const assert = require("node:assert/strict");
const { randomUUID, createHash } = require("node:crypto");
const { createRequire } = require("node:module");
const path = require("node:path"),
  { spawnSync } = require("node:child_process");
const api = createRequire(path.resolve(__dirname, "../../apps/api/package.json"));
const endpoint = "http://127.0.0.1:59111/api/v1";
function pdf(action = false) {
  const objects = [
    "<</Type /Catalog /Pages 2 0 R" + (action ? " /OpenAction [3 0 R /Fit]" : "") + ">>",
    "<</Type /Pages /Kids [3 0 R] /Count 1>>",
    "<</Type /Page /Parent 2 0 R /Resources <<>> /MediaBox [0 0 400 400]>>",
  ];
  let bytes = "%PDF-1.4\n",
    xref = "0000000000 65535 f \n";
  objects.forEach((object, i) => {
    xref += String(bytes.length).padStart(10, "0") + " 00000 n \n";
    bytes += i + 1 + " 0 obj\n" + object + "\nendobj\n";
  });
  const pos = bytes.length;
  return Buffer.from(
    bytes +
      "xref\n0 4\n" +
      xref +
      "trailer\n<</Size 4 /Root 1 0 R>>\nstartxref\n" +
      pos +
      "\n%%EOF\n",
    "ascii",
  );
}
function encrypted(bytes) {
  const script = `const fs=require('node:fs'),cp=require('node:child_process'),crypto=require('node:crypto');
    const dir=fs.mkdtempSync('/tmp/fixture-');try{
      fs.writeFileSync(dir+'/input',fs.readFileSync(0));const p=crypto.randomUUID();
      cp.execFileSync('qpdf',['--encrypt',p,p,'256','--',dir+'/input',dir+'/out']);process.stdout.write(fs.readFileSync(dir+'/out'));
    }finally{fs.rmSync(dir,{recursive:true,force:true});}`;
  const run = spawnSync(
    "docker",
    [
      "compose",
      "-f",
      path.join(__dirname, "compose.yaml"),
      "exec",
      "-T",
      "api",
      "node",
      "-e",
      script,
    ],
    { input: bytes },
  );
  assert.equal(run.status, 0, "encrypted fixture");
  return run.stdout;
}
const digest = (b) => createHash("sha256").update(b).digest("hex");
const criteria = (people) => ({ people, roles: [], locations: [], divisions: [], all: false });
async function request(route, token, body, expectError) {
  const r = await fetch(endpoint + route, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(25000),
  });
  if (expectError) {
    assert.ok(
      expectError.includes(r.status),
      "expected status for " + route.split("?")[0] + ", got " + r.status,
    );
    return;
  }
  assert.ok(r.ok, "unexpected status " + r.status + " for " + route.split("?")[0]);
  return r.json();
}
async function login(code) {
  return request("/auth/login", null, { username: code, pin: process.env.BH_LAB_PIN });
}
async function main() {
  const [author, peer, other] = await Promise.all(["lab-staff", "lab-exec", "lab-dept"].map(login));
  const [a, b, x] = [author, peer, other].map((v) => v.accessToken);
  const people = await request("/communications/directory?q=lab-exec", a);
  assert.equal(people.length, 1);
  const id = randomUUID(),
    base = "/communications/" + id,
    input = criteria([people[0].id]);
  await request(base + "/draft", a, {});
  await request(base, b, undefined, [404]);
  const preview = await request("/communications/preview", a, { criteria: input });
  const raw = pdf(),
    img = await api("sharp")({
      create: { width: 24, height: 24, channels: 3, background: "white" },
    })
      .png()
      .toBuffer();
  async function file(bytes, kind, filename, valid = true) {
    const media = randomUUID(),
      reservation = { id: media, kind, filename, bytes: bytes.length };
    const upload = await request(base + "/media", a, reservation);
    const url = new URL(upload.url);
    assert.equal(url.origin, "http://127.0.0.1:59110");
    assert.equal(url.searchParams.get("X-Amz-Expires"), "600");
    assert.ok(
      url.searchParams.get("X-Amz-SignedHeaders").split(";").includes("content-length"),
      "signed upload length",
    );
    const put = await fetch(url, { method: "PUT", body: bytes, redirect: "error" });
    assert.ok(put.ok, "signed PUT " + put.status);
    await request(base + "/media/" + media + "/finish", a, {}, valid ? undefined : [400, 422]);
    if (!valid) await request(base + "/media/" + media + "/cancel", a, {});
    return media;
  }
  const pdfId = await file(raw, "PDF", "Document de laborator.pdf"),
    photoId = await file(img, "PHOTO", "Fotografie.png");
  await file(Buffer.from("Document sintetic invalid"), "PDF", "invalid.pdf", false);
  await file(
    Buffer.from(raw.toString("ascii").replace("startxref\n", "invalidxref\n")),
    "PDF",
    "deteriorat.pdf",
    false,
  );
  await file(encrypted(raw), "PDF", "criptat.pdf", false);
  await file(pdf(true), "PDF", "actiune.pdf", false);
  await request(
    base + "/media",
    a,
    { id: randomUUID(), kind: "PDF", filename: "mare.pdf", bytes: 10485761 },
    [400],
  );
  const initial = {
    kind: "FIRST",
    subject: "Verificare locală fișiere",
    operationId: randomUUID(),
    body: "",
    media: [pdfId, photoId],
    recipients: { criteria: input, fingerprint: preview.fingerprint, confirmedAll: false },
  };
  const [first, retry] = await Promise.all([
    request(base + "/messages", a, initial),
    request(base + "/messages", a, initial),
  ]);
  assert.deepEqual(first, retry);
  assert.equal((await request(base + "/receipts/" + initial.operationId, a)).committed, true);
  const docs = await request(base + "/media?kind=PDF", b);
  assert.equal(docs[0].filename, "Document de laborator.pdf");
  await request(base + "/media/" + pdfId + "/download?thumbnail=true", a, undefined, [404]);
  await request(base + "/media/" + pdfId + "/download", x, undefined, [404]);
  const get = await request(base + "/media/" + pdfId + "/download", b);
  const target = new URL(get.url);
  assert.equal(target.origin, "http://127.0.0.1:59110");
  assert.equal(target.searchParams.get("X-Amz-Expires"), "60");
  const download = await fetch(target, { redirect: "error" });
  assert.equal(download.headers.get("Content-Disposition"), "attachment");
  assert.equal(download.headers.get("Cache-Control"), "private, no-store");
  assert.equal(digest(Buffer.from(await download.arrayBuffer())), digest(raw));
  const anonymous = await fetch(target.origin + target.pathname);
  await anonymous.body.cancel();
  assert.equal(anonymous.status, 403);
  const thumb = await request(base + "/media/" + photoId + "/download?thumbnail=true", b);
  const image = await fetch(thumb.url);
  assert.equal(image.headers.get("Content-Type"), "image/jpeg");
  assert.ok((await image.arrayBuffer()).byteLength <= 12288);
  // Link the mixed message and a text reply for recovery and authorization checks.
  await request(base + "/messages", b, {
    kind: "REPLY",
    operationId: randomUUID(),
    body: "Confirmare sintetică",
    media: [],
  });
  const thread = await request(base + "/messages", a);
  assert.equal(thread.length, 2);
  assert.equal(thread[0].media.length, 2);
  console.log(
    "PASS · PDF original, restricții PDF, fotografie Sharp, miniatură, acces privat, mesaj mixt fără text, retry și răspuns.",
  );
  return { id, pdfId, photoId };
}
if (require.main === module)
  main().catch((e) => {
    console.error(
      "LAB_VERIFY_FAILED",
      e instanceof assert.AssertionError ? e.message : "fixture_or_request_failed",
    );
    process.exitCode = 1;
  });
module.exports = { pdf, main, login, request };
