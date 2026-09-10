import type { ManifestOptions } from "vite-plugin-pwa";

import { resolveBrandProfile, type BrandProfile } from "./branding";

export function createPwaManifest(brand: BrandProfile) {
  return {
    background_color: brand.backgroundColor,
    description: brand.description,
    display: "standalone",
    icons: [
      {
        sizes: "192x192",
        src: brand.icons.regular192,
        type: "image/png",
      },
      {
        sizes: "512x512",
        src: brand.icons.regular512,
        type: "image/png",
      },
      {
        purpose: "maskable",
        sizes: "192x192",
        src: brand.icons.maskable192,
        type: "image/png",
      },
      {
        purpose: "maskable",
        sizes: "512x512",
        src: brand.icons.maskable512,
        type: "image/png",
      },
    ],
    id: "/",
    name: brand.productName,
    prefer_related_applications: false,
    scope: "/",
    short_name: brand.shortName,
    start_url: "/",
    theme_color: brand.themeColor,
  } satisfies Partial<ManifestOptions>;
}

export const pwaManifest = createPwaManifest(resolveBrandProfile());
