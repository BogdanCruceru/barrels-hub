"use strict";

const assert = require("node:assert/strict");
const { fork } = require("node:child_process");
const { once } = require("node:events");
const { mkdtempSync, realpathSync, rmSync } = require("node:fs");
const { request } = require("node:http");
const { tmpdir } = require("node:os");
const { dirname, join, relative, resolve } = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { test } = require("node:test");
const { DevtestApprovalStore, readDevtestPendingOperations } =
  require("../../apps/api/dist/update-manager/devtest-approval-store.js");

const root = "/release-catalog-lab/";
const offerId = "demo-presentation-card";
const listing = "/release-candidate-refs/development-test";

async function open(scenario, journalPath, dispatched, activeCandidateDeploymentId) {
  const child = fork(join(__dirname, "catalog-restart.fixture.cjs"), [], { stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true });
  const exited = once(child, "exit");
  child.on("message", data => { if (data.type === "dispatch") dispatched.push(data.activeCandidateDeploymentId); });
  child.send({ scenario, journalPath, activeCandidateDeploymentId });
  let timer;
  let info;
  try {
    info = await Promise.race([
      once(child, "message").then(([data]) => data),
      exited.then(() => { throw Error("LAB_CHILD_EXITED"); }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(Error("LAB_CHILD_TIMEOUT")), 7000); }),
    ]);
    assert.equal(info.type, "ready");
  } catch (error) {
    child.kill();
    await exited;
    throw error;
  } finally { clearTimeout(timer); }

  function http(path, headers, method = "GET") {
    return new Promise((done, fail) => {
      const req = request({ host: "127.0.0.1", port: info.port, path, headers, method }, response => {
        let body = "";
        response.setEncoding("utf8").on("data", chunk => { body += chunk; });
        response.on("end", () => done({ body, status: response.statusCode, headers: response.headers }));
      });
      req.on("error", fail).end();
    });
  }
  const authorization = "Basic " + Buffer.from("operator:synthetic-restart-test-password").toString("base64");
  const home = await http("/", { "sec-fetch-site": "none", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document", authorization });
  assert.equal(home.status, 200);
  const headers = { "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
    cookie: home.headers["set-cookie"][0].split(";")[0] };
  return {
    pid: info.pid,
    get: async (path, extra = {}) => {
      const response = await http(path, { ...headers, ...extra });
      assert.equal(response.status, 200);
      return JSON.parse(response.body);
    },
    post: (path, extra = {}) => http(path, { ...headers, "content-length": "0", "x-update-manager-request": "1",
      origin: "http://127.0.0.1:" + info.port, ...extra }, "POST"),
    async stop(abrupt = false) {
      if (child.exitCode !== null || child.signalCode !== null) return exited;
      if (abrupt) child.kill();
      else child.send("stop");
      return exited;
    },
  };
}

function withDirectory(run) {
  const parent = realpathSync(tmpdir());
  const directory = mkdtempSync(join(parent, "barrels-catalog-lab-"));
  const path = resolve(directory, "catalog-lab.sqlite");
  return Promise.resolve().then(() => run(path)).finally(() => {
    const checked = realpathSync(directory);
    if (dirname(checked) !== parent || !relative(parent, checked).startsWith("barrels-catalog-lab-")) throw Error("LAB_CLEANUP_PATH_INVALID");
    rmSync(checked, { recursive: true, force: true });
  });
}

function databaseProof(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return { version: db.prepare("PRAGMA user_version").get().user_version,
      integrity: db.prepare("PRAGMA quick_check").get().quick_check,
      id: db.prepare("SELECT id FROM attempts").get().id,
      dispatches: db.prepare("SELECT COUNT(*) AS n FROM web_dispatches").get().n,
      providerDeploymentId: db.prepare("SELECT provider_deployment_id FROM web_dispatches").get().provider_deployment_id,
      state: db.prepare("SELECT state FROM attempts").get().state,
      events: db.prepare("SELECT outcome FROM web_reconciliation_events").all().map(row => row.outcome) };
  } finally { db.close(); }
}

async function startOperation(app) {
  const list = await app.get(listing);
  const selection = { "if-match": list.selectionVersion };
  const reviewed = await app.get("/release-catalog-offer/" + offerId, selection);
  assert.equal(reviewed.reason, "READY");
  const approval = { ...selection, "x-catalog-approval": reviewed.labApproval };
  const response = await app.post(root + "install/" + offerId, approval);
  assert.equal(response.status, 200);
  const pending = JSON.parse(response.body);
  assert.equal(pending.operation.state, "RECONCILIATION_REQUIRED");
  assert.equal(pending.authorizedToDeploy, false);
  return { pending, approval };
}

test("complete restart preserves an identified dispatch, reconciles and verifies the local Web rollback", async t => {
  await withDirectory(async path => {
    const dispatches = [];
    let app = await open("presentation", path, dispatches);
    try {
      const baseline = await app.get(root + "web");
      const { pending, approval } = await startOperation(app);
      const initialPid = app.pid;
      assert.equal((await app.stop())[0], 0);
      assert.equal(dispatches.length, 1);
      assert.ok(dispatches[0]);
      const proof = databaseProof(path);
      assert.deepEqual(proof, { version: 5, integrity: "ok", id: pending.operation.id, dispatches: 1,
        providerDeploymentId: dispatches[0], state: "DISPATCH_RECORDED", events: [] });
      assert.equal(readDevtestPendingOperations(path, true).status, "UNKNOWN");
      assert.throws(() => new DevtestApprovalStore(path), /STORE_UNAVAILABLE/);

      app = await open("presentation", path, dispatches, dispatches[0]);
      assert.notEqual(app.pid, initialPid);
      assert.equal((await app.get(root + "status")).operation.id, pending.operation.id);
      assert.equal((await app.get(listing)).offers[0].reason, "OPERATION_UNRESOLVED");
      assert.equal((await app.post(root + "install/" + offerId, approval)).status, 412);
      const reconciled = await app.post(root + "reconcile/" + pending.operation.id);
      assert.equal(reconciled.status, 200);
      assert.equal(JSON.parse(reconciled.body).operation.state, "VERIFIED_SUCCESS");
      assert.equal((await app.get(listing)).offers[0].reason, "INSTALLED");
      const candidate = await app.get(root + "web");
      assert.notEqual(candidate.assetsDigest, baseline.assetsDigest);
      assert.equal(candidate.apiSha, baseline.apiSha);
      const rollback = await app.post(root + "rollback/" + pending.operation.id);
      assert.equal(JSON.parse(rollback.body).operation.state, "ROLLED_BACK");
      assert.deepEqual(await app.get(root + "web"), baseline);
      assert.equal(dispatches.length, 1);
      assert.deepEqual(databaseProof(path), { ...proof, state: "VERIFIED_SUCCESS", events: ["VERIFIED_SUCCESS"] });
      t.diagnostic("new process, same operation, one dispatch, SQLite v5/ok, Web artifact restored");
    } finally { await app.stop(); }
  });
});

test("abrupt exit preserves uncertainty, disallows replay and never attaches an unknown deployment", async t => {
  await withDirectory(async path => {
    const dispatches = [];
    let app = await open("presentation-uncertain", path, dispatches);
    try {
      const { pending, approval } = await startOperation(app);
      const initialPid = app.pid;
      await app.stop(true);
      assert.deepEqual(dispatches, [null]);
      app = await open("presentation-uncertain", path, dispatches);
      assert.notEqual(app.pid, initialPid);
      assert.equal((await app.get(root + "status")).operation.id, pending.operation.id);
      const review = await app.post(root + "reconcile/" + pending.operation.id);
      assert.equal(review.status, 200);
      assert.equal(JSON.parse(review.body).operation.state, "RECONCILIATION_REQUIRED");
      const list = await app.get(listing);
      assert.equal(list.offers[0].reason, "OPERATION_UNRESOLVED");
      const newReview = await app.get("/release-catalog-offer/" + offerId, { "if-match": list.selectionVersion });
      assert.equal(newReview.labApproval, undefined);
      assert.equal((await app.post(root + "install/" + offerId, approval)).status, 412);
      assert.equal((await app.post(root + "rollback/" + pending.operation.id)).status, 409);
      assert.deepEqual(dispatches, [null]);
      assert.deepEqual(databaseProof(path), { version: 5, integrity: "ok", id: pending.operation.id, dispatches: 1,
        providerDeploymentId: null, state: "RECONCILIATION_REQUIRED", events: ["OBSERVED_UNCERTAIN"] });
      t.diagnostic("abrupt exit, new process, one dispatch, uncertainty retained, retry and rollback denied");
    } finally { await app.stop(); }
  });
});

test("a plain SQLite v5 journal cannot enter the laboratory namespace", async () => {
  await withDirectory(path => {
    const regular = new DevtestApprovalStore(path, { newVersion: 5 });
    regular.close();
    assert.throws(() => DevtestApprovalStore.openCatalogLaboratory(path), /STORE_UNAVAILABLE/);
    assert.equal(readDevtestPendingOperations(path).status, "AVAILABLE");
  });
});
