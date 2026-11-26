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
    plugins: [
      react(),
      { name: "brand-html", transformIndexHtml: { order: "pre", handler: (html) => renderBrandHtml(html, brand).replace("</head>", `<meta name="pwa-build" content="${buildId}"></head>`) } },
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
