// @vitest-environment jsdom
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { applyMode, preference } from "./theme";
const boot = new Function(readFileSync("public/branding/report-track/cplus/theme-init.js","utf8"));
beforeEach(() => {const values = new Map<string,string>();
  vi.stubGlobal("localStorage", {
    getItem: (key:string) => values.get(key) ?? null,
    setItem: (key:string,value:string) => values.set(key,value),
    clear: () => values.clear(),
  });});
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.rtTheme;
});
it("restores only explicit Light, before the bundle, with a matching browser color", () => {
  document.head.innerHTML = '<meta name="theme-color">';
  document.documentElement.dataset.brand = "report-track";
  localStorage.setItem(preference,"invalid");
  boot();
  expect(document.documentElement.dataset.rtTheme).toBe("dark");
  applyMode("light");
  delete document.documentElement.dataset.rtTheme;
  boot();
  expect(document.documentElement.dataset.rtTheme).toBe("light");
  expect(document.querySelector("meta")?.content).toBe("#eaf1f1");
});
it("does not read or change the legacy profile", () => {
  document.documentElement.dataset.brand = "barrel-hub";
  const spy = vi.spyOn(localStorage,"getItem");
  boot();
  expect(spy).not.toHaveBeenCalled();
  expect(document.documentElement.dataset.rtTheme).toBeUndefined();
});
it("keeps switching if storage is denied", () => {
  document.documentElement.dataset.brand = "report-track";
  vi.spyOn(localStorage,"getItem").mockImplementation(() => {throw Error();});
  vi.spyOn(localStorage,"setItem").mockImplementation(() => {throw Error();});
  boot();
  expect(document.documentElement.dataset.rtTheme).toBe("dark");
  applyMode("light");
  expect(document.documentElement.dataset.rtTheme).toBe("light");
});
