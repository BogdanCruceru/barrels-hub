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
    expect(parsed.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href")).toBe(brand.icons.regular192);
    expect(parsed.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe(brand.themeColor);
    expect(html).not.toContain("%BRAND_");
    expect(createPwaManifest(brand)).toMatchObject({ name: brand.productName, short_name: brand.shortName, id: "/", scope: "/", start_url: "/", display: "standalone" });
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
    expect(page.querySelector("h1")?.textContent).toBe(brand.productName);
    expect(page.textContent).toContain(brand.loginSupportingCopy);
    expect(page.querySelector(".login-logo")?.getAttribute("src")).toBe(brand.logo.src);
    expect(page.querySelector(".login-logo")?.getAttribute("alt")).toBe(brand.logo.alt);
    expect(page.querySelectorAll("form")).toHaveLength(1);
    expect(page.querySelector('input[type="password"]')?.getAttribute("pattern")).toBe("[0-9]{4}");
    if (id === "report-track") expect(page.textContent).not.toMatch(/Barrels|Barrel Hub|OPERATIONS HUB/);
  });
  it("uses a compact header and preserves user/routes without a tagline", () => {
    state.profile = id;
    const page = render(AppShell);
    expect(page.querySelector(".topbar .eyebrow")?.textContent).toBe(resolveBrandProfile(id).headerLabel);
    expect(page.textContent).toContain("Synthetic Operator");
    expect(page.querySelectorAll(".topbar-logo")).toHaveLength(id === "barrel-hub" ? 1 : 0);
    expect(page.querySelector(".topbar")?.textContent).not.toContain("Report. Assign.");
    expect([...page.querySelectorAll(".bottom-nav a")].map(a => a.getAttribute("href"))).toEqual(["/", "/new", "/requests", "/tasks", "/inbox"]);
  });
  it("uses selected identity in unavailable/recovery without changing its actions", () => {
    state.profile = id; state.status = "temporarily_unavailable";
    const page = render(App);
    expect(page.textContent).toContain(`Conexiunea cu serviciul ${resolveBrandProfile(id).serviceName}`);
    expect(page.querySelector(".login-logo")?.getAttribute("src")).toBe(resolveBrandProfile(id).logo.src);
    expect(page.textContent).toContain("Încearcă din nou");
    if (id === "report-track") expect(page.textContent).not.toMatch(/Barrels|Barrel Hub|OPERATIONS HUB/);
  });
  it("keeps Home actions, order and operational wording", () => {
    state.profile = id;
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const page = render(HomePage);
    expect(page.querySelector("h1")?.textContent).toBe("Ce ai nevoie să faci?");
    expect(page.textContent).toContain("BUN VENIT");
    expect([...page.querySelectorAll(".action-card")].map(a => a.getAttribute("href"))).toEqual(["/new?kind=PROBLEM_REPORT", "/new?kind=APPROVAL_REQUEST", "/new?kind=SUGGESTION"]);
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
  it("accepts safe API filenames for both products without altering bytes", async () => {
    state.profile = id;
    const filename = `${id}-requests-20260910-120000.xlsx`;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([80, 75]), { headers: { "Content-Disposition": `attachment; filename="${filename}"` } })));
    const download = await exportRequestReport("synthetic-token", requestQuery);
    expect(download.filename).toBe(filename);
    expect([...new Uint8Array(await download.blob.arrayBuffer())]).toEqual([80, 75]);
  });
  it.each(['attachment; filename="../../bad.xlsx"', 'attachment; filename="bad.exe"', "attachment; filename*=UTF-8''%ZZ"])("retains safe Request fallback for %s", async (disposition) => {
    state.profile = id;
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bytes", { headers: { "Content-Disposition": disposition } })));
    expect((await exportRequestReport("synthetic-token", requestQuery)).filename).toBe(`${id}-requests.xlsx`);
  });
});
