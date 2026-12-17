import type { ManifestOptions } from "vite-plugin-pwa";

import { resolveBrandProfile, type BrandProfile } from "./branding";
import { shareFilesField, shareTargetPath } from "./share-target/protocol";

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
      ...(brand.id === "report-track" ? [{
        purpose: "monochrome" as const,
        sizes: "512x512",
        src: "/branding/report-track/cplus/reper-monochrome-512.png",
        type: "image/png",
      }] : []),
    ],
    id: "/",
    name: brand.productName,
    prefer_related_applications: false,
    scope: "/",
    share_target: {
      action: shareTargetPath,
      method: "POST",
      enctype: "multipart/form-data",
      params: {
        files: [{
          name: shareFilesField,
          accept: ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/pdf",
            ".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif", ".pdf"],
        }],
      },
    },
    short_name: brand.shortName,
    start_url: "/",
    theme_color: brand.themeColor,
  } satisfies Partial<ManifestOptions>;
}

export const pwaManifest = createPwaManifest(resolveBrandProfile());
