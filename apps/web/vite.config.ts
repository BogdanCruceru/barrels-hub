import { randomUUID } from "node:crypto";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { resolveWebInstallation } from "./src/web-installation";

export default defineConfig(({ mode }) => {
  const installation = resolveWebInstallation(loadEnv(mode, import.meta.dirname, "VITE_").VITE_BRAND_PROFILE);
  const { brand } = installation;
  const buildId = randomUUID();
  const define = { "import.meta.env.VITE_PWA_BUILD_ID": JSON.stringify(buildId), "import.meta.env.VITE_BRAND_PROFILE": JSON.stringify(brand.id) };
  const workerBrand = (): Plugin => ({ name: "worker-brand-profile", config: () => ({ define }) });
  return {
    define,
    plugins: [
      react(),
      { name: "brand-html", transformIndexHtml: { order: "pre", handler: (html) => installation.render(html).replace("</head>", `<meta name="pwa-build" content="${buildId}"></head>`) } },
      { name: "installation-assets", apply: "build", buildStart() {
        for (const fileName of installation.assets) {
          this.emitFile({ type: "asset", fileName, source: readFileSync(resolve(import.meta.dirname, fileName)) });
        }
      } },
      VitePWA({
        strategies: "injectManifest",
        srcDir: "src",
        filename: "sw.ts",
        injectRegister: false,
        manifest: installation.manifest,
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
