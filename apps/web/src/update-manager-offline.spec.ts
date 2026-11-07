// @vitest-environment jsdom
import { readFileSync } from "node:fs";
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
    expect(document.querySelectorAll("button")).toHaveLength(1);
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
  it("has a narrow-screen single-column layout and a restrictive network policy", () => {
    expect(html).toMatch(/@media\s*\(max-width:\s*680px\)[\s\S]*grid-template-columns:\s*1fr/);
    expect(html).toContain("default-src 'none'");
    expect(html).not.toMatch(/<form\b|https?:\/\//);
  });
});
