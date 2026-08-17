import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { pwaManifest } from "./pwa-manifest";
import { isStandaloneMode, shouldShowInstallButton } from "./pwa";

function pngDimensions(relativePath: string): { height: number; width: number } {
  const path = fileURLToPath(new URL(`../public/${relativePath}`, import.meta.url));
  const png = readFileSync(path);
  return {
    height: png.readUInt32BE(20),
    width: png.readUInt32BE(16),
  };
}

describe("PWA manifest", () => {
  it("defines the installable Barrels identity and standalone scope", () => {
    expect(pwaManifest).toMatchObject({
      display: "standalone",
      name: "Barrels Hub",
      prefer_related_applications: false,
      scope: "/",
      short_name: "Barrels",
      start_url: "/",
    });
  });

  it("provides correctly sized regular and maskable icons", () => {
    expect(pngDimensions("pwa-192x192.png")).toEqual({ height: 192, width: 192 });
    expect(pngDimensions("pwa-512x512.png")).toEqual({ height: 512, width: 512 });
    expect(pngDimensions("pwa-maskable-192x192.png")).toEqual({ height: 192, width: 192 });
    expect(pngDimensions("pwa-maskable-512x512.png")).toEqual({ height: 512, width: 512 });
    expect(pwaManifest.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sizes: "192x192", src: "/pwa-192x192.png" }),
        expect.objectContaining({ sizes: "512x512", src: "/pwa-512x512.png" }),
        expect.objectContaining({ purpose: "maskable", sizes: "512x512" }),
      ]),
    );
  });
});

describe("PWA install visibility", () => {
  it("shows install only when the browser supplied a prompt and the app is not standalone", () => {
    expect(shouldShowInstallButton(true, false)).toBe(true);
    expect(shouldShowInstallButton(false, false)).toBe(false);
    expect(shouldShowInstallButton(true, true)).toBe(false);
  });

  it("detects standalone display mode and iOS navigator standalone", () => {
    expect(isStandaloneMode(true, false)).toBe(true);
    expect(isStandaloneMode(false, true)).toBe(true);
    expect(isStandaloneMode(false, false)).toBe(false);
  });
});

describe("PWA service worker safety", () => {
  it("uses injectManifest with prompt-based updates and no API runtime cache", () => {
    const configPath = fileURLToPath(new URL("../vite.config.ts", import.meta.url));
    const workerPath = fileURLToPath(new URL("./sw.ts", import.meta.url));
    const mainPath = fileURLToPath(new URL("./main.tsx", import.meta.url));
    const config = readFileSync(configPath, "utf8");
    const worker = readFileSync(workerPath, "utf8");
    const main = readFileSync(mainPath, "utf8");

    expect(config).toContain('strategies: "injectManifest"');
    expect(config).toContain('registerType: "prompt"');
    expect(config).not.toContain("injectionPoint");
    expect(config).not.toContain("runtimeCaching");
    expect(worker).toContain("self.__WB_MANIFEST");
    expect(worker).not.toContain("worker.__WB_MANIFEST");
    expect(worker).toContain("...new Set(");
    expect(worker).toContain('url.pathname.startsWith("/api/")');
    expect(worker).toContain('event.data?.type === "SKIP_WAITING"');
    expect(main).toContain("onNeedRefresh");
    expect(main).toContain("updateServiceWorker(true)");
  });
});
