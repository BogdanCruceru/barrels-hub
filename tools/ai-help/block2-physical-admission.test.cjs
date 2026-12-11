"use strict";

const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { mkdtempSync, rmdirSync, unlinkSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");
const { createPhysicalWindow, openPhysicalWindow } = require("./block2-physical-admission.cjs");

const reserve = 116_200_000;
const method = "POST", path = "/api/v1/help/questions";
const eligible = () => ({ device: "android", userId: randomUUID(), sessionId: randomUUID() });

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "block2-physical-admission-"));
  const file = join(directory, "window.sqlite");
  const android = eligible(), iphone = { ...eligible(), device: "iphone" };
  const id = randomUUID(), opensAt = Date.now() - 10_000, closesAt = opensAt + 60_000;
  const config = { id, opensAt, closesAt, slots: [android, android, iphone, iphone] };
  createPhysicalWindow(file, config);
  t.after(() => { unlinkSync(file); rmdirSync(directory); });
  const request = (device = android, change = {}) => ({ ...device, requestId: randomUUID(),
    method, path, operational: true, remainingNanos: reserve, ...change });
  const confirm = (gate, requestId, cost = 1_000_000) => gate.settle({
    requestId, responseId: requestId, ledgerId: requestId.toLowerCase(), state: "settled", chargedNanos: cost,
  });
  return { file, id, config, opensAt, closesAt, android, iphone, request, confirm };
}

test("four durable slots retain the exact browser UUID and the fixed maximum reservation", t => {
  const f = fixture(t);
  let gate = openPhysicalWindow(f.file, f.id);
  try {
    assert.equal(gate.admit(f.request()), null);
    assert.equal(gate.arm(), true);
    for (const change of [{ device: "invalid" }, { method: "GET" }, { path: path + "/" }, { operational: false },
      { sessionId: randomUUID() }, { userId: randomUUID() }, { device: "iphone" }, { remainingNanos: reserve - 1 },
      { requestId: "no-uuid" }]) assert.equal(gate.admit(f.request(f.android, change)), null);

    const exact = randomUUID().toUpperCase();
    assert.deepEqual(gate.admit(f.request(f.android, { requestId: exact })), {
      position: 1, requestId: exact, reservedNanos: reserve,
    });
    assert.equal(gate.admit(f.request(f.iphone)), null);
    assert.equal(f.confirm(gate, exact), true);
    gate.close();

    gate = openPhysicalWindow(f.file, f.id);
    assert.equal(gate.arm(), false);
    assert.equal(gate.admit(f.request(f.android, { requestId: exact.toLowerCase() })), null);
    assert.equal(gate.status().slots[0].requestId, exact);
    for (const [index, identity] of [f.android, f.iphone, f.iphone].entries()) {
      const row = gate.admit(f.request(identity));
      assert.equal(row.position, index + 2);
      assert.equal(f.confirm(gate, row.requestId), true);
    }
    assert.equal(gate.admit(f.request(f.android)), null);
    assert.equal(gate.admit(f.request(f.iphone)), null);
    assert.equal(gate.status().slots.reduce((total, row) => total + row.reservedNanos, 0), 464_800_000);
    assert.throws(() => createPhysicalWindow(f.file, f.config), { code: "EEXIST" });
    gate.stop();
    assert.equal(gate.status().state, "stopped");
  } finally { gate.close(); }
});

test("expiry and ambiguous evidence fail closed, including across restart", t => {
  const f = fixture(t);
  let gate = openPhysicalWindow(f.file, f.id, () => f.opensAt - 1);
  try { assert.equal(gate.arm(), false); } finally { gate.close(); }
  gate = openPhysicalWindow(f.file, f.id, () => f.opensAt + 1);
  const original = randomUUID();
  try {
    assert.equal(gate.arm(), true);
    assert.equal(gate.admit(f.request(f.android, { requestId: original })).requestId, original);
  } finally { gate.close(); }

  gate = openPhysicalWindow(f.file, f.id, () => f.closesAt);
  try {
    const row = gate.status().slots[0];
    assert.equal(row.requestId, original);
    assert.equal(row.reservedNanos, reserve);
    assert.equal(row.chargedNanos, null);
    assert.equal(gate.admit(f.request(f.iphone)), null);
    assert.equal(gate.settle({ requestId: original, responseId: randomUUID(), ledgerId: original,
      state: "settled", chargedNanos: 1 }), false);
  } finally { gate.close(); }

  gate = openPhysicalWindow(f.file, f.id, () => f.opensAt + 2);
  try {
    assert.equal(gate.status().state, "stopped");
    assert.equal(gate.status().slots[0].chargedNanos, null);
    assert.equal(gate.arm(), false);
    assert.equal(gate.admit(f.request(f.iphone)), null);
  } finally { gate.close(); }
});

test("two processes cannot reserve different UUIDs concurrently", async t => {
  const f = fixture(t);
  const initial = openPhysicalWindow(f.file, f.id);
  assert.equal(initial.arm(), true);
  initial.close();
  const program = `const fs=require("node:fs");
    const {openPhysicalWindow}=require(process.argv[1]);
    const input=JSON.parse(fs.readFileSync(0, "utf8"));
    const gate=openPhysicalWindow(input.file,input.id);
    try { process.stdout.write(JSON.stringify(gate.admit(input.request))); } finally { gate.close(); }`;
  const run = request => new Promise((ok, fail) => {
    const child = spawn(process.execPath, ["-e", program, require.resolve("./block2-physical-admission.cjs")],
      { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let text = "";
    child.stdout.on("data", chunk => { text += chunk; });
    child.stderr.resume();
    child.once("error", fail);
    child.once("close", code => {
      if (code !== 0) fail(new Error("synthetic admission worker failed"));
      else {
        try { ok(JSON.parse(text)); } catch (error) { fail(error); }
      }
    });
    child.stdin.end(JSON.stringify({ file: f.file, id: f.id, request }));
  });
  const admitted = await Promise.all([run(f.request(f.android)), run(f.request(f.iphone))]);
  assert.equal(admitted.filter(Boolean).length, 1);
  const restarted = openPhysicalWindow(f.file, f.id);
  try {
    assert.equal(restarted.admit(f.request(f.android)), null);
    assert.equal(restarted.status().slots.filter(row => row.requestId !== null).length, 1);
  } finally { restarted.close(); }
});
