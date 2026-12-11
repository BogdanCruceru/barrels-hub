"use strict";
const assert = require("node:assert/strict");
const { randomInt, randomUUID } = require("node:crypto");
const { createServer } = require("node:http");
const { readFile } = require("node:fs/promises");
const { extname, isAbsolute, join, relative, resolve, sep } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");

const [brand, fallbackRoot, candidateRoot] = process.argv.slice(2);
assert.ok(["report-track", "barrel-hub"].includes(brand));
assert.ok([fallbackRoot, candidateRoot, process.env.BH_LAB_PLAYWRIGHT].every(isAbsolute));
const { chromium } = require(process.env.BH_LAB_PLAYWRIGHT);
const sessionName = "block1_test_session";
const syntheticEntry = String(randomInt(1000, 10000));
const syntheticAccess = randomUUID();
const actor = { userId: "11111111-1111-4111-8111-111111111111", displayName: "Staff sintetic",
  roles: ["STAFF"], locationIds: ["eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"] };
const guide = { id: "report-problem", title: "Cum raportez o problemă?", route: "home", steps: ["Alege Raportează o problemă."] };

async function bundle(root) {
  const html = await readFile(join(root, "index.html"), "utf8");
  const asset = pattern => html.match(pattern)?.[1];
  const result = { root, id: asset(/name="pwa-build" content="([^"]+)"/),
    script: asset(/src="(\/assets\/[^"]+\.js)"/), style: asset(/href="(\/assets\/[^"]+\.css)"/) };
  assert.ok(result.id && result.script && result.style);
  assert.match(html, brand === "report-track" ? /<title>Report (?:&amp;|&) Track<\/title>/ : /<title>Barrels? Hub<\/title>/);
  return result;
}

async function origin(initial) {
  let active = initial, logins = 0, refreshed = 0;
  let cookie;
  const attempts = [];
  const server = createServer(async (req, res) => {
    const json = (body, status = 200) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
    try {
      const url = new URL(req.url, "http://127.0.0.1");
      const path = url.pathname;
      res.setHeader("Cache-Control", "no-store");
      if (path.startsWith("/api/v1/")) {
        const headers = req.headers;
        if (path.endsWith("/auth/login") && req.method === "POST") {
          let body = "";
          for await (const chunk of req) body += chunk;
          const input = JSON.parse(body);
          if (input.username !== "synthetic-staff" || input.pin !== syntheticEntry || headers["x-barrels-session"] !== "renewable-v1")
            return json({ error: "auth_invalid" }, 401);
          logins++;
          cookie = randomUUID();
          res.setHeader("Set-Cookie", sessionName + "=" + cookie + "; HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth");
          return json({ accessToken: syntheticAccess, principal: actor });
        }
        if (path.endsWith("/auth/refresh") && req.method === "POST") {
          const matching = cookie && headers.cookie?.split(/;\s*/).includes(sessionName + "=" + cookie);
          if (!matching || headers["x-barrels-session"] !== "renewable-v1") return json({ error: "auth_invalid" }, 401);
          refreshed++;
          return json({ accessToken: syntheticAccess });
        }
        if (req.method !== "GET") { attempts.push(path); return res.writeHead(405).end(); }
        if (path.endsWith("/ready")) return json({ status: "ready", protocols: { problemTriage: "routed-problems-v1", problemTriageWrites: true,
          attachmentDocuments: "pdf-v24", conversationPhotos: "photos-v22", problemAssignment: "scoped-report-assignment-v1" } });
        if (headers.authorization !== "Bearer " + syntheticAccess) return json({ error: "auth_invalid" }, 401);
        if (path.endsWith("/me")) return json(actor);
        if (path.endsWith("/locations")) return json([{ id: actor.locationIds[0], code: "QA", name: "Locație sintetică" }]);
        if (path.includes("attention-overview")) return json({ entries: [], tasks: [], taskActions: [], actionCount: 0, unreadInformationCount: 0 });
        if (path.endsWith("/help/catalog")) return json({ screen: url.searchParams.get("screen") ?? "home", version: "qa",
          contextVersion: "a".repeat(64), generationEnabled: false, suggestions: [guide], guides: [guide],
          operational: { reports: false, suggestions: [] } });
        return json(path.endsWith("summary") ? {} : []);
      }
      const filename = resolve(active.root, "." + (extname(path) ? path : "/index.html"));
      const target = relative(active.root, filename);
      if (target === ".." || target.startsWith(".." + sep) || isAbsolute(target)) return res.writeHead(403).end();
      const types = { ".js": "text/javascript", ".html": "text/html; charset=utf-8", ".css": "text/css",
        ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
      const content = await readFile(filename);
      return res.setHeader("Content-Type", types[extname(filename)] ?? "application/octet-stream").end(content);
    } catch (error) {
      res.writeHead(error.code === "ENOENT" ? 404 : 500).end();
    }
  });
  await new Promise((ok, fail) => server.once("error", fail).listen(0, "127.0.0.1", ok));
  return { url: "http://127.0.0.1:" + server.address().port, select(next) { active = next; },
    evidence: () => ({ logins, refreshed, attemptedWrites: attempts.length }),
    close: () => new Promise(ok => server.close(ok)),
  };
}

async function main() {
  const [fallback, candidate] = await Promise.all([bundle(fallbackRoot), bundle(candidateRoot)]);
  assert.notEqual(fallback.id, candidate.id);
  assert.notEqual(fallback.script, candidate.script);
  const local = await origin(fallback);
  const errors = [], wrongMime = [];
  const args = ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"];
  let browser, ctx, page;
  let stage = "launch";
  try {
    browser = await chromium.launch({ executablePath: process.env.BH_LAB_CHROME, args });
    ctx = await browser.newContext();
    ctx.setDefaultTimeout(16000);
    await ctx.route("**/*", route => new URL(route.request().url()).origin === local.url ? route.continue() : route.abort());
    const make = async () => {
      const page = await ctx.newPage();
      page.on("pageerror", error => errors.push(error.name));
      page.on("response", response => {
        if (new URL(response.url()).pathname.startsWith("/assets/") && response.url().endsWith(".js") &&
            !response.headers()["content-type"]?.includes("javascript")) wrongMime.push(response.status());
      });
      return page;
    };
    const expectBuild = (page, id) => page.waitForFunction(
      wanted => document.querySelector('meta[name="pwa-build"]')?.content === wanted && !!document.querySelector(".topbar-brand"),
      id, { timeout: 35000 });
    page = await make();
    stage = "login";
    await page.goto(local.url + "/");
    await page.getByLabel("Nume utilizator", { exact: true }).fill("synthetic-staff");
    await page.getByLabel("PIN", { exact: true }).fill(syntheticEntry);
    await page.getByRole("button", { name: "Intră în aplicație" }).click();
    const reportLink = () => page.getByRole("link", { name: /Raporteaz. o problem/ });
    await reportLink().waitFor();
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => null));
    stage = "initial session refresh";
    await page.reload();
    await expectBuild(page, fallback.id);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    for (const [prior, next, phase] of [[fallback, candidate, "update"], [candidate, fallback, "rollback"]]) {
      stage = phase + " initial page";
      await expectBuild(page, prior.id);
      await reportLink().click();
      const title = page.getByLabel("Titlu", { exact: true });
      const description = page.getByLabel(/^Descriere/);
      const draft = "Ciornă sintetică " + phase;
      await title.fill(draft);
      await description.fill(draft + " detalii");
      stage = phase + " waiting with draft";
      local.select(next);
      assert.equal((await fetch(local.url + prior.script)).status, 404);
      const cached = await page.evaluate(async path => (await fetch(path)).headers.get("content-type"), prior.script);
      assert.match(cached, /javascript/);
      await page.evaluate(async () => { const registration = await navigator.serviceWorker.ready; await registration.update(); });
      await page.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting);
      await delay(3500);
      await expectBuild(page, prior.id);
      assert.equal(await title.inputValue(), draft);
      assert.equal(await description.inputValue(), draft + " detalii");
      stage = phase + " natural activation after clean close";
      await title.fill("");
      await description.fill("");
      await page.getByRole("link", { name: "Acasă", exact: true }).first().click();
      await page.waitForURL(local.url + "/");
      // Closing the last clean client permits the worker to activate through its native lifecycle.
      await page.close();
      await delay(800);
      page = await make();
      await page.goto(local.url + "/");
      await expectBuild(page, next.id);
      stage = phase + " reload and reopen";
      await page.reload();
      await expectBuild(page, next.id);
      await page.close();
      page = await make();
      await page.goto(local.url + "/");
      await expectBuild(page, next.id);
      await reportLink().waitFor();
      assert.equal(await page.evaluate(() => localStorage.getItem("barrels.accessToken")), null);
      console.log(JSON.stringify({ brand, phase, passed: true, sourceBuild: prior.id, targetBuild: next.id,
        origin404: true, cachedJS: true, draftProtected: true, renewableSession: true, activation: "last_clean_client_closed" }));
    }
    await page.getByRole("button", { name: "Asistent AI", exact: true }).click();
    const panel = page.getByRole("dialog", { name: "Asistent AI", exact: true });
    await panel.getByText("Ghidurile aplicației", { exact: true }).waitFor();
    assert.equal(await panel.getByRole("textbox").count(), 0);
    assert.deepEqual(errors, []);
    assert.deepEqual(wrongMime, []);
    const evidence = local.evidence();
    assert.equal(evidence.logins, 1);
    assert.ok(evidence.refreshed >= 3);
    assert.equal(evidence.attemptedWrites, 0);
    console.log(JSON.stringify({ brand, ...evidence, generationEnabled: false, runtimeErrors: errors.length, wrongModuleMime: wrongMime.length }));
  } catch (error) {
    const state = await page?.evaluate(async () => ({
      matchedBuild: document.querySelector('meta[name="pwa-build"]')?.content,
      signedIn: !!document.querySelector(".topbar-brand"),
      path: location.pathname,
      hasBlockingUi: !!document.querySelector('form,input,textarea,select,[data-pwa-draft="true"],[aria-busy="true"]'),
      windowLocks: (await navigator.locks?.query())?.held?.filter(lock => lock.name?.includes("pwa")).length,
      waiting: !!(await navigator.serviceWorker.getRegistration())?.waiting,
    })).catch(() => undefined);
    console.error(JSON.stringify({ stage, state, ...local.evidence(), runtimeErrors: errors, wrongModuleMime: wrongMime }));
    throw error;
  } finally { await ctx?.close(); await browser?.close(); await local.close(); }
}

main().catch(error => { console.error(error.name, error.message); process.exitCode = 1; });
