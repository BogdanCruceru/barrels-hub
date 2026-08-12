import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      manifest: {
        background_color: "#f6f1e8",
        description: "Platforma operațională Barrels",
        display: "standalone",
        name: "Barrels Hub",
        short_name: "Barrels Hub",
        start_url: "/",
        theme_color: "#14251e",
      },
      registerType: "autoUpdate",
    }),
  ],
  server: { port: 5173 },
});
