"use strict";
const assert = require("node:assert/strict");
const { randomUUID, createHash } = require("node:crypto");
const { login, request, pdf } = require("./verify.cjs");
async function main() {
  const token = (await login("lab-exec")).accessToken;
  assert.equal((await request("/health/ready")).protocols.communicationWrites, false);
  const threads = await request("/communications", token);
  const published = threads.find((t) => t.subject === "Verificare locală fișiere");
  assert.ok(published);
  const base = "/communications/" + published.id;
  const files = await request(base + "/media?kind=PDF", token);
  assert.ok(files.length);
  const link = await request(base + "/media/" + files[0].id + "/download", token);
  const target = new URL(link.url);
  assert.equal(target.origin, "http://127.0.0.1:59110");
  const response = await fetch(target, { redirect: "error" });
  assert.equal(response.status, 200);
  const digest = (b) => createHash("sha256").update(b).digest("hex");
  assert.equal(digest(Buffer.from(await response.arrayBuffer())), digest(pdf()));
  await request("/communications/" + randomUUID() + "/draft", token, {}, [503]);
  await request(
    base + "/messages",
    token,
    { kind: "REPLY", operationId: randomUUID(), body: "test", media: [] },
    [503],
  );
  await request(base + "/preferences", token, { muted: true }, [503]);
  await request(
    base + "/media",
    token,
    { id: randomUUID(), kind: "PDF", filename: "document.pdf", bytes: 100 },
    [503],
  );
  const operational = await request(
    "/attention-overview?includeConversation=1&includeAcknowledgements=1&includeTaskStarted=1&view=badge&general=1",
    token,
  );
  assert.ok(Number.isInteger(operational.signalCount));
  assert.ok(Number.isInteger(operational.communicationUnread));
  console.log(
    "PASS · v23 citire autorizată, hash PDF și contoare operaționale; creare, replică, preferințe și upload suspendate.",
  );
}
main().catch((e) => {
  console.error(
    "READ_ONLY_VERIFY_FAILED",
    e instanceof assert.AssertionError ? e.message : "local_gate",
  );
  process.exitCode = 1;
});
