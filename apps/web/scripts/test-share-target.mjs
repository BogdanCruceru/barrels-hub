// Real Chromium, production Web builds and the existing synthetic Release B lab.
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { createServer, request as proxyRequest } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { extname, resolve, sep } from "node:path";
import { spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.BH_BROWSER_PLAYWRIGHT_MODULE || "playwright");
const { pdf, login, request } = require("../../../tools/release-b-lab/verify.cjs");
const sharp = createRequire(new URL("../../api/package.json", import.meta.url))("sharp");
const roots = process.argv.slice(2).map(dir => resolve(dir));
assert.equal(roots.length, 3, "pass Barrels Hub, next Barrels Hub and Report & Track build directories");
assert.match(process.env.BH_LAB_PIN ?? "", /^\d{4}$/);
assert.match(process.env.BH_SHARE_LAB_DB_CONTAINER ?? "", /^barrels-[a-z0-9-]+-source-db-1$/);
const evidence = resolve(process.env.BH_SHARE_ARTIFACTS);
await mkdir(evidence, { recursive: true });

const origin = "http://127.0.0.1:59112";
const storage = "http://127.0.0.1:59110";
const fixture = "/share-fixture.html";
const mime = new Map([
  [".html", "text/html"], [".js", "text/javascript"], [".css", "text/css"], [".png", "image/png"],
  [".svg", "image/svg+xml"], [".ico", "image/x-icon"], [".webmanifest", "application/manifest+json"],
]);
const manifests = await Promise.all(roots.map(async root => JSON.parse(await readFile(resolve(root, "manifest.webmanifest"), "utf8"))));
assert.deepEqual(manifests.map(manifest => manifest.name), ["Barrels Hub", "Barrels Hub", "Report & Track"]);
for (const manifest of manifests) {
  for (const key of ["id", "scope", "start_url"]) assert.equal(manifest[key], "/");
  assert.equal(manifest.share_target.action, "/share-target");
  assert.equal(manifest.share_target.method, "POST");
  assert.equal(manifest.share_target.enctype, "multipart/form-data");
  assert.equal(manifest.share_target.params.files[0].name, "files");
  assert.ok(manifest.share_target.params.files[0].accept.includes("application/pdf"));
}

const run = randomUUID().slice(0, 6);
const tasks = {
  allowed: { id: randomUUID(), title: "Verifică pompa din zona de lucru " + run },
  history: { id: randomUUID(), title: "Task disponibil numai în istoric " + run },
};

function seedTasks() {
  // The target and synthetic actor are checked before this fixture inserts any rows.
  const rows = Object.entries(tasks).map(([access, task]) => {
    const requestId = randomUUID();
    const code = "SHARE-" + task.id.slice(0, 7).toUpperCase();
    return `
      INSERT INTO work_requests (id,reporter_id,idempotency_key,payload,created_at,updated_at)
      VALUES ('${requestId}',actor,'${requestId}',jsonb_build_object(
        'id','${requestId}','code','${code}','kind','PROBLEM_REPORT','status','ASSIGNED','locationId',location,
        'reporterId',actor,'reporterName','lab-dept','title','${task.title}','description','Probă sintetică',
        'createdAt',now(),'updatedAt',now()),now(),now());
      assignee := ${access === "allowed" ? "actor" : "peer"};
      INSERT INTO tasks (id,source_request_id,assignee_id,location_id,payload,created_at,updated_at)
      VALUES ('${task.id}','${requestId}',assignee,location,jsonb_build_object(
        'id','${task.id}','code','${code}','status','IN_PROGRESS','locationId',location,'assigneeId',assignee,
        'assigneeName','Test','sourceRequestId','${requestId}','sourceRequestCode','${code}','title','${task.title}',
        'description','Probă sintetică','createdAt',now(),'updatedAt',now()),now(),now());
    `;
  });
  const inserted = spawnSync("docker", [
    "exec", "-i", process.env.BH_SHARE_LAB_DB_CONTAINER, "psql", "-Xq", "-v", "ON_ERROR_STOP=1",
    "-U", "postgres", "-d", "release_b_test",
  ], {
    encoding: "utf8",
    input: `DO $fixture$
      DECLARE actor uuid; peer uuid; location uuid; assignee uuid;
      BEGIN
        IF current_setting('bh103.disposable_cluster', true) IS DISTINCT FROM 'on' THEN RAISE EXCEPTION 'LAB_TARGET'; END IF;
        SELECT id INTO STRICT actor FROM users WHERE employee_code='lab-dept';
        SELECT id INTO STRICT peer FROM users WHERE employee_code='lab-exec';
        SELECT id INTO STRICT location FROM locations WHERE code='RELEASE_B_LAB';
        ${rows.join("\n")}
      END $fixture$;`,
  });
  assert.equal(inserted.status, 0, "could not seed synthetic task fixtures");
}

let build = 0;
let serviceWorkerMisses = 0;
const writes = [];
const server = createServer(async (req, res) => {
  const url = new URL(req.url, origin);
  if (url.pathname === "/share-target" && req.method === "POST") {
    serviceWorkerMisses++;
    req.resume();
    res.writeHead(405, { "Cache-Control": "no-store" }).end();
    return;
  }
  if (url.pathname.startsWith("/api/v1/")) {
    if (req.method === "POST" && !url.pathname.includes("/auth/") && !url.pathname.endsWith("/preferences") &&
        !url.pathname.endsWith("/preview")) writes.push(url.pathname);
    const upstream = proxyRequest({
      hostname: "127.0.0.1", port: 59111, method: req.method, path: req.url, headers: req.headers,
    }, response => { res.writeHead(response.statusCode, response.headers); response.pipe(res); });
    upstream.on("error", () => res.writeHead(502).end());
    req.pipe(upstream);
    return;
  }
  if (url.pathname === fixture) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
      .end("<!doctype html><meta charset=utf-8><title>Fixture de distribuire</title>");
    return;
  }
  const asset = extname(url.pathname) ? url.pathname : "/index.html";
  const file = resolve(roots[build], "." + asset);
  if (!file.startsWith(roots[build] + sep)) { res.writeHead(403).end(); return; }
  try {
    const bytes = await readFile(file);
    res.writeHead(200, { "Content-Type": mime.get(extname(file)) ?? "application/octet-stream", "Cache-Control": "no-store" }).end(bytes);
  } catch { res.writeHead(404).end(); }
});

await new Promise((ok, fail) => server.once("error", fail).listen(59112, "127.0.0.1", ok));
let browser;
let recent;
try {
  const account = await login("lab-dept");
  seedTasks();
  const read = path => request(path, account.accessToken);
  const taskDocuments = (await read("/health/ready")).protocols.attachmentDocuments === "pdf-v24";
  assert.equal((await read("/requests/tasks/" + tasks.history.id + "/timeline?photos=1")).access, "history");
  assert.equal((await read("/requests/tasks/" + tasks.allowed.id + "/timeline?photos=1")).photoUploadEnabled, true);
  const image = async (name, background) => ({
    name, mime: "image/png", data: (await sharp({ create: { width: 240, height: 160, channels: 3, background } })
      .png().toBuffer()).toString("base64"),
  });
  const photo = await image("Recepție.png", "#597a65");
  const secondPhoto = await image("Detaliu raft.png", "#c5a67a");
  const document = { name: "Fișă de verificare.pdf", mime: "application/pdf", data: pdf().toString("base64") };
  const excluded = { name: "Sunet.mp3", mime: "audio/mpeg", data: "YQ==" };
  const oversized = { name: "Document prea mare.pdf", mime: "application/pdf", size: 10 * 1024 * 1024 + 1 };
  browser = await chromium.launch({ executablePath: process.env.BH_BROWSER_EXECUTABLE,
    args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] });
  const pageErrors = [];
  async function context() {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1,
      permissions: ["notifications"],
    });
    await ctx.route("**/*", route => [origin, storage].includes(new URL(route.request().url()).origin)
      ? route.continue() : route.abort());
    ctx.on("page", page => {
      recent = page;
      page.setDefaultTimeout(13_000);
      page.on("pageerror", error => pageErrors.push(error.message));
      page.on("dialog", dialog => { void dialog.accept(); });
    });
    return ctx;
  }

  async function signIn(page, username = "lab-dept") {
    await page.goto(origin);
    await page.getByLabel("Nume utilizator", { exact: true }).fill(username);
    await page.getByLabel("PIN", { exact: true }).fill(process.env.BH_LAB_PIN);
    await page.getByRole("button", { name: "Intră în aplicație" }).click();
    await page.waitForURL(origin + "/");
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    if (!await page.evaluate(() => !!navigator.serviceWorker.controller)) await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  }

  async function share(page, files) {
    await page.evaluate(items => {
      const form = document.createElement("form");
      form.action = "/share-target";
      form.method = "POST";
      form.enctype = "multipart/form-data";
      form.addEventListener("formdata", event => {
        for (const item of items) {
          const bytes = item.size ? new Uint8Array(item.size) : Uint8Array.from(atob(item.data), char => char.charCodeAt(0));
          event.formData.append("files", new File([bytes], item.name, { type: item.mime }));
        }
      });
      document.body.append(form);
      form.submit();
      form.remove();
    }, files);
  }

  async function review(page, label) {
    await page.getByRole("heading", { name: "Importă fișiere", exact: true }).waitFor();
    await page.getByRole("heading", { name: label, exact: true }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }

  const stop = page => page.getByRole("button", { name: "Anulează", exact: true }).click();
  const go = page => page.getByRole("button", { name: "Continuă", exact: true }).click();
  const home = page => page.goto(origin + "/");
  const receive = (page, files) => Promise.all([
    page.getByRole("heading", { name: "Importă fișiere", exact: true }).waitFor(),
    share(page, files),
  ]);
  async function picture(page, file) {
    await page.screenshot({ path: resolve(evidence, file), animations: "disabled" });
  }
  async function choose(page, radio, label, name) {
    await page.getByRole("radio", { name: radio }).check();
    const selector = page.getByRole("combobox", { name: label });
    await selector.click();
    await selector.fill(name);
    await page.locator(".ant-select-dropdown:visible .ant-select-item-option-content")
      .filter({ hasText: name }).click();
    await page.locator(".ant-select-dropdown:visible").waitFor({ state: "hidden" });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "destination must fit the viewport");
  }

  const ctx = await context();
  let page = await ctx.newPage();
  await signIn(page);
  await page.close();
  page = await ctx.newPage();
  await page.goto(origin + fixture);
  await receive(page, [photo, secondPhoto, document, excluded]);
  await review(page, "3 fișiere primite");
  await page.getByText("Un fișier a fost omis.", { exact: false }).waitFor();
  const firstImport = new URL(page.url()).searchParams.get("import");
  assert.ok(firstImport);
  await page.getByRole("button", { name: "Elimină Detaliu raft.png" }).click();
  await review(page, "2 fișiere primite");
  await ctx.setOffline(true);
  await page.getByText("Ești offline.", { exact: false }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Continuă" }).isDisabled(), true);
  await ctx.setOffline(false);
  await review(page, "2 fișiere primite");
  console.log("PASS cold multipart, mixed selection, removal, rejection, offline and reconnect");

  async function createInformare(title, count) {
    const before = writes.length;
    await page.getByRole("radio", { name: "Informare nouă" }).check();
    await go(page);
    await page.waitForURL("**/communications/new");
    await page.getByLabel("Subiect", { exact: true }).fill(title);
    assert.equal(await page.locator(".communication-draft-file").count(), count);
    await page.getByLabel("Toți utilizatorii activi").check();
    const send = page.getByRole("button", { name: /^Trimite către/ });
    await send.waitFor();
    assert.equal(writes.length, before, "no communication draft, reservation or upload before Send");
    await send.click();
    await page.waitForURL(/\/communications\/[0-9a-f-]{36}$/);
    const id = new URL(page.url()).pathname.split("/").at(-1);
    const messages = await read("/communications/" + id + "/messages");
    assert.equal(messages.length, 1);
    assert.equal(messages[0].media.length, count);
    assert.equal(new Set(messages[0].media.map(item => item.id)).size, count);
    return id;
  }

  const title = "Import mixt " + run;
  const firstThread = await createInformare(title, 2);
  await home(page);
  await receive(page, [document]);
  await review(page, "1 fișier primit");
  assert.notEqual(new URL(page.url()).searchParams.get("import"), firstImport);
  const secondThread = await createInformare("Import PDF " + run, 1);
  assert.notEqual(secondThread, firstThread);
  const docs = await read("/communications/" + secondThread + "/media?kind=PDF");
  assert.equal(docs[0].filename, document.name);
  const signed = await read("/communications/" + secondThread + "/media/" + docs[0].id + "/download");
  assert.equal(new URL(signed.url).origin, storage);
  const digest = bytes => createHash("sha256").update(bytes).digest("hex");
  const storedPdf = await fetch(signed.url);
  assert.equal(storedPdf.status, 200);
  assert.equal(digest(Buffer.from(await storedPdf.arrayBuffer())), digest(pdf()));
  console.log("PASS consecutive imports, separate drafts, two persisted publications and PDF integrity");

  await home(page);
  await receive(page, [photo, secondPhoto]);
  await review(page, "2 fișiere primite");
  await choose(page, "Informare existentă", "Alege informarea", title);
  const beforeReply = writes.length;
  await go(page);
  await page.waitForURL(origin + "/communications/" + firstThread);
  await page.getByText("Detaliu raft.png", { exact: true }).waitFor();
  assert.equal(writes.length, beforeReply);
  await page.getByLabel("Mesaj", { exact: true }).fill("Răspuns cu fotografii " + run);
  const replyResponse = page.waitForResponse(response => response.request().method() === "POST" &&
    new URL(response.url()).pathname === "/api/v1/communications/" + firstThread + "/messages");
  await page.getByRole("button", { name: "Trimite", exact: true }).click();
  assert.ok((await replyResponse).ok(), "reply publication must be acknowledged by the API");
  const thread = await read("/communications/" + firstThread + "/messages");
  assert.equal(thread.length, 2);
  assert.equal(thread[1].media.length, 2);
  assert.equal(new Set(thread.flatMap(message => message.media.map(item => item.id))).size, 4);
  console.log("PASS existing communication, first/reply separation and persistence");

  await home(page);
  await receive(page, [photo, secondPhoto, document]);
  await review(page, "3 fișiere primite");
  if (!taskDocuments) {
    assert.equal(await page.getByRole("radio", { name: "Task existent · Conversație" }).isDisabled(), true);
    await page.getByRole("button", { name: "Elimină " + document.name }).click();
    await review(page, "2 fișiere primite");
    console.log("PASS PDF withheld by the actual lab capability; Task persistence exercises photos");
  }
  await choose(page, "Task existent · Conversație", "Alege Taskul", tasks.history.title);
  const beforeTask = writes.length;
  await go(page);
  await page.getByText("Nu poți publica atașamente", { exact: false }).waitFor();
  assert.equal(writes.length, beforeTask);
  await choose(page, "Task existent · Conversație", "Alege Taskul", tasks.allowed.title);
  await picture(page, "01-barrels-import-390.png");
  await go(page);
  await page.waitForURL("**/tasks?taskId=" + tasks.allowed.id + "&conversation=1");
  await page.getByRole("button", { name: "Încarcă fișierele" }).waitFor();
  await page.getByRole("dialog").waitFor();
  await picture(page, "03-conversatie-task-390.png");
  assert.deepEqual(writes.slice(beforeTask).filter(path => path.startsWith("/api/v1/attachments/") ||
    path.endsWith("/conversation")), [], "Task attachment preparation and publication require an explicit action");
  await page.getByRole("button", { name: "Încarcă fișierele" }).click();
  const taskSend = page.getByRole("dialog").getByRole("button", { name: "Trimite", exact: true });
  await page.waitForFunction(() => Array.from(document.querySelectorAll('[role="dialog"] button'))
    .some(button => button.textContent.trim() === "Trimite" && !button.disabled), undefined, { timeout: 45_000 });
  assert.equal(writes.filter(path => path.endsWith("/conversation")).length, 0);
  const taskResponse = page.waitForResponse(response => response.request().method() === "POST" &&
    new URL(response.url()).pathname === "/api/v1/requests/tasks/" + tasks.allowed.id + "/conversation");
  await taskSend.click();
  assert.ok((await taskResponse).ok(), "task message must be acknowledged by the API");
  const timeline = await read("/requests/tasks/" + tasks.allowed.id + "/timeline?history=1&photos=1");
  const taskMessages = timeline.entries.filter(entry => entry.kind === "MESSAGE");
  assert.equal(taskMessages.length, 1);
  assert.equal(taskMessages[0].photos.length, taskDocuments ? 3 : 2);
  assert.equal(new Set(taskMessages[0].photos.map(file => file.id)).size, taskDocuments ? 3 : 2);
  assert.equal((await read("/requests/tasks")).find(task => task.id === tasks.allowed.id).status, "IN_PROGRESS");
  console.log("PASS authorized Task attachments, history-only denial and unchanged Task status");

  await home(page);
  await receive(page, [photo]);
  await review(page, "1 fișier primit");
  await page.getByRole("radio", { name: "Raportează o problemă" }).check();
  await go(page);
  await page.getByText("Selectată", { exact: true }).waitFor();
  const requestTitle = "Sesizare cu fotografie " + run;
  await page.getByLabel("Titlu", { exact: true }).fill(requestTitle);
  await page.getByLabel("Descriere", { exact: true }).fill("Probă sintetică de recepție în Share Target.");
  assert.equal(writes.filter(path => path === "/api/v1/requests").length, 0);
  await page.getByRole("button", { name: "Raportează problema", exact: true }).click();
  await page.waitForURL(/\/requests\?created=/, { timeout: 45_000 });
  const reports = (await read("/requests")).filter(item => item.title === requestTitle);
  assert.equal(reports.length, 1);
  const imageAttachments = await read("/attachments/requests/" + reports[0].id);
  assert.equal(imageAttachments.length, 1);
  assert.equal(imageAttachments[0].status, "AVAILABLE");
  console.log("PASS problem report and persisted attachment");

  await page.goto(origin + "/new?kind=PROBLEM_REPORT");
  const draft = page.getByLabel("Titlu", { exact: true });
  await draft.fill("Ciornă locală existentă");
  await share(page, [document]);
  await page.getByRole("button", { name: "Deschide importul" }).waitFor();
  assert.equal(await draft.inputValue(), "Ciornă locală existentă");
  await page.getByRole("button", { name: "Deschide importul" }).click();
  assert.equal(await draft.inputValue(), "Ciornă locală existentă");
  await draft.fill("");
  await home(page);
  await receive(page, [oversized]);
  await page.getByText("Distribuie fotografii sau documente PDF valide", { exact: false }).waitFor();
  await stop(page);
  console.log("PASS existing draft and oversized-file rejection");

  await receive(page, [photo]);
  await review(page, "1 fișier primit");
  const localUrl = page.url();
  const beforeBuild = await page.locator('meta[name="pwa-build"]').getAttribute("content");
  build = 1;
  await page.evaluate(() => navigator.serviceWorker.ready.then(registration => registration.update()).then(() => undefined));
  await page.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting);
  await delay(800);
  assert.equal(await page.locator('meta[name="pwa-build"]').getAttribute("content"), beforeBuild);
  await stop(page);
  await page.waitForFunction(old => document.querySelector('meta[name="pwa-build"]')?.content !== old, beforeBuild);
  await page.goto(localUrl);
  await page.getByText("Importul nu mai este disponibil.", { exact: false }).waitFor();
  await stop(page);
  console.log("PASS update deferral, cancellation and consumed import");

  const worker = ctx.serviceWorkers().at(-1);
  const cdp = await ctx.newCDPSession(page);
  let registrationId;
  cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
    for (const registration of registrations) {
      if (!registration.isDeleted && registration.scopeURL === origin + "/") registrationId = registration.registrationId;
    }
  });
  await cdp.send("ServiceWorker.enable");
  for (let attempt = 0; attempt < 20 && !registrationId; attempt++) await delay(50);
  assert.ok(registrationId);
  const pushId = randomUUID();
  const pushRoute = "/tasks?taskId=" + tasks.allowed.id + "&conversation=1";
  await cdp.send("ServiceWorker.deliverPushMessage", { origin, registrationId, data: JSON.stringify({
    type: "TASK_CONVERSATION_MESSAGE", v: 1, eventId: pushId, taskId: tasks.allowed.id, url: pushRoute,
  }) });
  const tag = "barrels-push-" + pushId;
  await page.waitForFunction(async key => (await (await navigator.serviceWorker.ready).getNotifications({ tag: key })).length === 1, tag);
  // Headless Chromium cannot tap a system notification. Deliver its actual
  // stored target over the same worker-to-window message used by the click handler.
  await worker.evaluate(async key => {
    const [notification] = await self.registration.getNotifications({ tag: key });
    const [client] = await self.clients.matchAll({ type: "window" });
    client.postMessage({ action: "barrels-open-notification", url: notification.data.url });
    notification.close();
  }, tag);
  await page.waitForURL(origin + pushRoute);
  console.log("PASS Chromium Push delivery and worker-message navigation");

  await home(page);
  await receive(page, [document]);
  await review(page, "1 fișier primit");
  const oldUrl = page.url();
  await page.evaluate(() => localStorage.setItem("barrels.accessToken", "expired-synthetic-token"));
  await page.reload();
  await page.getByRole("link", { name: "Autentificare" }).waitFor();
  assert.equal(await page.getByText(document.name, { exact: true }).count(), 0);
  await signIn(page, "lab-staff");
  await page.goto(oldUrl);
  await page.getByText("Importul nu mai este disponibil.", { exact: false }).waitFor();
  await stop(page);
  await page.getByRole("button", { name: "Ieșire", exact: true }).filter({ visible: true }).first().click();
  await page.waitForURL("**/login");
  await page.goto(origin + fixture);
  await receive(page, [document]);
  await page.getByRole("link", { name: "Autentificare" }).waitFor();
  assert.equal(await page.getByText(document.name, { exact: true }).count(), 0);
  assert.equal(await page.evaluate(async () => {
    const keys = await caches.keys();
    const entries = await Promise.all(keys.map(async key => (await (await caches.open(key)).keys()).map(entry => entry.url)));
    return entries.flat().some(url => url.includes("/share-target"));
  }), false);
  await ctx.close();
  console.log("PASS session expiry, account switch, logout and static-cache exclusion");

  // The second Web build enables the existing opt-in. Mock only the refresh
  // transport, then let the real lab API verify /me with its own signed token.
  const renewable = await context();
  await renewable.addInitScript(appOrigin => {
    if (location.origin === appOrigin) localStorage.setItem("barrels.auth.renewable-pilot", "1");
  }, origin);
  let renewals = 0;
  const refreshed = await login("lab-dept");
  await renewable.route(origin + "/api/v1/auth/refresh", route => {
    assert.equal(route.request().headers()["x-barrels-session"], "renewable-v1");
    const accessToken = renewals++ === 0 ? account.accessToken : refreshed.accessToken;
    return route.fulfill({ json: { accessToken } });
  });
  const renewableHome = await renewable.newPage();
  await home(renewableHome);
  await renewableHome.locator(".topbar").waitFor();
  await renewableHome.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  assert.ok(renewals > 0, "build the second Web distribution with renewable pilot support");
  await renewableHome.close();
  const previousRenewals = renewals;
  const resumed = await renewable.newPage();
  await resumed.goto(origin + fixture);
  await receive(resumed, [document]);
  await review(resumed, "1 fișier primit");
  assert.ok(renewals > previousRenewals);
  assert.equal(await resumed.getByText(document.name, { exact: true }).count(), 1);
  assert.equal(await resumed.evaluate(() => localStorage.getItem("barrels.accessToken")), null);
  await stop(resumed);
  await renewable.close();
  console.log("PASS same-account renewal through the existing Web client (refresh transport fixture)");

  build = 2;
  const commercial = await context();
  const branded = await commercial.newPage();
  await signIn(branded);
  await receive(branded, [photo, document]);
  await review(branded, "2 fișiere primite");
  assert.equal(await branded.locator(".share-heading p").textContent(), "Report & Track");
  await branded.getByRole("radio", { name: "Informare nouă" }).check();
  await picture(branded, "02-report-track-import-390.png");
  await commercial.close();

  // A non-intercepted POST reaches only the Web fallback.
  const responseWithoutWorker = (await fetch(origin + "/share-target", { method: "POST", body: new FormData() })).status;
  assert.equal(responseWithoutWorker, 405);
  assert.equal(serviceWorkerMisses, 1);
  assert.deepEqual(pageErrors, []);
  console.log("PASS both brands, no intercepted POST on the network and no page errors");
} catch (error) {
  if (recent && !recent.isClosed()) {
    await recent.screenshot({ path: resolve(evidence, "share-probe-failure.png") }).catch(() => undefined);
  }
  throw error;
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(ok => server.close(ok));
}
