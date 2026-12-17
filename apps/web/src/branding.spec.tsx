// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { requestReportExportQuerySchema, taskReportExportQuerySchema } from "@barrels/contracts";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveBrandProfile, renderBrandHtml } from "./branding";
import { createPwaManifest } from "./pwa-manifest";
import { App } from "./App";
import { AppShell } from "./AppShell";
import { HomePage } from "./HomePage";
import { LoginPage } from "./LoginPage";
import { exportRequestReport, exportTaskReport } from "./api";

const state = vi.hoisted(() => ({ profile: "barrel-hub", status: "authenticated" }));
const requestQuery = requestReportExportQuerySchema.parse({});
const taskQuery = taskReportExportQuerySchema.parse({});
vi.mock("./brand", async () => {
  const { resolveBrandProfile } = await import("./branding");
  return { get brand() { return resolveBrandProfile(state.profile); } };
});
vi.mock("./auth", () => ({ useAuth: () => ({
  status: state.status, token: null, reason: null, ready: true,
  principal: { userId: "synthetic-user", displayName: "Synthetic Operator", roles: ["STAFF"], locationIds: [] },
  login: vi.fn(), logout: vi.fn(), retrySessionVerification: vi.fn(),
}) }));

afterEach(() => { state.profile = "barrel-hub"; state.status = "authenticated"; vi.unstubAllGlobals(); });
function render(component: React.ComponentType): HTMLElement {
  const holder = document.createElement("div");
  holder.innerHTML = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(component)));
  return holder;
}

describe("explicit product profiles", () => {
  it("defaults only absent selection to the exact legacy profile", () => {
    expect(resolveBrandProfile()).toBe(resolveBrandProfile("barrel-hub"));
    expect(resolveBrandProfile()).toMatchObject({ productName: "Barrels Hub", serviceName: "Barrel Hub", shortName: "Barrels", headerLabel: "OPERATIONS HUB" });
  });
  it.each(["", " ", "REPORT-TRACK", "report-track ", "unknown", null, 0, {}])("rejects explicit invalid selection %j", (value) => {
    expect(() => resolveBrandProfile(value)).toThrow("Invalid VITE_BRAND_PROFILE");
  });
  it.each(["barrel-hub", "report-track"])("renders %s HTML and install metadata from one profile", (id) => {
    const brand = resolveBrandProfile(id);
    const html = renderBrandHtml(readFileSync(resolve("index.html"), "utf8"), brand);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    expect(parsed.documentElement.dataset.brand).toBe(id);
    expect(parsed.title).toBe(brand.productName);
    expect(parsed.querySelector('link[rel="icon"]')?.getAttribute("href")).toBe(brand.icons.regular192);
    expect(parsed.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href"))
      .toBe(id === "report-track" ? brand.icons.maskable192 : brand.icons.regular192);
    const mono = createPwaManifest(brand).icons.filter(icon => icon.purpose === "monochrome");
    expect(mono.map(icon => icon.src)).toEqual(id === "report-track"
      ? ["/branding/report-track/cplus/reper-monochrome-512.png"] : []);
    expect(parsed.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe(brand.themeColor);
    expect(html).not.toContain("%BRAND_");
    expect(createPwaManifest(brand)).toMatchObject({ name: brand.productName, short_name: brand.shortName, id: "/", scope: "/", start_url: "/", display: "standalone" });
    expect(createPwaManifest(brand).share_target).toEqual({
      action: "/share-target", method: "POST", enctype: "multipart/form-data",
      params: { files: [{ name: "files", accept: expect.arrayContaining(["image/jpeg", "application/pdf", ".heic", ".pdf"]) }] },
    });
    for (const icon of createPwaManifest(brand).icons) {
      const bytes = readFileSync(resolve("public", icon.src.slice(1)));
      const size = Number(icon.sizes.split("x")[0]);
      expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([size, size]);
    }
  });
});

describe.each(["barrel-hub", "report-track"])("%s production presentation", (id) => {
  it("preserves login mechanics and displays the selected artwork/copy", () => {
    state.profile = id;
    const brand = resolveBrandProfile(id);
    const page = render(LoginPage);
    expect(page.querySelector("h1")?.textContent).toBe(id === "report-track" ? "Autentificare" : brand.productName);
    expect(page.textContent).toContain(brand.productName);
    expect(page.textContent).toContain(brand.loginSupportingCopy);
    expect(page.querySelector(".login-logo")?.getAttribute("src")).toBe(brand.logo.src);
    expect(page.querySelector(".login-logo")?.getAttribute("src")).toBe(id === "report-track"
      ? "/branding/report-track/cplus/reper-dark.svg" : "/barrels-logo-white.png");
    expect(page.querySelector(".login-logo")?.getAttribute("alt")).toBe(brand.logo.alt);
    expect(page.querySelectorAll("form")).toHaveLength(1);
    expect(page.querySelector('input[type="password"]')?.getAttribute("pattern")).toBe("[0-9]{4}");
    if (id === "report-track") expect(page.textContent).not.toMatch(/Barrels|Barrel Hub|OPERATIONS HUB/);
  });
  it("uses the selected header logo and preserves the user, legacy label and routes", () => {
    state.profile = id;
    const brand = resolveBrandProfile(id);
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const page = render(AppShell);
    expect(page.querySelector(".topbar .eyebrow")?.textContent).toBe(id === "barrel-hub" ? "OPERATIONS HUB" : undefined);
    expect(page.querySelector(id === "report-track" ? ".rt-person strong" : ".topbar-brand strong")?.textContent).toBe("Synthetic Operator");
    expect(page.querySelectorAll(".topbar-logo")).toHaveLength(1);
    expect(page.querySelector(".topbar-logo")?.getAttribute("src")).toBe(id === "report-track"
      ? "/branding/report-track/cplus/reper-dark.svg" : "/barrels-logo-white.png");
    expect(page.querySelector(".topbar-logo")?.getAttribute("alt")).toBe(brand.logo.alt);
    expect(page.querySelector(id === "report-track" ? ".rt-header" : ".topbar")?.textContent).not.toContain("Report. Assign.");
    if (id === "report-track") {
      expect([...page.querySelectorAll(".rt-nav a")].map(a=>a.getAttribute("href"))).toEqual(["/","/requests","/tasks","/inbox","/communications"]);
      expect(page.querySelectorAll(".rt-switch")).toHaveLength(1);
    } else expect([...page.querySelectorAll(".bottom-nav a")].map(a => a.getAttribute("href"))).toEqual(["/", "/requests", "/tasks", "/inbox"]);
  });
  it("uses selected identity in unavailable/recovery without changing its actions", () => {
    state.profile = id; state.status = "temporarily_unavailable";
    const page = render(App);
    expect(page.textContent).toContain(`Conexiunea cu serviciul ${resolveBrandProfile(id).serviceName} nu este disponibilă momentan. Autentificarea nu a fost ștearsă.`);
    expect(page.querySelector(".login-logo")?.getAttribute("src")).toBe(resolveBrandProfile(id).logo.src);
    expect(page.textContent).toContain("Încearcă din nou");
    if (id === "report-track") expect(page.textContent).not.toMatch(/Barrels|Barrel Hub|OPERATIONS HUB/);
  });
  it("keeps Home actions, order and operational wording", () => {
    state.profile = id;
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const page = render(HomePage);
    if (id === "report-track") {
      expect(page.querySelector(".rt-priority")).toBeTruthy();
      expect(page.querySelector(".rt-agenda")?.textContent).toContain("Taskurile mele");
    } else {
    expect(page.querySelector("h1")?.textContent).toBe("Ce ai nevoie să faci?");
    expect(page.textContent).toContain("BUN VENIT");
    }
    const cards = [...page.querySelectorAll(".action-card")];
    expect(cards.map(card => card.getAttribute("href"))).toEqual([
      "/new?kind=PROBLEM_REPORT", "/communications", "/new?kind=APPROVAL_REQUEST", "/new?kind=SUGGESTION",
    ]);
    expect(cards.map(card => card.querySelector("strong")?.textContent)).toEqual([
      "Raportează o problemă", "Informări", "Solicită o aprobare", "Sugestii",
    ]);
    expect(cards.every(card => card.querySelector("svg[aria-hidden=true]"))).toBe(true);
  });
  it("brands task push and icons while preserving Request workflow text and grouping", async () => {
    state.profile = id;
    vi.resetModules();
    const { pushNotificationTitle, pushNotificationOptions } = await import("./push-payload");
    const eventId = "10000000-0000-4000-8000-000000000001";
    const task = { v: 1, eventId, taskId: eventId, type: "TASK_ASSIGNED", url: `/tasks?taskId=${eventId}` } as const;
    const request = { v: 1, eventId, requestId: eventId, type: "PROBLEM_REPORT_SUBMITTED", url: `/inbox?requestId=${eventId}` } as const;
    expect(pushNotificationTitle(task)).toBe(resolveBrandProfile(id).productName);
    expect(pushNotificationTitle(request)).toBe("Problemă nouă");
    expect(pushNotificationOptions(task)).toMatchObject({ body: "Ai primit un task nou.", icon: resolveBrandProfile(id).icons.regular192, tag: `barrels-push-${eventId}` });
    expect(pushNotificationOptions(request).icon).toBe(resolveBrandProfile(id).icons.regular192);
  });
  it("keeps export routes/auth and uses selected fallback filenames", async () => {
    state.profile = id;
    const fetcher = vi.fn().mockImplementation(async () => new Response(new Uint8Array([80, 75])));
    vi.stubGlobal("fetch", fetcher);
    expect((await exportTaskReport("synthetic-token", taskQuery)).filename).toBe(`${id}-taskuri.xlsx`);
    expect((await exportRequestReport("synthetic-token", requestQuery)).filename).toBe(`${id}-requests.xlsx`);
    for (const [url, options] of fetcher.mock.calls) {
      expect(new URL(String(url)).origin).toBe("http://localhost:3000");
      expect(new Headers(options.headers).get("Authorization")).toBe("Bearer synthetic-token");
    }
  });
  describe.each(["tasks", "requests"] as const)("%s export filename", (reportType) => {
    it.each(["barrel-hub", "report-track"])("handles the %s server prefix without changing download bytes", async (receivedProfile) => {
      state.profile = id;
      const filename = `${receivedProfile}-${reportType}-20260910-120000.xlsx`;
      const bytes = [80, 75, 3, 4, 0, 255, 13, 10];
      vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array(bytes), {
        headers: { "Content-Disposition": `attachment; filename="${filename}"` },
      })));
      const download = reportType === "tasks"
        ? await exportTaskReport("synthetic-token", taskQuery)
        : await exportRequestReport("synthetic-token", requestQuery);
      const fallback = `${id}-${reportType === "tasks" ? "taskuri" : "requests"}.xlsx`;
      expect(download.filename).toBe(receivedProfile === id ? filename : fallback);
      expect([...new Uint8Array(await download.blob.arrayBuffer())]).toEqual(bytes);
    });
  });
  it("recognizes opposite filename prefixes case-insensitively without changing profile selection", async () => {
    state.profile = id;
    const opposite = id === "barrel-hub" ? "REPORT-TRACK" : "BARREL-HUB";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bytes", {
      headers: { "Content-Disposition": `attachment; filename="${opposite}-requests-20260910.xlsx"` },
    })));
    expect((await exportTaskReport("synthetic-token", taskQuery)).filename).toBe(`${id}-taskuri.xlsx`);
    expect((await exportRequestReport("synthetic-token", requestQuery)).filename).toBe(`${id}-requests.xlsx`);
  });
  it("checks the Task prefix after decoding and existing sanitization", async () => {
    state.profile = id;
    const opposite = id === "barrel-hub" ? "report-track" : "barrel-hub";
    const encoded = encodeURIComponent(`${opposite.slice(0, 3)}\u0000/\\${opposite.slice(3)}-tasks-20260910.xlsx`);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bytes", {
      headers: { "Content-Disposition": `attachment; filename*=UTF-8''${encoded}` },
    })));
    expect((await exportTaskReport("synthetic-token", taskQuery)).filename).toBe(`${id}-taskuri.xlsx`);
  });
  it.each([
    ["missing", null, null],
    ["missing filename", "attachment", null],
    ["malformed encoding", "attachment; filename*=UTF-8''%ZZ", null],
    ["wrong extension", 'attachment; filename="file.txt"', null],
    ["unsafe extension", 'attachment; filename="file.xlsx.exe"', null],
    ["traversal-like path", 'attachment; filename="../../bad.xlsx"', "....bad.xlsx"],
    ["backslash path", 'attachment; filename="folder\\safe.xlsx"', "foldersafe.xlsx"],
    ["encoded controls", "attachment; filename*=UTF-8''safe%00%0A%7F.xlsx", "safe.xlsx"],
    ["encoded quotes", "attachment; filename*=UTF-8''safe%22name.xlsx", 'safe"name.xlsx'],
    ["unknown non-brand", 'attachment; filename="operations-summary.xlsx"', "operations-summary.xlsx"],
    ["near-match non-brand", 'attachment; filename="report-tracker-summary.xlsx"', "report-tracker-summary.xlsx"],
  ])("preserves existing Task/Request safety behavior: %s", async (_label, disposition, acceptedTaskName) => {
    state.profile = id;
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bytes", {
      headers: disposition === null ? {} : { "Content-Disposition": disposition! },
    })));
    expect((await exportTaskReport("synthetic-token", taskQuery)).filename).toBe(acceptedTaskName ?? `${id}-taskuri.xlsx`);
    // Requests already require the strict known-product filename pattern.
    expect((await exportRequestReport("synthetic-token", requestQuery)).filename).toBe(`${id}-requests.xlsx`);
  });
});
