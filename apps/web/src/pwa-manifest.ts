import type { ManifestOptions } from "vite-plugin-pwa";

export const pwaManifest = {
  background_color: "#f6f1e8",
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
    {
      purpose: "maskable",
      sizes: "192x192",
      src: "/pwa-maskable-192x192.png",
      type: "image/png",
    },
    {
      purpose: "maskable",
      sizes: "512x512",
      src: "/pwa-maskable-512x512.png",
      type: "image/png",
    },
  ],
  id: "/",
  name: "Barrels Hub",
  prefer_related_applications: false,
  scope: "/",
  short_name: "Barrels",
  start_url: "/",
  theme_color: "#14251e",
} satisfies Partial<ManifestOptions>;
