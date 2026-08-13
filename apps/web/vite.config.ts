import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      filename: "service-worker.js",
      injectRegister: false,
      injectManifest: {
        maximumFileSizeToCacheInBytes: 3_000_000,
      },
      manifest: {
        background_color: "#ffffff",
        description: "Platforma operațională Barrels",
        display: "standalone",
        icons: [
          {
            sizes: "192x192",
            src: "/pwa-192x192.png",
            type: "image/png",
          },
          {
            sizes: "512x512",
            src: "/pwa-512x512.png",
            type: "image/png",
          },
        ],
        name: "Barrels Hub",
        short_name: "Barrels Hub",
        start_url: "/",
        theme_color: "#14251e",
      },
      registerType: "autoUpdate",
      srcDir: "src",
      strategies: "injectManifest",
    }),
  ],
  server: { port: 5173 },
});
