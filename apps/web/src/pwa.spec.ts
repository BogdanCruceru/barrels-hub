import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  isStandaloneMode,
  PwaUpdateNotice,
  installInstructions,
} from "./pwa";
import { pwaManifest } from "./pwa-manifest";

const mainPath = fileURLToPath(new URL("./main.tsx", import.meta.url));
const rootCaddyfilePath = fileURLToPath(new URL("../../../Caddyfile", import.meta.url));
const rootWebDockerfilePath = fileURLToPath(new URL("../../../Dockerfile.web", import.meta.url));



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
  it.each([
    ["iPhone Version/18 Mobile Safari/605", "iPhone", 5, "Deschidere ca aplicație web"],
    ["iPhone CriOS/150 Mobile Safari/605", "iPhone", 5, "deschide pagina în Safari"],
    ["Macintosh Version/18 Safari/605", "MacIntel", 5, "ecranul principal"],
    ["Macintosh Version/18 Safari/605", "MacIntel", 0, "Adaugă în Dock"],
    ["Android Chrome/150", "Linux", 5, "ecranul de pornire"],
    ["Windows Chrome/150 Safari/537", "Win32", 0, "meniul Chrome"],
    ["Windows Chrome/150 Safari/537 Edg/150", "Win32", 0, "meniul Edge"],
    ["Windows Firefox/150", "Win32", 0, "Chrome sau Edge"],
  ] as const)("offers platform instructions for %s, %s, %s touch points", (userAgent, platform, maxTouchPoints, expected) => {
    expect(installInstructions({ userAgent, platform, maxTouchPoints })).toContain(expected);
  });

  it("detects standalone display mode and iOS navigator standalone", () => {
    expect(isStandaloneMode(true, false)).toBe(true);
    expect(isStandaloneMode(false, true)).toBe(true);
    expect(isStandaloneMode(false, false)).toBe(false);
  });
});

describe("global PWA update notice", () => {
  it.each(["authenticated routes", "the login page", "an invalid or expired session"])(
    "is mounted independently of auth for %s",
    () => {
      const main = readFileSync(mainPath, "utf8");
      const noticePosition = main.indexOf("<PwaUpdateNotice />");
      const authPosition = main.indexOf("<AuthProvider>");

      expect(noticePosition).toBeGreaterThan(-1);
      expect(authPosition).toBeGreaterThan(-1);
      expect(noticePosition).toBeLessThan(authPosition);
    },
  );

  it("starts with no success notice or mandatory action", () => {
    expect(renderToStaticMarkup(createElement(PwaUpdateNotice))).toBe("");
  });
});

describe("PWA service worker safety", () => {
  it("forwards public Vite configuration before the production Web build", () => {
    const dockerfile = readFileSync(rootWebDockerfilePath, "utf8");
    const buildPosition = dockerfile.indexOf("RUN pnpm --filter @barrels/contracts build");

    expect(dockerfile).toContain("ARG VITE_API_URL");
    expect(dockerfile).toContain("ENV VITE_API_URL=$VITE_API_URL");
    expect(dockerfile).toContain("ARG VITE_AUTH_RENEWABLE_SESSIONS_MODE");
    expect(dockerfile).toContain(
      "ENV VITE_AUTH_RENEWABLE_SESSIONS_MODE=$VITE_AUTH_RENEWABLE_SESSIONS_MODE",
    );
    expect(dockerfile.indexOf("ARG VITE_AUTH_RENEWABLE_SESSIONS_MODE")).toBeLessThan(
      buildPosition,
    );
    expect(dockerfile.indexOf("ENV VITE_AUTH_RENEWABLE_SESSIONS_MODE=")).toBeLessThan(
      buildPosition,
    );
    expect(dockerfile).not.toContain("VITE_AUTH_RENEWABLE_SESSIONS_MODE=pilot");
    expect(dockerfile).not.toContain("VITE_AUTH_RENEWABLE_SESSIONS_MODE=enabled");
  });

  it("uses injectManifest with application-controlled activation and excludes API requests", () => {
    const configPath = fileURLToPath(new URL("../vite.config.ts", import.meta.url));
    const workerPath = fileURLToPath(new URL("./sw.ts", import.meta.url));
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
    expect(worker).toContain('tryActivate()');
    expect(worker).toContain('worker.addEventListener("push"');
    expect(worker).toContain('worker.addEventListener("notificationclick"');
    expect(worker).toContain("parsePushPayload");
    expect(worker).toContain("allowedPushNotificationTarget");
    expect(main).toContain("startPwaUpdates()");
    expect(main).not.toContain("updateServiceWorker(false)");
  });

  it("keeps API requests outside both the SPA fallback and service-worker cache", () => {
    const caddyfile = readFileSync(rootCaddyfilePath, "utf8");
    const workerPath = fileURLToPath(new URL("./sw.ts", import.meta.url));
    const worker = readFileSync(workerPath, "utf8");
    const apiHandlePosition = caddyfile.indexOf("handle @api");
    const spaHandlePosition = caddyfile.indexOf("handle {");

    expect(caddyfile).toContain("@api path /api /api/*");
    expect(caddyfile).toContain("reverse_proxy {$API_PROXY_UPSTREAM}");
    expect(caddyfile).not.toContain("handle_path");
    expect(apiHandlePosition).toBeGreaterThan(-1);
    expect(spaHandlePosition).toBeGreaterThan(apiHandlePosition);
    expect(worker).toContain('url.pathname.startsWith("/api/")');
  });

  it("proxies local API requests without rewriting their path", () => {
    const configPath = fileURLToPath(new URL("../vite.config.ts", import.meta.url));
    const config = readFileSync(configPath, "utf8");

    expect(config).toContain('"/api": {');
    expect(config).toContain('target: "http://localhost:3000"');
    expect(config).not.toContain("rewrite:");
  });
});
