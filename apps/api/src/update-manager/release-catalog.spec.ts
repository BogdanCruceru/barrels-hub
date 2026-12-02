import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve, sep } from "node:path";
import { chromium } from "playwright-core";
import { describe, expect, it, vi } from "vitest";
import { createLocalStatusServer } from "./local-status-server";
import { catalogLocation, catalogTarget, createSyntheticReleaseCatalog } from "./release-catalog";
import { makeCatalogFixture } from "./release-catalog-fixtures";
import { releaseDigest } from "./release-manifest";

const boundary = { simulated: true, authorizedToDeploy: false, liveEligibility: "NOT_EVALUATED", execution: "NOT_EXECUTED" };
const fixture = () => makeCatalogFixture("first");
type Fixture = ReturnType<typeof fixture>;
const contentsFor = (id: string, manifest: unknown) => JSON.stringify({ version: 1, offers: [{ id, manifest }] });
const replaceManifest = (data: Fixture, manifest: unknown) => {
  data.blob.contents = contentsFor(data.manifest.releaseId, manifest);
};
const unavailable = { status: "UNKNOWN", operations: [], authorizedToDeploy: false } as const;

async function resultFor({ sources, manifest }: Fixture) {
  const catalog = createSyntheticReleaseCatalog(sources);
  const list = await catalog.list();
  const offer = list.body.offers[0];
  const selection = await catalog.select(manifest.releaseId, list.bindings.get(manifest.releaseId));
  return { offer, selection };
}

describe("synthetic Web release catalog", () => {
  it("uses a separate catalog coordinate and discovers new source tips from data", async () => {
    let current = fixture();
    const readCatalog = vi.fn(async location => current.sources.readCatalog(location));
    const readCandidate = vi.fn(async (ref, commit) => current.sources.readCandidate(ref, commit));
    const catalog = createSyntheticReleaseCatalog({ ...current.sources, readCatalog, readCandidate });
    for (const [scenario, digit] of [["first", "3"], ["second", "4"]] as const) {
      current = makeCatalogFixture(scenario);
      const id = current.manifest.releaseId;
      const list = await catalog.list();
      expect(list.body).toEqual({ instanceId: catalogTarget, status: "AVAILABLE", ...boundary,
        offers: [{ id, title: current.manifest.title, reason: "READY" }] });
      const binding = list.bindings.get(id);
      expect(binding).toEqual({ revision: current.blob.revision, manifestDigest: releaseDigest(current.manifest) });
      expect(await catalog.select(id, binding)).toMatchObject({ ...boundary, id, reason: "READY",
        sha: digit.repeat(40), manifestDigest: binding?.manifestDigest });
      expect(readCatalog).toHaveBeenLastCalledWith(catalogLocation);
      expect(readCandidate).toHaveBeenLastCalledWith(current.manifest.ref, digit.repeat(40));
      expect(current.manifest.ref).not.toBe(catalogLocation.ref);
    }
  });

  it.each([
    ["missing manifest", () => null, "MANIFEST_INVALID"],
    ["invalid version", (data: Fixture) => ({ ...data.manifest, version: 1 }), "MANIFEST_INVALID"],
    ["mismatched id", (data: Fixture) => ({ ...data.manifest, releaseId: "another-offer" }), "MANIFEST_INVALID"],
    ["other instance", (data: Fixture) => ({ ...data.manifest, targetId: "commercial" }), "WRONG_TARGET"],
    ["unsupported profile", (data: Fixture) => ({ ...data.manifest, compatibilityProfile: "API_REVIEW_V1" }), "PROFILE_UNSUPPORTED"],
    ["API update", (data: Fixture) => ({ ...data.manifest, affectedServices: ["API", "WEB"] }), "PROFILE_UNSUPPORTED"],
    ["migration", (data: Fixture) => ({ ...data.manifest, migration: { versions: [24] } }), "PROFILE_UNSUPPORTED"],
    ["rollback drift", (data: Fixture) => ({ ...data.manifest, rollback: data.manifest.candidate }), "PROFILE_UNSUPPORTED"],
    ["missing evidence reference", (data: Fixture) => ({ ...data.manifest, evidenceRefs: {} }), "EVIDENCE_MISSING"],
  ] as const)("blocks %s", async (_case, input, reason) => {
    const data = fixture();
    replaceManifest(data, input(data));
    const { offer, selection } = await resultFor(data);
    expect(offer?.reason).toBe(reason);
    expect(selection).toMatchObject({ ...boundary, reason, sha: null });
  });

  it.each(["repository", "ref", "path", "contents", "revision"] as const)("rejects an invalid catalog %s", async field => {
    const data = fixture();
    const catalog = createSyntheticReleaseCatalog({ ...data.sources,
      readCatalog: async () => ({ ...data.blob, [field]: "unexpected" }) });
    expect((await catalog.list()).body).toMatchObject({ ...boundary, status: "UNKNOWN", offers: [] });
    expect(await catalog.select(data.manifest.releaseId)).toMatchObject({ ...boundary, reason: "NOT_IN_CATALOG" });
  });

  it("blocks an incompatible baseline and stale or missing target observations", async () => {
    const data = fixture();
    const original = data.sources.readTarget;
    const target = original()!;
    const readCandidate = vi.spyOn(data.sources, "readCandidate");
    data.sources.readTarget = () => ({ ...target, revision: { ...target.revision, apiSha: "f".repeat(40) } });
    expect((await resultFor(data)).offer?.reason).toBe("BASELINE_INCOMPATIBLE");
    data.sources.readTarget = () => ({ ...target, observedAt: 0, expiresAt: 30_000 });
    expect((await resultFor(data)).offer?.reason).toBe("OBSERVATION_UNAVAILABLE");
    data.sources.readTarget = () => null;
    expect((await resultFor(data)).offer?.reason).toBe("OBSERVATION_UNAVAILABLE");
    expect(readCandidate).not.toHaveBeenCalled();
  });

  it("blocks missing, expired, tampered, incomplete and contradictory evidence", async () => {
    const data = fixture();
    data.sources.readCandidate = async () => null;
    expect((await resultFor(data)).offer?.reason).toBe("EVIDENCE_MISSING");
    const expired = makeCatalogFixture("first", Date.now() - 2 * 60 * 60_000);
    expect((await resultFor(expired)).offer?.reason).toBe("EVIDENCE_INSUFFICIENT_OR_EXPIRED");

    const original = data.candidateProof;
    const receipt = original.evidence.receipts[0]!;
    const { digest: _, ...evidence } = receipt;
    const incomplete = { ...evidence, data: { ...receipt.data, coverage: ["WEB_BUILD"] } };
    const storage = { ...original.files[0]!, filename: "apps/api/src/storage.ts" };
    for (const proof of [
      { ...original, evidence: { ...original.evidence, receipts: [{ ...receipt, digest: "0".repeat(64) }] } },
      { ...original, evidence: { ...original.evidence, receipts: [{ ...incomplete, digest: releaseDigest(incomplete) }] } },
      { ...original, refSha: "f".repeat(40) },
      { ...original, apiSourceSha: "f".repeat(40) },
      { ...original, files: [{ ...original.files[0]!, contents: "body { background: url(https://example.test/a); }" }] },
      { ...original, files: [storage], comparison: { ...original.comparison, files: [storage] } },
    ]) {
      data.sources.readCandidate = async () => proof;
      expect((await resultFor(data)).selection).toMatchObject({ ...boundary, reason: "EVIDENCE_INSUFFICIENT_OR_EXPIRED", sha: null });
    }
  });

  it("binds selection to both the catalog revision and the manifest digest", async () => {
    const data = fixture(), catalog = createSyntheticReleaseCatalog(data.sources), id = data.manifest.releaseId;
    const binding = (await catalog.list()).bindings.get(id);
    expect(await catalog.select(id, binding)).toMatchObject({ reason: "READY", ...boundary });
    const initial = { ...data.blob };

    replaceManifest(data, { ...data.manifest, description: "Manifest modificat după selectare." });
    expect(await catalog.select(id, binding)).toMatchObject({ reason: "CATALOG_CHANGED", manifestDigest: null, sha: null });
    Object.assign(data.blob, initial, { revision: "c".repeat(40) });
    expect(await catalog.select(id, binding)).toMatchObject({ reason: "CATALOG_CHANGED", manifestDigest: null, sha: null });

    Object.assign(data.blob, initial);
    const original = data.sources.readCandidate;
    data.sources.readCandidate = async (ref, commit) => {
      const proof = await original(ref, commit);
      data.blob.contents = contentsFor(id, null);
      return proof;
    };
    expect(await catalog.select(id, binding)).toMatchObject({ reason: "CATALOG_CHANGED", manifestDigest: null, sha: null });
    expect(await catalog.select("unknown-offer")).toMatchObject({ reason: "NOT_IN_CATALOG", sha: null });
  });

  it("identifies a current installation only with exact journal confirmation", async () => {
    const data = makeCatalogFixture("installed");
    expect((await resultFor(data)).offer?.reason).toBe("INSTALLED");
    data.sources.readJournal = () => ({ status: "NO_JOURNAL", operations: [], authorizedToDeploy: false });
    expect((await resultFor(data)).offer?.reason).toBe("ACTIVE_UNCONFIRMED");
    data.sources.readJournal = () => ({ ...unavailable, operations: [] });
    expect((await resultFor(data)).offer?.reason).toBe("OBSERVATION_UNAVAILABLE");
  });

  it("blocks an unresolved operation even when it appears after listing", async () => {
    const data = fixture(), catalog = createSyntheticReleaseCatalog(data.sources), id = data.manifest.releaseId;
    const binding = (await catalog.list()).bindings.get(id);
    const pending = makeCatalogFixture("uncertain");
    data.sources.readJournal = pending.sources.readJournal;
    expect(catalog.pending()).toMatchObject({ ...boundary, operations: [{ state: "RECONCILIATION_REQUIRED" }] });
    expect(await catalog.select(id, binding)).toMatchObject({ ...boundary, reason: "OPERATION_UNRESOLVED", sha: null });
  });
});

const pass = "synthetic-preview-operator-phrase";
const navigate = { "sec-fetch-site": "none", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };
const same = { "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" };
const listingPath = "/release-candidate-refs/development-test";
const selectionPath = "/release-catalog-offer/";
const sample = "demo-card-spacing";
const html = () => readFileSync(resolve("../../tools/update-manager-browser/index.html"), "utf8");

async function listen(catalog?: ReturnType<typeof createSyntheticReleaseCatalog>) {
  const blocked = vi.fn(() => { throw Error("REAL_ADAPTER_REACHED"); });
  const pending = vi.fn(() => ({ ...unavailable, operations: [] }));
  const server = createLocalStatusServer(pass, html(), blocked, undefined, undefined, blocked, catalog ? blocked : pending,
    undefined, undefined, catalog);
  await new Promise<void>((complete, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", complete);
  });
  const { port } = server.address() as AddressInfo;
  const close = () => new Promise<void>((done, fail) => server.close(error => error ? fail(error) : done()));
  const get = (path: string, headers: Record<string, string>, method = "GET") =>
    new Promise<{ status: number; body: string; cookie?: string }>((done, fail) => {
      const req = request({ host: "127.0.0.1", port, path, headers, method }, response => {
        let body = "";
        response.setEncoding("utf8").on("data", chunk => { body += chunk; });
        response.on("end", () => done({ status: response.statusCode ?? 0, body,
          cookie: response.headers["set-cookie"]?.[0]?.split(";")[0] }));
      });
      req.on("error", fail).end();
    });
  const login = () => get("/", { ...navigate, authorization: "Basic " + Buffer.from("operator:" + pass).toString("base64") });
  return { origin: "http://127.0.0.1:" + port, get, login, close, blocked, pending };
}

describe("catalog preview on the existing local server and selector", () => {
  it("accepts only locally authenticated offer IDs and isolates all live routes", async () => {
    const catalog = createSyntheticReleaseCatalog(fixture().sources);
    const server = await listen(catalog);
    try {
      expect((await server.get(listingPath, same)).status).toBe(401);
      const page = await server.login();
      expect(page.body).toContain('<html data-release-catalog-preview="true"');
      const cookie = page.cookie!;
      const session = { ...same, cookie };
      expect((await server.get(selectionPath + sample, session)).status).toBe(412);
      expect((await server.get(listingPath, { ...session, "sec-fetch-site": "cross-site" })).status).toBe(403);
      const listing = await server.get(listingPath, session);
      expect(listing.status).toBe(200);
      const version = JSON.parse(listing.body).selectionVersion;
      const selected = { ...session, "if-match": version };
      expect((await server.get(selectionPath + sample + "?target=commercial", selected)).status).toBe(404);
      expect(JSON.parse((await server.get(selectionPath + "unknown-offer", selected)).body).reason).toBe("NOT_IN_CATALOG");
      expect(JSON.parse((await server.get(selectionPath + sample, selected)).body)).toMatchObject({ ...boundary, reason: "READY" });
      const otherTab = JSON.parse((await server.get(listingPath, session)).body);
      expect(otherTab.selectionVersion).not.toBe(version);
      expect((await server.get(selectionPath + sample, selected)).status).toBe(412);
      expect(JSON.parse((await server.get(selectionPath + sample, { ...session, "if-match": otherTab.selectionVersion })).body)
        .reason).toBe("READY");
      for (const path of ["/status/development-test", "/oauth/status", "/release-candidate-source/development-test", "/api-release/pending"]) {
        expect((await server.get(path, session)).status).toBe(404);
      }
      for (const path of ["/web-only-install", "/web-only-confirm", "/devtest-project-credential/replace", "/api-release/install"]) {
        expect((await server.get(path, session, "POST")).status).toBe(405);
      }
      expect(server.blocked).not.toHaveBeenCalled();
      const next = await server.login();
      expect((await server.get(selectionPath + sample, selected)).status).toBe(401);
      expect((await server.get(selectionPath + sample, { ...selected, cookie: next.cookie! })).status).toBe(412);
    } finally { await server.close(); }
  });

  it("keeps the previous selector response with no catalog mode", async () => {
    const server = await listen();
    try {
      const page = await server.login(), session = { ...same, cookie: page.cookie! };
      expect(page.body).not.toContain('<html data-release-catalog-preview="true"');
      const list = await server.get(listingPath, session);
      expect(list.status).toBe(200);
      expect(JSON.parse(list.body)).not.toHaveProperty("offers");
      expect((await server.get(selectionPath + sample, session)).status).toBe(404);
      expect(server.blocked).not.toHaveBeenCalled();
      expect(server.pending).toHaveBeenCalledExactlyOnceWith(true);
    } finally { await server.close(); }
  });

  it("renders both source versions, catalog drift, installed and pending in the existing Chrome UI", async () => {
    let data: Fixture = fixture();
    const directory = mkdtempSync(resolve(".catalog-chrome-"));
    if (!directory.startsWith(resolve(".") + sep + ".catalog-chrome-")) throw Error("INVALID_TEST_PROFILE");
    const server = await listen(createSyntheticReleaseCatalog({
      readCatalog: location => data.sources.readCatalog(location),
      readCandidate: (ref, commit) => data.sources.readCandidate(ref, commit),
      readJournal: () => data.sources.readJournal(),
      readTarget: () => data.sources.readTarget(),
    }));
    try {
      const context = await chromium.launchPersistentContext(directory, {
        executablePath: resolve("C:/Program Files/Google/Chrome/Application/chrome.exe"),
        chromiumSandbox: true, headless: true, timeout: 15_000,
        httpCredentials: { username: "operator", password: pass, origin: server.origin },
      });
      try {
        const paths: string[] = [], offOrigin: string[] = [];
        const page = await context.newPage();
        const errors: string[] = [];
        page.on("pageerror", error => errors.push(error.message));
        await context.route("**/*", route => {
          const url = new URL(route.request().url());
          if (url.origin !== server.origin) { offOrigin.push(url.origin); return route.abort(); }
          paths.push(url.pathname + url.search);
          return route.continue();
        });
        expect((await page.goto(server.origin))?.status()).toBe(200);
        const picker = page.getByLabel("Alege actualizarea");
        const verify = page.getByRole("button", { name: "Verifică oferta" });
        const result = page.locator("#oneclick-result");
        await picker.selectOption(sample);
        await verify.click();
        await result.getByText("SHA Web " + "3".repeat(40)).waitFor();
        await result.getByText("Digest manifest " + releaseDigest(data.manifest)).waitFor();
        expect(await page.getByRole("button", { name: "Verifică și instalează" }).count()).toBe(0);
        expect(await page.getByLabel("Alege instanța").isDisabled()).toBe(true);
        expect(paths).toContain(selectionPath + sample);

        data = makeCatalogFixture("second");
        await verify.click();
        await result.getByText(/Catalogul s-a schimbat/).waitFor();
        expect(await verify.isDisabled()).toBe(true);
        expect((await page.reload())?.status()).toBe(200);
        await picker.selectOption("demo-label-contrast");
        await verify.click();
        await result.getByText("SHA Web " + "4".repeat(40)).waitFor();
        expect(paths).toContain(selectionPath + "demo-label-contrast");

        data = makeCatalogFixture("installed");
        await page.reload();
        await page.getByText("Ofertele din catalog sunt deja instalate în simulare.").waitFor();
        expect(await picker.locator("option").count()).toBe(1);
        expect(await verify.isDisabled()).toBe(true);
        data = makeCatalogFixture("uncertain");
        await page.reload();
        await page.getByText(/o actualizare anterioară necesită reconciliere/).waitFor();
        const option = picker.locator('option[value="' + sample + '"]');
        await option.waitFor({ state: "attached" });
        expect(await option.isDisabled()).toBe(true);
        expect(await verify.isDisabled()).toBe(true);
        expect([...new Set(paths)].sort()).toEqual(["/", "/devtest-pending", listingPath,
          selectionPath + sample, selectionPath + "demo-label-contrast"].sort());
        expect(offOrigin).toEqual([]);
        expect(errors).toEqual([]);
        expect(server.blocked).not.toHaveBeenCalled();
      } finally { await context.close(); }
    } finally {
      try { await server.close(); } finally { rmSync(directory, { recursive: true, force: true }); }
    }
  }, 35_000);
});
