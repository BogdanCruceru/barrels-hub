"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { randomUUID } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createDriveCopy, createSavedDevtestDriveCopy, createSyncedDevtestDriveCopy, createAssistedDevtestDriveCopy } = require("./drive-copy.cjs");
const { readDriveCopy } = require("./archive.cjs");
const { fileProof } = require("./local-files.cjs");

const folderId = "synthetic_drive_folder";
const fileId = "synthetic_drive_object";
const revision = "synthetic_drive_revision";

function provider(options = {}) {
  const calls = [];
  let uploaded, body, metaReads = 0;
  const state = { folder: folderId };
  const request = async (target, input) => {
    const url = new URL(target);
    assert.equal(url.origin, "https://www.googleapis.com");
    assert.equal(input.redirect, "error");
    const reader = url.pathname.endsWith("/" + fileId) || url.pathname.endsWith("/" + fileId + "/permissions");
    assert.equal(input.headers.authorization, reader ? "Bearer synthetic-reader" : "Bearer synthetic-writer");
    if (url.pathname.endsWith("/permissions")) return Response.json({ permissions: [
      { type: options.publicFolder && !reader ? "anyone" : "user", role: "owner" },
    ] });
    if (url.pathname.endsWith("/" + folderId)) return Response.json({
      id: folderId, mimeType: "application/vnd.google-apps.folder", trashed: false, capabilities: { canAddChildren: true },
    });
    if (url.pathname.endsWith("/generateIds")) {
      calls.push("reserve");
      return Response.json({ ids: [fileId] });
    }
    if (input.method === "POST") {
      calls.push("session");
      body = JSON.parse(input.body);
      assert.deepEqual(body.parents, [folderId]);
      assert.equal(body.id, fileId);
      const location = options.foreignUpload ? "https://unapproved.invalid/" :
        "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=synthetic";
      return new Response(null, { headers: { location } });
    }
    if (input.method === "PUT") {
      calls.push("upload");
      uploaded = Buffer.from(input.body);
      if (options.lostUpload) throw Error("Simulated lost reply");
      return Response.json({ id: fileId });
    }
    if (!reader || !uploaded) return new Response(null, { status: 404 });
    if (url.searchParams.get("alt") === "media") {
      calls.push("download");
      return new Response(options.corrupt ? Buffer.alloc(uploaded.length, 7) : uploaded);
    }
    calls.push("metadata");
    metaReads++;
    return Response.json({ id: fileId, parents: [state.folder], trashed: false, size: String(uploaded.length),
      sha256Checksum: fileProof(uploaded).sha256, headRevisionId: options.moved && metaReads > 1 ? revision + "-changed" : revision,
      mimeType: body.mimeType, capabilities: { canDownload: true } });
  };
  const drive = createDriveCopy({ folderId, writeCredential: async () => "synthetic-writer",
    readCredential: async () => "synthetic-reader", request });
  return { drive, calls, state };
}

test("reserves the file once and reconciles a lost upload by downloading the same bytes independently", async t => {
  const { drive, calls } = provider({ lostUpload: true });
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "recovery-drive-test-"));
  t.after(() => {
    const root = path.resolve(os.tmpdir()) + path.sep;
    if (!path.resolve(directory).startsWith(root + "recovery-drive-test-")) throw Error("LAB_TEST_PATH_INVALID");
    fs.rmSync(directory, { force: true, recursive: true });
  });
  const operation = { id: "catalog_test", directory, driveFolder: folderId, verifyDirectory() {} };
  const encrypted = Buffer.from("synthetic encrypted archive bytes");
  fs.writeFileSync(path.join(directory, "sealed.7z"), encrypted);
  const seal = fileProof(encrypted);
  const proof = await readDriveCopy(operation, seal, drive, true);
  assert.equal(proof.provenance, "VERIFIED_DRIVE_DOWNLOAD");
  assert.equal(proof.sha256, seal.sha256);
  assert.deepEqual(await readDriveCopy(operation, seal, drive), proof);
  assert.deepEqual(calls, ["reserve", "session", "upload", "metadata", "download", "metadata", "metadata", "download", "metadata"]);
});

for (const options of [{ corrupt: true }, { moved: true }]) {
  test("rejects corrupted download or drifted Drive revision: " + Object.keys(options).join(), async () => {
    const { drive } = provider(options);
    const fixture = Buffer.from("encrypted synthetic data");
    const id = await drive.reserve();
    await drive.upload(id, "fixture_id", fixture);
    await assert.rejects(() => drive.download(id, fileProof(fixture)), /LAB_INDEPENDENT_CIPHER_MISMATCH/);
  });
}

test("rejects the wrong parent and never sends an upload to a foreign session URL", async () => {
  const fixture = Buffer.from("synthetic ciphertext");
  const scenario = provider({ foreignUpload: true });
  await assert.rejects(() => scenario.drive.upload(fileId, "fixture_id", fixture), /LAB_DRIVE_UPLOAD_LOCATION_UNVERIFIED/);
  assert.deepEqual(scenario.calls, ["session"]);
  const moved = provider();
  await moved.drive.upload(fileId, "fixture_id", fixture);
  moved.state.folder = "unapproved_folder";
  await assert.rejects(() => moved.drive.download(fileId, fileProof(fixture)), /LAB_DRIVE_FILE_UNVERIFIED/);
  assert.equal(moved.calls.includes("download"), false);
});

test("stages one synced ciphertext and accepts only a matching independent cloud readback", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "recovery-sync-test-"));
  const synchronizedFolder = path.join(root, "Report & Track Development Test Backups");
  const directory = path.join(root, "operation");
  fs.mkdirSync(synchronizedFolder);
  fs.mkdirSync(directory);
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const encrypted = Buffer.from("synthetic 7z ciphertext");
  const seal = fileProof(encrypted);
  const permissions = [{ type: "user", role: "owner" }];
  const operation = { id: "catalog_test", directory, driveFolder: folderId, verifyDirectory() {} };
  fs.writeFileSync(path.join(directory, "sealed.7z"), encrypted);
  let downloads = 0, remote = [];
  const session = {
    folder: async id => ({ id, name: path.basename(synchronizedFolder), trashed: false, permissions, canAddChildren: true }),
    findFile: async () => remote,
    download: async id => {
      assert.equal(id, fileId);
      downloads++;
      return Buffer.from(encrypted);
    },
  };
  const makeDrive = () => createSyncedDevtestDriveCopy({ folderId, synchronizedFolder, session });
  await assert.rejects(() => readDriveCopy(operation, seal, makeDrive(), true), /LAB_DRIVE_SYNC_PENDING_OR_AMBIGUOUS/);
  assert.deepEqual(fs.readdirSync(synchronizedFolder), ["catalog_test.7z"]);
  assert.equal(downloads, 0);
  remote.push({ id: fileId, revision, name: "catalog_test.7z", parents: [folderId], trashed: false, canDownload: true,
    permissions, size: seal.bytes, sha256: seal.sha256 });
  const proof = await readDriveCopy(operation, seal, makeDrive());
  assert.equal(proof.fileId, fileId);
  assert.equal(proof.revision, revision);
  assert.equal(proof.sha256, seal.sha256);
  assert.equal(downloads, 1);
  remote.push({ ...remote[0], id: fileId + "_duplicate" });
  await assert.rejects(() => readDriveCopy(operation, seal, makeDrive()), /LAB_DRIVE_SYNC_PENDING_OR_AMBIGUOUS/);
  assert.equal(downloads, 1);
});

test("rejects an assisted download on the synchronization drive before using any metadata", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "recovery-assisted-drive-test-"));
  try {
    assert.throws(() => createAssistedDevtestDriveCopy({ folderId, handoffDirectory: root,
      synchronizedFolder: path.join(root, "Report & Track Development Test Backups") }),
    /LAB_DRIVE_HANDOFF_MUST_BE_OUTSIDE_SYNC/);
    assert.deepEqual(fs.readdirSync(root), []);
  } finally { fs.rmdirSync(root); }
});

test("refuses a broadly shared folder before uploading ciphertext", async () => {
  const { drive, calls } = provider({ publicFolder: true });
  await assert.rejects(() => drive.upload(fileId, "fixture_id", Buffer.from("synthetic")), /LAB_DRIVE_PRIVATE_ACCESS_UNVERIFIED/);
  assert.deepEqual(calls, []);
});

for (const migration of [false, true]) test(
  "paired release uses the actual Recovery Engine and a simulated independent Drive download" + (migration ? " with migration" : ""), {
  skip: process.env.RECOVERY_CATALOG_DOCKER !== "1" && "requires the prepared synthetic Docker lab",
  timeout: 420_000,
}, async t => {
  const { releaseModule } = require("./profiles.cjs");
  if (process.env.RECOVERY_CATALOG_REUSE_PHASE21_LAB === "1") {
    // The existing Docker worker is pinned to the original Phase 2.1 checkout.
    // Reuse only its verified lab connector, with the exact same worker and S3 helper.
    const sibling = path.resolve(__dirname, "../../../release-recovery-phase2/tools/recovery-engine");
    for (const file of ["s3-worker.cjs", "helpers/s3.cjs"]) {
      const sourceCode = root => fs.readFileSync(path.join(root, file), "utf8").replace(/\r\n/g, "\n");
      assert.equal(sourceCode(sibling), sourceCode(__dirname), "Docker fixture source differs: " + file);
    }
    const source = require.resolve(path.join(sibling, "lab.cjs"));
    require(source);
    require.cache[require.resolve("./lab.cjs")] = require.cache[source];
  }
  const { createCatalogRecovery } = require("./catalog-recovery.cjs");
  const { CatalogReleaseCoordinator } = releaseModule("catalog-release-coordinator");
  const { createOperationalReleaseCatalog } = releaseModule("operational-release-catalog");
  const { createApiRuntimeSimulation } = releaseModule("api-maintenance-runtime");
  const { DevtestApprovalStore } = releaseModule("devtest-approval-store");
  const targetId = "development-test";
  const schema = { origin: "LEGACY", version: migration ? 22 : 23 };
  const baseline = { apiSha: "1".repeat(40), webSha: "2".repeat(40), schema };
  const candidate = { apiSha: "3".repeat(40), webSha: "4".repeat(40), schema: { ...schema, version: 23 } };
  const manifest = { version: 2, releaseId: "docker-drive-lab", title: "Synthetic checkpoint", description: "Isolated paired update",
    repository: "BogdanCruceru/barrels-hub", targetId, ref: `refs/heads/candidate/api/${targetId}/lab`,
    sourceSha: candidate.apiSha, serviceRefs: { WEB: `refs/heads/candidate/web/${targetId}/lab` }, baseline, candidate,
    migration: migration ? { versions: [23] } : null,
    updateClass: migration ? "PROTECTED_MIGRATION_OR_DATA_CHANGE" : "API_AND_WEB", affectedServices: ["API", "WEB"], rollback: baseline,
    compatibilityProfile: migration ? "PROTECTED_REVIEW_V1" : "API_WEB_REVIEW_V1",
    recoveryProfile: migration ? "PROTECTED_CHECKPOINT_V1" : "CODE_ROLLBACK_V1",
    postChecks: ["API_READY", "WEB_ASSETS", ...(migration ? ["SCHEMA_LEDGER"] : [])],
    evidenceRefs: { recovery: "local-checkpoint", compatibility: "synthetic-compatibility", ...(migration ? { migration: "synthetic-rehearsal" } : {}) } };
  const catalog = createOperationalReleaseCatalog(async location => ({ ...location, revision: "a".repeat(40),
    contents: JSON.stringify({ version: 1, offers: [{ id: manifest.releaseId, manifest }] }) }));
  const resolveOffer = () => catalog.prepareApi(targetId, manifest.releaseId);
  const prepared = await resolveOffer();
  const offer = prepared?.offer;
  assert.ok(offer);
  const instanceId = randomUUID();
  const configurationHash = "5".repeat(64);
  const { drive, calls } = provider({ lostUpload: true });
  let observedRecovery, recoveryError;
  const engine = createCatalogRecovery({ manifest, drive, inspectConfiguration: async key => {
    assert.equal(key, targetId);
    return configurationHash;
  }, custody: async () => ({ state: "CONFIRMED", password: "synthetic-test-only", confirmation: "synthetic-test-only" }) });
  const recovery = { ...engine, async submit(phase, valid) {
    try { observedRecovery = await engine.submit(phase, valid); return observedRecovery; }
    catch (error) { recoveryError = error.message; throw error; }
  } };
  const apiBaseline = { deploymentId: randomUUID(), instanceId, apiSha: baseline.apiSha,
    webDeploymentId: randomUUID(), webSha: baseline.webSha, configurationHash, image: "sha256:" + "6".repeat(64),
    process: { kind: "RAILWAY_NATIVE_V1", instanceId }, storageObjects: 5 };
  const runtime = createApiRuntimeSimulation(apiBaseline, { catalog: offer });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "barrels-catalog-lab-"));
  const journalPath = path.join(root, "catalog-lab.sqlite");
  let store = DevtestApprovalStore.openCatalogLaboratory(journalPath);
  t.after(() => {
    try { store.close(); }
    finally {
      if (!path.resolve(root).startsWith(path.resolve(os.tmpdir()) + path.sep + "barrels-catalog-lab-"))
        throw Error("LAB_TEST_PATH_INVALID");
      fs.rmSync(root, { force: true, recursive: true });
    }
  });
  let journal = store.apiOnly();
  journal.enable("ENABLE_API_JOURNAL_V1");
  const observations = new Map(), webCalls = [];
  const { exerciseCatalogWebExactSha, createExactShaHttpTestDouble } = releaseModule("railway-exact-sha-http");
  const { approvedWebOnlyTarget } = releaseModule("approved-read-only-targets");
  const target = approvedWebOnlyTarget(targetId);
  let webReceipt;
  const transport = {
    async assessRestore(phase) {
      const { operationId, claimId, targetId, manifestDigest, configurationHash, checkpointReceipt } = phase;
      const observed = { operationId, claimId, targetId, manifestDigest, configurationHash, checkpointReceipt,
        observedDataDigest: phase.checkpointDataDigest, writerFenceId: randomUUID(), scope: "POSTGRES_AND_PRIVATE_STORAGE", exclusive: true };
      observations.set("restore-admission", observed);
      return observed;
    },
    async submit(phase, _valid, restoreAdmission, recordDeployment) {
      webCalls.push(phase.step);
      if (phase.step === "MIGRATE" || phase.step === "RESTORE_SCHEMA") {
        observations.set(phase.claimId, { ...phase, evidence: { schemaObservation: { schema: phase.revision.schema,
          ledger: Array.from({ length: phase.revision.schema.version }, (_, index) => index + 1) },
          checkpointReceipt: phase.checkpointReceipt, writerFenceId: phase.step === "MIGRATE" ?
            phase.checkpointWriterFenceId : restoreAdmission.writerFenceId,
          ...(phase.step === "RESTORE_SCHEMA" ? { restoredDataDigest: phase.checkpointDataDigest } : {}) } });
        return;
      }
      const deploymentId = randomUUID();
      if (phase.step === "WEB" || phase.step === "WEB_ROLLBACK") {
        const reply = { kind: "response", status: 200, body: JSON.stringify({ data: { serviceInstanceDeployV2: deploymentId } }) };
        const identity = { kind: "response", status: 200, body: JSON.stringify({ data: { projectToken:
          { projectId: target.projectId, environmentId: target.environmentId } } }) };
        const http = createExactShaHttpTestDouble(reply, identity);
        const response = await exerciseCatalogWebExactSha(offer, phase.step === "WEB_ROLLBACK", http, async () => true);
        assert.equal(response.deploymentId, deploymentId);
        assert.equal(http.calls().length, 1);
      }
      recordDeployment(deploymentId);
      const receipt = { ...phase, evidence: { deploymentId, authenticated: true } };
      if (!migration && phase.step === "WEB") webReceipt = receipt;
      else observations.set(phase.claimId, receipt);
    },
    async revalidateWriters(phase, expected) {
      return phase.step === "RESTORE_SCHEMA" && observations.get("restore-admission")?.writerFenceId === expected;
    },
    async observe(phase, deploymentId, restoreFenceId) {
      const observed = observations.get(phase.claimId);
      if (observed?.evidence.deploymentId) assert.equal(deploymentId, observed.evidence.deploymentId);
      if (phase.step === "RESTORE_SCHEMA") assert.equal(restoreFenceId, observed?.evidence.writerFenceId);
      return observed;
    },
    trusted(observation) { return [...observations.values()].includes(observation); },
  };
  const currentOffer = async () => {
    const current = await resolveOffer();
    return current?.revision === prepared.revision && current.offer.manifestDigest === offer.manifestDigest;
  };
  let coordinator = new CatalogReleaseCoordinator(journal, runtime.runtime, offer, transport, recovery, currentOffer);
  const review = await coordinator.prepare(() => true);
  assert.equal(review.state, "REVIEW_REQUIRED");
  const result = await coordinator.confirm(review.challenge, "API_NATIVE_UPDATE_AND_RECOVERY_LIMITS_ACCEPTED", () => true);
  assert.ok(observedRecovery, "Protected restore evidence missing: " + (recoveryError ?? result.reason));
  if (!migration) {
    assert.equal(result.reason, "WEB_UNVERIFIED");
    assert.ok(webReceipt);
    store.close();
    const child = String.raw`
      const fs=require('node:fs'),path=require('node:path');
      const mod=name=>require(path.join(process.cwd(),'apps/api/dist/update-manager',name+'.js'));
      const input=JSON.parse(fs.readFileSync(0,'utf8'));
      const offer=mod('catalog-api-release').catalogApiRelease(input.manifest);
      const store=mod('devtest-approval-store').DevtestApprovalStore.openCatalogLaboratory(input.journalPath);
      const runtime=mod('api-maintenance-runtime').createApiRuntimeSimulation(input.apiBaseline,{catalog:offer});
      let submissions=0;
      const transport={
        async submit(){submissions++;throw Error('Replay blocked');},
        async observe(phase,deploymentId){return phase.claimId===input.webReceipt.claimId&&
          deploymentId===input.webReceipt.evidence.deploymentId?input.webReceipt:null;},
        trusted(observation){return observation===input.webReceipt;}
      };
      const coordinator=new (mod('catalog-release-coordinator').CatalogReleaseCoordinator)(
        store.apiOnly(),runtime.runtime,offer,transport,transport,async()=>true);
      (async()=> {
        try {
          const result=await coordinator.resumePending(()=>true);
          console.log(JSON.stringify({state:result[0]?.state,submissions,apiCalls:runtime.calls()}));
        } finally {store.close();}
      })().catch(()=>{process.exitCode=1;});
    `;
    const restarted = JSON.parse(execFileSync(process.execPath, ["-e", child], {
      cwd: path.resolve(__dirname, "../.."), encoding: "utf8", timeout: 15_000,
      input: JSON.stringify({ journalPath, manifest, apiBaseline, webReceipt }),
    }));
    assert.deepEqual(restarted, { state: "VERIFIED_SUCCESS", submissions: 0, apiCalls: [] });
    store = DevtestApprovalStore.openCatalogLaboratory(journalPath);
    journal = store.apiOnly();
    coordinator = new CatalogReleaseCoordinator(journal, runtime.runtime, offer, transport, recovery, currentOffer);
  } else assert.equal(result.state, "VERIFIED_SUCCESS");
  assert.equal(observedRecovery.evidence.archiveSha256, observedRecovery.evidence.downloadSha256);
  assert.deepEqual(calls, ["reserve", "session", "upload", "metadata", "download", "metadata"]);
  assert.equal(runtime.calls().filter(call => call === "DISPATCH").length, 1);
  assert.equal((await coordinator.confirmRollback(result.id, "CATALOG_ROLLBACK_CONFIRMED", () => true)).state, "ROLLED_BACK");
  assert.deepEqual(webCalls, migration
    ? ["MIGRATE", "WEB", "WEB_ROLLBACK", "RESTORE_SCHEMA", "API_ROLLBACK"]
    : ["WEB", "WEB_ROLLBACK", "API_ROLLBACK"]);
});

test("uses a saved Drive grant after process recreation and refreshes only on provider expiry", async () => {
  const grant = { folderId, clientId:"synthetic.apps.googleusercontent.com", clientSecret:"synthetic-client-secret",
    refreshToken:"synthetic-refresh-token" };
  let saved, now = 1000, refreshes = 0, allow = true, scope = "https://www.googleapis.com/auth/drive.file";
  const vault = { load: async () => saved, save: async value => { saved = value; }, withLock: async action => action() };
  const request = async (target, options) => {
    const url = new URL(target);
    assert.equal(options.redirect, "error");
    if (url.origin === "https://oauth2.googleapis.com") {
      assert.equal(url.pathname, "/token");
      assert.equal(options.body.get("grant_type"), "refresh_token");
      assert.equal(options.body.get("refresh_token"), grant.refreshToken);
      refreshes++;
      return Response.json({ access_token: "fixture-" + refreshes, expires_in: 30, token_type: "Bearer", scope });
    }
    assert.equal(url.origin, "https://www.googleapis.com");
    assert.equal(options.headers.authorization, "Bearer fixture-" + refreshes);
    if (url.pathname.endsWith("/permissions")) return Response.json({ permissions: [{ type: "user", role: "owner" }] });
    return Response.json({ id: folderId, name: "Report & Track Development Test Backups", trashed: false,
      mimeType: "application/vnd.google-apps.folder", capabilities: { canAddChildren: allow } });
  };
  const options = { vault, request, now: () => now };
  await assert.rejects(() => createSavedDevtestDriveCopy(options), /LAB_DRIVE_GRANT_REQUIRED/);
  assert.equal(refreshes, 0);
  const first = await createSavedDevtestDriveCopy({ ...options, grantInput: JSON.stringify(grant) });
  await Promise.all([first.checkFolder(), first.checkFolder()]);
  assert.equal(refreshes, 1);
  const restarted = await createSavedDevtestDriveCopy(options);
  await restarted.checkFolder();
  assert.equal(refreshes, 2);
  now += 30_000;
  await restarted.checkFolder();
  assert.equal(refreshes, 3);

  allow = false;
  const previous = saved, replacement = { ...grant, clientSecret: "replacement" };
  await assert.rejects(() => createSavedDevtestDriveCopy({ ...options, grantInput: JSON.stringify(replacement) }), /LAB_DRIVE_FOLDER_UNVERIFIED/);
  assert.equal(saved, previous);
  scope = "https://www.googleapis.com/auth/drive";
  const broad = await createSavedDevtestDriveCopy(options);
  await assert.rejects(() => broad.checkFolder(), /LAB_DRIVE_GRANT_UNAVAILABLE/);
});
