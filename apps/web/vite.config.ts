import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { pwaManifest } from "./src/pwa-manifest";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      injectRegister: false,
      manifest: pwaManifest,
      registerType: "prompt",
      workbox: {
        cleanupOutdatedCaches: true,
        globPatterns: ["**/*.{js,css,png,svg,ico,webmanifest}"],
        navigateFallback: null,
        runtimeCaching: [],
      },
    }),
  ],
  server: { port: 5173 },
});
