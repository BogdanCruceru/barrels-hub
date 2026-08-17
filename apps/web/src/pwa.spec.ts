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
