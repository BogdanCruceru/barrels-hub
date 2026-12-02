"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const { createServer } = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("../../apps/api/node_modules/playwright-core");
const { makeCatalogFixture } = require("../../apps/api/dist/update-manager/release-catalog-fixtures.js");

const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const type = new Map([
  [".html", "text/html"], [".js", "text/javascript"], [".css", "text/css"], [".png", "image/png"],
  [".svg", "image/svg+xml"], [".ico", "image/x-icon"], [".webmanifest", "application/manifest+json"],
]);
const referenceTitle = "Sinteză";
const candidateTitle = "Privire de ansamblu";
async function bounded(promise, message, ms = 10_000) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(Error(message)), ms);
  })]); } finally { clearTimeout(timer); }
}

function build(root, output, phase, fixtureFiles) {
  const app = path.join(root, "apps/web");
  for (const file of fixtureFiles) {
    const destination = path.join(root, file.filename);
    fs.writeFileSync(destination, phase === "baseline" ? file.baselineContents : file.contents);
  }
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^VITE_/i.test(key)));
  env.VITE_BRAND_PROFILE = "report-track";
  env.VITE_API_URL = "/api/v1";
  function run(args) {
    const result = spawnSync(process.execPath, args, { cwd: app, env, stdio: "inherit", windowsHide: true });
    if (result.status !== 0 || result.error) throw Error("REPORT_TRACK_BUILD_FAILED");
  }
  run(["node_modules/typescript/bin/tsc", "-b", "--force"]);
  run(["node_modules/vite/bin/vite.js", "build", "--outDir", output]);
}

function readBundle(root) {
  const files = new Map();
  for (const entry of fs.readdirSync(root, { withFileTypes: true, recursive: true })) {
    const file = path.join(entry.parentPath, entry.name);
    if (entry.isSymbolicLink()) throw Error("BUILD_REPARSE_POINT");
    if (entry.isFile()) files.set("/" + path.relative(root, file).split(path.sep).join("/"), fs.readFileSync(file));
  }
  const index = files.get("/index.html").toString();
  const assets = [...index.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)].map(match => match[1]);
  assert.ok(assets.some(asset => asset.endsWith(".js")));
  assert.ok(assets.some(asset => asset.endsWith(".css")));
  const manifest = JSON.parse(files.get("/manifest.webmanifest").toString());
  assert.equal(manifest.name, "Report & Track");
  assert.ok(manifest.icons.every(icon => files.has("/" + icon.src.replace(/^\//, ""))));
  const sw = files.get("/sw.js").toString();
  assert.ok(!sw.includes("__WB_MANIFEST"));
  for (const asset of assets) assert.ok(files.has(asset) && sw.includes(asset.slice(1)));
  return { files, assets, manifest: manifest.name, swSha256: sha256(files.get("/sw.js")) };
}

async function exercise(baseline, candidate) {
  let active = baseline;
  let unexpectedMethod = false;
  const missing = new Set(), workerFetches = [];
  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url, "http://127.0.0.1");
    if (pathname.startsWith("/api/")) {
      // Only a local unauthorized fixture response. No API is proxied.
      if (req.method !== "GET" && req.method !== "HEAD" && !pathname.endsWith("/auth/refresh")) unexpectedMethod = true;
      res.writeHead(401, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      return res.end('{"statusCode":401,"message":"Synthetic local session unavailable"}');
    }
    const file = pathname === "/" || pathname === "/login" ? "/index.html" : pathname;
    const bytes = active.files.get(file);
    if (file === "/sw.js") workerFetches.push(bytes ? 200 : 404);
    if (!bytes) { missing.add(pathname); return res.writeHead(404).end(); }
    res.writeHead(200, { "Content-Type": type.get(path.extname(file)) ?? "application/octet-stream", "Cache-Control": "no-store" });
    return res.end(bytes);
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const origin = "http://127.0.0.1:" + server.address().port;
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: path.join(process.env.ProgramFiles || "C:\\Program Files", "Google/Chrome/Application/chrome.exe"),
      chromiumSandbox: true, headless: true, timeout: 15_000,
      args: ["--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
    });
    const context = await browser.newContext();
    await context.route(url => url.origin !== origin, route => route.abort());
    const outside = [], errors = [], workerResponses = [];
    // Audit without intercepting the browser's own worker bootstrap.
    // Chromium's resolver rejects non-loopback hosts.
    context.on("request", request => {
      const url = new URL(request.url());
      if (url.origin !== origin) outside.push(url.origin);
    });
    context.on("response", response => {
      if (new URL(response.url()).pathname === "/sw.js") workerResponses.push(response.status());
    });
    async function open(title, spacing, expected) {
      console.log("REPORT_TRACK_BROWSER_OPEN " + title);
      const page = await context.newPage();
      page.on("pageerror", error => errors.push(error.message));
      assert.equal((await page.goto(origin)).status(), 200);
      await page.getByRole("heading", { name: title, exact: true }).waitFor();
      const card = page.locator(".catalog-card");
      assert.equal(await card.evaluate(node => getComputedStyle(node).paddingTop), spacing);
      assert.equal(await page.title(), "Report & Track");
      try {
        await bounded(page.evaluate(async () => {
          await navigator.serviceWorker.register("/sw.js");
          await navigator.serviceWorker.ready;
        }), "PWA_REGISTRATION_TIMEOUT");
        // The first page may have loaded before registration. A normal reopen
        // makes it a controlled client and makes the waiting-worker test meaningful.
        await page.reload({ timeout: 12_000 });
        await page.getByRole("heading", { name: title, exact: true }).waitFor();
        await page.waitForFunction(async assets => {
          const registration = await navigator.serviceWorker.getRegistration();
          if (!navigator.serviceWorker.controller || registration?.active?.state !== "activated" || registration.waiting) return false;
          const cachesForApp = (await caches.keys()).filter(key => key.startsWith("barrels-static-"));
          if (cachesForApp.length !== 1) return false;
          const cache = await caches.open(cachesForApp[0]);
          return (await Promise.all(assets.map(asset => cache.match(new URL(asset, location.origin))))).every(Boolean);
        }, expected.assets, { timeout: 10_000 });
      } catch (error) {
        const details = await Promise.race([page.evaluate(async () => ({
          controller: navigator.serviceWorker.controller?.state,
          registrations: (await navigator.serviceWorker.getRegistrations()).map(reg => ({
            active: reg.active?.state, waiting: reg.waiting?.state, installing: reg.installing?.state,
          })),
          cache: await caches.keys(),
        })), new Promise(resolve => setTimeout(() => resolve("REGISTRATION_DIAGNOSTIC_TIMEOUT"), 2_000))]);
        throw Error("PWA_PRECACHE_NOT_VERIFIED " + JSON.stringify({ title, error: error.message, details, workerResponses, workerFetches, missing: [...missing], errors }));
      }
      console.log("REPORT_TRACK_PRECACHE_OK " + title);
      return page;
    }
    async function promptWithDraft(page, target, oldTitle) {
      const username = page.getByLabel("Nume utilizator");
      await username.fill("synthetic-draft");
      active = target;
      // Registration update checks the real built worker served from this origin.
      await bounded(page.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        await registration.update();
      }), "PWA_UPDATE_CALL_TIMEOUT");
      await page.getByText("Este disponibilă o versiune nouă a aplicației.", { exact: true }).waitFor({ timeout: 25_000 });
      await page.getByRole("button", { name: "Actualizează", exact: true }).click();
      await page.getByText("Închide formularele după salvare și revino la Acasă pentru actualizare.", { exact: true }).waitFor();
      assert.equal(await username.inputValue(), "synthetic-draft");
      assert.equal(await page.getByRole("heading", { name: oldTitle, exact: true }).count(), 1);
      console.log("REPORT_TRACK_DRAFT_GATE_OK " + oldTitle);
      await page.close();
    }

    let page = await open(referenceTitle, "8px", baseline);
    await promptWithDraft(page, candidate, referenceTitle);
    page = await open(candidateTitle, "12px", candidate);
    await promptWithDraft(page, baseline, candidateTitle);
    page = await open(referenceTitle, "8px", baseline);
    await page.close();
    assert.deepEqual(outside, []);
    assert.deepEqual(errors, []);
    assert.equal(unexpectedMethod, false);
  } finally {
    try { if (browser) await browser.close(); } finally {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  }
}

async function verifyBuilt(directory) {
  const baseline = readBundle(path.join(directory, "baseline")), candidate = readBundle(path.join(directory, "candidate"));
  assert.notEqual(baseline.swSha256, candidate.swSha256);
  await exercise(baseline, candidate);
  const describe = ({ manifest, assets, swSha256 }) => ({ manifest, assets, swSha256 });
  const evidence = { status: "PASS", browser: "isolated Chrome, loopback only", baseline: describe(baseline),
    candidate: describe(candidate), sequence: ["Sinteză 8px", "Privire de ansamblu 12px", "Sinteză 8px"],
    pwa: ["manifest and icons", "precache", "update and rollback detected", "open form blocks update and preserves input", "close/reopen activates artifacts"],
    liveExecution: "NOT_EXECUTED" };
  fs.writeFileSync(path.join(directory, "web-evidence.json"), JSON.stringify(evidence, null, 2) + "\n");
  console.log("REPORT_TRACK_WEB_AND_PWA_PASS " + directory);
}

async function main() {
  const root = path.resolve(process.argv[2] ?? "");
  if (process.argv[3] === "--probe-existing" && /^report-track-build-[a-zA-Z0-9]+$/.test(path.basename(root)) &&
    fs.realpathSync(root) === root) return verifyBuilt(root);
  if (path.basename(root) !== "web-source" || fs.existsSync(path.join(root, ".git")) || fs.realpathSync(root) !== root)
    throw Error("A_FRESH_ARCHIVED_WEB_SOURCE_IS_REQUIRED");
  const directory = fs.mkdtempSync(path.join(path.dirname(root), "report-track-build-"));
  const fixture = makeCatalogFixture("presentation");
  const files = fixture.candidateProof.files;
  fixture.lab?.close();
  const entry = path.join(root, "apps/web/src/main.tsx");
  const start = fs.readFileSync(entry, "utf8");
  const importLine = 'import { App } from "./App";';
  const mountLine = "    <PwaUpdateNotice />";
  assert.equal(start.split(importLine).length, 2);
  assert.equal(start.split(mountLine).length, 2);
  for (const file of files) {
    assert.match(file.filename, /^apps\/web\/src\/components\/presentation\/[a-zA-Z0-9._-]+$/);
    assert.ok(typeof file.baselineContents === "string" && !fs.existsSync(path.join(root, file.filename)));
    fs.mkdirSync(path.dirname(path.join(root, file.filename)), { recursive: true });
  }
  try {
    fs.writeFileSync(entry, start.replace(importLine, importLine + '\nimport OverviewCard from "./components/presentation/OverviewCard";\n' +
      'import "./components/presentation/overview-card.css";').replace(mountLine, "    <OverviewCard />\n" + mountLine));
    build(root, path.join(directory, "baseline"), "baseline", files);
    build(root, path.join(directory, "candidate"), "candidate", files);
  } finally {
    fs.writeFileSync(entry, start);
    for (const file of files) fs.rmSync(path.join(root, file.filename), { force: true });
  }
  await verifyBuilt(directory);
}

const watchdog = setTimeout(() => { console.error("REPORT_TRACK_PROBE_TIMEOUT"); process.exit(1); }, 120_000);
watchdog.unref();
main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => clearTimeout(watchdog));
