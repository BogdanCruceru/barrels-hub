// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const JSDOM = createRequire(import.meta.url)("jsdom").JSDOM as new (html: string, options: { url: string; runScripts: string; beforeParse: (window: Window) => void }) => { window: Window & typeof globalThis };
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const html = readFileSync(resolve("../../tools/update-manager-offline/index.html"), "utf8");
function mount() {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  document.body.innerHTML = parsed.body.innerHTML;
  const script = parsed.querySelector("script")?.textContent;
  if (!script) throw new Error("prototype script missing");
  new Function("document", script)(document);
}
function select(id: string, value: string) {
  const element = document.getElementById(id) as HTMLSelectElement;
  element.value = value; element.dispatchEvent(new Event("change"));
}
afterEach(() => { document.body.innerHTML = ""; vi.restoreAllMocks(); });

describe("isolated offline update prototype", () => {
  it("blocks empty selections, shows only conservative checks and offers no deployment", () => {
    mount();
    expect((document.getElementById("simulate") as HTMLButtonElement).disabled).toBe(true);
    expect(document.getElementById("overall")?.textContent).toBe("BLOCKED");
    expect(document.getElementById("checks")?.textContent).toContain("UNKNOWN");
    expect(document.body.textContent).toContain("NO DEPLOYMENT EXECUTED");
    expect(document.querySelectorAll("button")).toHaveLength(4);
  });
  it("selects both versions and confirms a simulation without network calls", () => {
    const fetcher = vi.spyOn(globalThis, "fetch"); mount();
    select("instance", "demo-a"); select("release", "demo-11");
    expect(document.getElementById("current")?.textContent).toBe("demo-1.0");
    expect(document.getElementById("proposed")?.textContent).toBe("demo-1.1");
    (document.getElementById("simulate") as HTMLButtonElement).click();
    expect(document.getElementById("result")?.textContent).toContain("NO DEPLOYMENT EXECUTED");
    expect(fetcher).not.toHaveBeenCalled();
    select("instance", "");
    expect((document.getElementById("simulate") as HTMLButtonElement).disabled).toBe(true);
  });
  it("handles an empty instance or release catalog without enabling confirmation", () => {
    mount(); select("release", "demo-11");
    const instance = document.getElementById("instance") as HTMLSelectElement;
    instance.replaceChildren(); instance.dispatchEvent(new Event("change"));
    expect((document.getElementById("simulate") as HTMLButtonElement).disabled).toBe(true);
    mount(); select("instance", "demo-a");
    const release = document.getElementById("release") as HTMLSelectElement;
    release.replaceChildren(); release.dispatchEvent(new Event("change"));
    expect((document.getElementById("simulate") as HTMLButtonElement).disabled).toBe(true);
  });
  it("shows distinct synthetic service deployments without credentials or live observations", () => {
    mount(); select("instance", "demo-a");
    const text = document.getElementById("services")?.textContent ?? "";
    expect(text).toContain("API"); expect(text).toContain("Web");
    expect(text).toContain("demo-activ-api"); expect(text).toContain("demo-ultim-api");
    expect(text).toContain("a".repeat(40)); expect(text).toContain("b".repeat(40));
    expect(text).toContain("UNKNOWN"); expect(text).toContain("nicio observație autentificată");
    expect(html).not.toMatch(/authorization:|bearer\s+\S+|api[_-]?key|token\s*[:=]/i);
  });
  it("renders mocked live API and Web observations without enabling deployment", async () => {
    const reply = { diagnostics: ["IDENTITY_CLI_TIMEOUT", "synthetic-secret"], instanceId: "development-test", status: "UNKNOWN", authorizedToDeploy: false, observedAt: "2026-01-01T00:00:00.000Z", services: { api: { serviceId: "api-demo", latest: { id: "api-last", state: "SUCCESS", createdAt: "2026-01-01T00:00:00.000Z", sha: "a".repeat(40) } }, web: { serviceId: "web-demo", latest: null } } };
    const fetchMock = vi.fn(async (_url: string) => ({ ok: true, json: async () => reply }));
    const dom = new JSDOM(html, { url: "http://127.0.0.1:48321/", runScripts: "dangerously", beforeParse(window) { Object.defineProperty(window, "fetch", { value: fetchMock }); } });
    const selection = dom.window.document.getElementById("live-instance") as HTMLSelectElement; selection.value = "development-test"; selection.dispatchEvent(new dom.window.Event("change"));
    (dom.window.document.getElementById("live-read") as HTMLButtonElement).click();
    await vi.waitFor(() => expect(dom.window.document.getElementById("live-services")?.textContent).toContain("api-last"));
    expect(dom.window.document.getElementById("live-services")?.textContent).toContain("web-demo"); expect(dom.window.document.getElementById("live-result")?.textContent).toContain("Deployment activ UNKNOWN");
    expect(dom.window.document.getElementById("live-result")?.textContent).toContain("Citirea Railway a expirat"); expect(dom.window.document.getElementById("live-result")?.textContent).not.toContain("synthetic-secret"); expect(fetchMock.mock.calls[0]?.[0]).toBe("/status/development-test"); dom.window.close();
  });
  it("uses the desktop bridge without browser HTTP for an approved instance", async () => {
    const listeners: Array<(event: { data: unknown }) => void> = [];
    const send = vi.fn((message: { type: string; instanceId: string; requestId: number }) => { for (const receive of listeners) receive({ data: { type: "STATUS_RESULT", requestId: message.requestId, data: { instanceId: message.instanceId, status: "UNKNOWN", authorizedToDeploy: false, observedAt: null, diagnostics: [], services: { api: { serviceId: "api-demo", latest: null }, web: { serviceId: "web-demo", latest: null } } } } }); });
    const fetchMock = vi.fn();
    const dom = new JSDOM(html, { url: "https://update-manager.local/", runScripts: "dangerously", beforeParse(window) { Object.defineProperty(window, "chrome", { value: { webview: { addEventListener: (_: string, cb: (event: { data: unknown }) => void) => listeners.push(cb), postMessage: send } } }); Object.defineProperty(window, "fetch", { value: fetchMock }); } });
    const selection = dom.window.document.getElementById("live-instance") as HTMLSelectElement; selection.value = "commercial"; selection.dispatchEvent(new dom.window.Event("change"));
    (dom.window.document.getElementById("live-read") as HTMLButtonElement).click();
    await vi.waitFor(() => expect(dom.window.document.getElementById("live-services")?.textContent).toContain("api-demo"));
    expect(send).toHaveBeenCalledWith({ type: "READ_STATUS", instanceId: "commercial", requestId: 1 }); expect(fetchMock).not.toHaveBeenCalled(); dom.window.close();
  });
  it("allows only a clearly labeled desktop OAuth simulation", async () => {
    const listeners: Array<(event: { data: unknown }) => void> = [];
    const send = vi.fn((message: { type: string; instanceId: string; requestId: number }) => { for (const receive of listeners) receive({ data: { type: "STATUS_RESULT", requestId: message.requestId, data: { status: "UNKNOWN", provenance: "SIMULATED_UNVERIFIED", authorizedToDeploy: false, liveOAuthEnabled: false, services: { api: "a".repeat(40), web: "b".repeat(40) } } } }); });
    const fetchMock = vi.fn();
    const dom = new JSDOM(html, { url: "https://update-manager.local/", runScripts: "dangerously", beforeParse(window) { Object.defineProperty(window, "chrome", { value: { webview: { addEventListener: (_: string, cb: (event: { data: unknown }) => void) => listeners.push(cb), postMessage: send } } }); Object.defineProperty(window, "fetch", { value: fetchMock }); } });
    const selection = dom.window.document.getElementById("live-instance") as HTMLSelectElement; selection.value = "commercial"; selection.dispatchEvent(new dom.window.Event("change"));
    (dom.window.document.getElementById("oauth-simulate") as HTMLButtonElement).click();
    await vi.waitFor(() => expect(dom.window.document.getElementById("oauth-result")?.textContent).toContain("SIMULARE NEAUTENTIFICATĂ"));
    expect(send).toHaveBeenCalledWith({ type: "SIMULATE_OAUTH", instanceId: "commercial", requestId: 1 });
    expect(dom.window.document.getElementById("oauth-result")?.textContent).toContain("Deployment activ real UNKNOWN");
    expect(fetchMock).not.toHaveBeenCalled(); dom.window.close();
  });
  it("requests OAuth only on explicit desktop click and labels the result unverified", async () => {
    const listeners: Array<(event: { data: unknown }) => void> = [];
    const send = vi.fn((message: { type: string; instanceId: string; requestId: number }) => { for (const receive of listeners) receive({ data: { type: "STATUS_RESULT", requestId: message.requestId, data: { status: "UNKNOWN", provenance: "UNVERIFIED", authorizedToDeploy: false, diagnostics: ["GRAPHQL_FAILED", "synthetic-secret"], services: { api: { sha: "a".repeat(40) }, web: null } } } }); });
    const fetchMock = vi.fn();
    const dom = new JSDOM(html, { url: "https://update-manager.local/", runScripts: "dangerously", beforeParse(window) { Object.defineProperty(window, "chrome", { value: { webview: { addEventListener: (_: string, cb: (event: { data: unknown }) => void) => listeners.push(cb), postMessage: send } } }); Object.defineProperty(window, "fetch", { value: fetchMock }); } });
    const selection = dom.window.document.getElementById("live-instance") as HTMLSelectElement; selection.value = "commercial"; selection.dispatchEvent(new dom.window.Event("change"));
    expect(send).not.toHaveBeenCalled(); (dom.window.document.getElementById("oauth-connect") as HTMLButtonElement).click();
    await vi.waitFor(() => expect(dom.window.document.getElementById("oauth-live-result")?.textContent).toContain("OBSERVAȚIE NEVERIFICATĂ"));
    expect(send).toHaveBeenCalledWith({ type: "CONNECT_OAUTH", instanceId: "commercial", requestId: 1 }); expect(dom.window.document.getElementById("oauth-live-result")?.textContent).toContain("GRAPHQL_FAILED"); expect(dom.window.document.getElementById("oauth-live-result")?.textContent).not.toContain("synthetic-secret"); expect(fetchMock).not.toHaveBeenCalled(); dom.window.close();
  });
  it("keeps a complete unverified response unverified", async () => {
    const listeners: Array<(event: { data: unknown }) => void> = [];
    const send = (message: { requestId: number }) => { for (const receive of listeners) receive({ data: { type: "STATUS_RESULT", requestId: message.requestId, data: { status: "UNKNOWN", provenance: "UNVERIFIED", authorizedToDeploy: false, observedAt: new Date().toISOString(), services: { api: { id: "11111111-1111-1111-1111-111111111111", sha: "a".repeat(40) }, web: { id: "22222222-2222-2222-2222-222222222222", sha: "a".repeat(40) } } } } }); };
    const dom = new JSDOM(html, { url: "https://update-manager.local/", runScripts: "dangerously", beforeParse(window) { Object.defineProperty(window, "chrome", { value: { webview: { addEventListener: (_: string, cb: (event: { data: unknown }) => void) => listeners.push(cb), postMessage: send } } }); } });
    const selection = dom.window.document.getElementById("live-instance") as HTMLSelectElement; selection.value = "commercial"; selection.dispatchEvent(new dom.window.Event("change"));
    (dom.window.document.getElementById("oauth-connect") as HTMLButtonElement).click();
    await vi.waitFor(() => expect(dom.window.document.getElementById("oauth-live-result")?.textContent).toContain("OBSERVAȚIE NEVERIFICATĂ"));
    expect(dom.window.document.getElementById("oauth-live-result")?.textContent).not.toContain("VERIFIED"); dom.window.close();
  });
  it("rejects a stale result even if the native message claims VERIFIED", async () => {
    const listeners: Array<(event: { data: unknown }) => void> = [];
    const send = (message: { requestId: number }) => { for (const receive of listeners) receive({ data: { type: "STATUS_RESULT", requestId: message.requestId, data: { status: "UNKNOWN", provenance: "VERIFIED", authorizedToDeploy: false, observedAt: "2020-01-01T00:00:00.000Z", services: { api: { id: "11111111-1111-1111-1111-111111111111", sha: "a".repeat(40) }, web: { id: "22222222-2222-2222-2222-222222222222", sha: "a".repeat(40) } } } } }); };
    const dom = new JSDOM(html, { url: "https://update-manager.local/", runScripts: "dangerously", beforeParse(window) { Object.defineProperty(window, "chrome", { value: { webview: { addEventListener: (_: string, cb: (event: { data: unknown }) => void) => listeners.push(cb), postMessage: send } } }); } });
    const selection = dom.window.document.getElementById("live-instance") as HTMLSelectElement; selection.value = "commercial"; selection.dispatchEvent(new dom.window.Event("change"));
    (dom.window.document.getElementById("oauth-connect") as HTMLButtonElement).click();
    await vi.waitFor(() => expect(dom.window.document.getElementById("oauth-live-result")?.textContent).toContain("UNKNOWN"));
    expect(dom.window.document.getElementById("oauth-live-result")?.textContent).not.toContain("VERIFIED"); dom.window.close();
  });
  it.each([["a", "SAME"], ["b", "DIFFERENT"]])("shows host-verified services and compares SHA as %s / %s", async (webSha, expected) => {
    const listeners: Array<(event: { data: unknown }) => void> = [];
    const send = (message: { requestId: number }) => { for (const receive of listeners) receive({ data: { type: "STATUS_RESULT", requestId: message.requestId, data: { status: "UNKNOWN", provenance: "VERIFIED", authorizedToDeploy: false, observedAt: new Date().toISOString(), services: { api: { id: "11111111-1111-1111-1111-111111111111", sha: "a".repeat(40) }, web: { id: "22222222-2222-2222-2222-222222222222", sha: webSha!.repeat(40) } } } } }); };
    const dom = new JSDOM(html, { url: "https://update-manager.local/", runScripts: "dangerously", beforeParse(window) { Object.defineProperty(window, "chrome", { value: { webview: { addEventListener: (_: string, cb: (event: { data: unknown }) => void) => listeners.push(cb), postMessage: send } } }); } });
    const selection = dom.window.document.getElementById("live-instance") as HTMLSelectElement; selection.value = "commercial"; selection.dispatchEvent(new dom.window.Event("change"));
    (dom.window.document.getElementById("oauth-connect") as HTMLButtonElement).click();
    await vi.waitFor(() => expect(dom.window.document.getElementById("oauth-live-result")?.textContent).toContain("Comparare SHA: " + expected));
    const text = dom.window.document.getElementById("oauth-live-result")?.textContent ?? "";
    expect(text).toContain("11111111-1111-1111-1111-111111111111"); expect(text).toContain("22222222-2222-2222-2222-222222222222"); expect(text).toContain("NO DEPLOYMENT EXECUTED"); dom.window.close();
  });
  it("compares only fresh verified target observations and invalidates on failure and expiry", async () => {
    const listeners: Array<(event: { data: unknown }) => void> = [];
    let rejectClient = false, collision = false, unauthorized = false;
    const send = (message: { instanceId: string; requestId: number }) => {
      const dev = message.instanceId === "development-test";
      const data = { status: "UNKNOWN", provenance: !dev && rejectClient ? "UNVERIFIED" : "VERIFIED", authorizedToDeploy: unauthorized, observedAt: new Date().toISOString(), services: { api: { id: (dev || collision ? "1" : "3").repeat(8) + "-1111-1111-1111-111111111111", sha: "a".repeat(40) }, web: { id: (dev ? "2" : "4").repeat(8) + "-2222-2222-2222-222222222222", sha: (dev ? "b" : "c").repeat(40) } } };
      for (const receive of listeners) receive({ data: { type: "STATUS_RESULT", requestId: message.requestId, data } });
    };
    const dom = new JSDOM(html, { url: "https://update-manager.local/", runScripts: "dangerously", beforeParse(window) { Object.defineProperty(window, "chrome", { value: { webview: { addEventListener: (_: string, cb: (event: { data: unknown }) => void) => listeners.push(cb), postMessage: send } } }); } });
    const selection = dom.window.document.getElementById("live-instance") as HTMLSelectElement;
    const read = (id: string) => { selection.value = id; selection.dispatchEvent(new dom.window.Event("change")); (dom.window.document.getElementById("oauth-connect") as HTMLButtonElement).click(); };
    const result = () => dom.window.document.getElementById("instance-comparison")?.textContent ?? "";
    read("development-test"); await vi.waitFor(() => expect(dom.window.document.getElementById("oauth-live-result")?.textContent).toContain("VERIFIED"));
    expect(result()).toContain("API: UNKNOWN");
    read("client-production"); await vi.waitFor(() => expect(result()).toContain("Web: DIFFERENT"));
    expect(result()).toContain("API: SAME"); expect(result()).toContain("Railway OAuth VERIFIED"); expect(result()).toContain("NO DEPLOYMENT EXECUTED");
    rejectClient = true; read("client-production"); await vi.waitFor(() => expect(result()).toContain("API: UNKNOWN"));
    rejectClient = false; read("client-production"); await vi.waitFor(() => expect(result()).toContain("API: SAME"));
    collision = true; read("client-production"); await vi.waitFor(() => expect(result()).toContain("contradictorii"));
    collision = false; read("client-production"); await vi.waitFor(() => expect(result()).toContain("API: SAME"));
    unauthorized = true; read("client-production"); await vi.waitFor(() => expect(result()).toContain("API: UNKNOWN"));
    unauthorized = false; read("client-production"); await vi.waitFor(() => expect(result()).toContain("API: SAME"));
    vi.spyOn(dom.window.Date, "now").mockReturnValue(Date.now() + 61000); dom.window.dispatchEvent(new dom.window.Event("focus")); expect(result()).toContain("API: UNKNOWN"); dom.window.close();
  });
  it.each(["TOKEN_MISSING", "TOKEN_TYPE_INVALID", "TOKEN_SCOPE_INVALID", "TOKEN_EXPIRATION_INVALID", "REFRESH_TOKEN_UNEXPECTED"])("displays only the allowed token diagnostic %s", async code => {
    const listeners: Array<(event: { data: unknown }) => void> = [];
    const send = (message: { requestId: number }) => { for (const receive of listeners) receive({ data: { type: "STATUS_RESULT", requestId: message.requestId, data: { status: "UNKNOWN", provenance: "UNVERIFIED", authorizedToDeploy: false, diagnostics: [code, "synthetic-secret"], services: { api: null, web: null } } } }); };
    const dom = new JSDOM(html, { url: "https://update-manager.local/", runScripts: "dangerously", beforeParse(window) { Object.defineProperty(window, "chrome", { value: { webview: { addEventListener: (_: string, cb: (event: { data: unknown }) => void) => listeners.push(cb), postMessage: send } } }); } });
    const selection = dom.window.document.getElementById("live-instance") as HTMLSelectElement; selection.value = "commercial"; selection.dispatchEvent(new dom.window.Event("change"));
    (dom.window.document.getElementById("oauth-connect") as HTMLButtonElement).click();
    await vi.waitFor(() => expect(dom.window.document.getElementById("oauth-live-result")?.textContent).toContain(code));
    expect(dom.window.document.getElementById("oauth-live-result")?.textContent).not.toContain("synthetic-secret"); dom.window.close();
  });
  it("has a narrow-screen single-column layout and a restrictive network policy", () => {
    expect(html).toMatch(/@media\s*\(max-width:\s*680px\)[\s\S]*grid-template-columns:\s*1fr/);
    expect(html).toContain("default-src 'none'"); expect(html).toContain("aplicația desktop sau prin serverul local autentificat");
    expect(html).not.toMatch(/<form\b/); expect(html).not.toMatch(/https?:\/\/(?!update-manager\.local\/)/);
  });
});
