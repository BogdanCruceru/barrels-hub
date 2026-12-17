import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { resolveBrandProfile, renderBrandHtml } from "./branding";
import { createPwaManifest } from "./pwa-manifest";
import { resolveWebInstallation } from "./web-installation";

const html = readFileSync("index.html", "utf8");
it.each([undefined, "barrel-hub", "report-track"])("preserves the complete %s installation", selection => {
  const profile = resolveBrandProfile(selection);
  const install = resolveWebInstallation(selection);
  expect(install.brand).toBe(profile);
  expect(install.render(html)).toBe(renderBrandHtml(html, profile));
  expect(install.manifest).toEqual(createPwaManifest(profile));
  expect(install.assets).toEqual([]);
});
it.each(["", "dev", "barrel-hub-dev ", "BARREL-HUB-DEV", "report-track-dev"])("rejects %j", value => {
  expect(() => resolveWebInstallation(value)).toThrow("Invalid VITE_BRAND_PROFILE");
});
it("limits the explicit dev variant to install artwork and names across consecutive builds", () => {
  const baseline = resolveWebInstallation();
  const dev = resolveWebInstallation("barrel-hub-dev");
  expect(dev.brand).toBe(baseline.brand);
  expect(dev.manifest).toEqual({ ...baseline.manifest, name: "Barrels DEV", short_name: "Barrels DEV", icons: dev.manifest.icons });
  expect(dev.assets).toEqual(["standard-192", "standard-512", "maskable-192", "maskable-512", "monochrome-512"]
    .map(name => "pwa/devtest/" + name + ".png"));
  expect(dev.manifest.icons.map(icon => icon.purpose ?? "any")).toEqual(["any","any","maskable","maskable","monochrome"]);
  for (const icon of dev.manifest.icons) {
    const bytes = readFileSync(icon.src.slice(1));
    expect(bytes.readUInt32BE(16) + "x" + bytes.readUInt32BE(20)).toBe(icon.sizes);
  }
  expect(dev.render(html)).toBe(baseline.render(html).replace(
    '<link rel="apple-touch-icon" href="/pwa-192x192.png" />',
    '<link rel="apple-touch-icon" href="/pwa/devtest/standard-192.png" />\n    <meta name="apple-mobile-web-app-title" content="Barrels DEV" />',
  ));
  expect(resolveWebInstallation("barrel-hub").manifest).toEqual(baseline.manifest);
  expect(resolveWebInstallation().render(html)).toBe(baseline.render(html));
});
