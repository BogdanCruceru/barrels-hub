import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { createPwaManifest } from "./src/pwa-manifest";
import { renderBrandHtml, resolveBrandProfile } from "./src/branding";

export default defineConfig(({ mode }) => {
  const brand = resolveBrandProfile(loadEnv(mode, import.meta.dirname, "VITE_").VITE_BRAND_PROFILE);
  const buildId = randomUUID();
  const define = { "import.meta.env.VITE_PWA_BUILD_ID": JSON.stringify(buildId), "import.meta.env.VITE_BRAND_PROFILE": JSON.stringify(brand.id) };
  const workerBrand = (): Plugin => ({ name: "worker-brand-profile", config: () => ({ define }) });
  return {
    define,
    resolve: { alias: brand.id === "barrel-hub" && mode !== "test"
      ? [{ find: /^\.\/commercial\/entry$/, replacement: resolve(import.meta.dirname,"src/legacy-presentation.ts") }]
      : [] },
    plugins: [
      react(),
      { name: "brand-html", transformIndexHtml: { order: "pre", handler: (html) => renderBrandHtml(html, brand).replace("</head>", `<meta name="pwa-build" content="${buildId}"></head>`) } },
      { name: "commercial-first-paint", transformIndexHtml: { order: "post", handler(html) {
        if (brand.id !== "report-track") return html;
        const path = "/branding/report-track/cplus";
        return html.replace(/<meta name="theme-color"[^>]*>/,
          match => match + `<script src="${path}/theme-init.js"></script><link rel="stylesheet" href="${path}/boot.css">`);
      } } },
      VitePWA({
        strategies: "injectManifest",
        srcDir: "src",
        filename: "sw.ts",
        injectRegister: false,
        manifest: createPwaManifest(brand),
        registerType: "prompt",
        injectManifest: {
          buildPlugins: { vite: [workerBrand()] },
          globPatterns: ["index.html", "**/*.{js,css,png,svg,ico,webmanifest}"],
          globIgnores: brand.id === "barrel-hub"
            ? ["branding/report-track/**"]
            : ["barrels-logo-white.png", "pwa-*.png"],
        },
      }),
    ],
    server: {
      port: 5173,
      proxy: {
        "/api": {
          target: "http://localhost:3000",
        },
      },
    },
  };
});
