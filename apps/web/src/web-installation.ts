import { renderBrandHtml, resolveBrandProfile } from "./branding";
import { createPwaManifest } from "./pwa-manifest";

// Build-only variant. Neither the application nor the worker sees a new product profile.
export function resolveWebInstallation(selection?: string) {
  const dev = selection === "barrel-hub-dev";
  const brand = resolveBrandProfile(dev ? "barrel-hub" : selection);
  const original = createPwaManifest(brand);
  if (!dev) {
    return { brand, manifest: original, assets: [] as string[],
      render: (html: string) => renderBrandHtml(html, brand) };
  }

  const prefix = "/pwa/devtest/";
  const installName = "Barrels DEV";
  const manifest = {
    ...original,
    name: installName,
    short_name: installName,
    icons: [
      ...original.icons.map(icon => ({
        ...icon,
        src: prefix + (icon.purpose === "maskable" ? "maskable" : "standard")
          + "-" + icon.sizes.split("x")[0] + ".png",
      })),
      { src: prefix + "monochrome-512.png", sizes: "512x512", type: "image/png", purpose: "monochrome" as const },
    ],
  };
  return {
    brand,
    manifest,
    assets: manifest.icons.map(icon => icon.src.slice(1)),
    render(html: string) {
      // Keep the favicon, tab title, in-app copy and push artwork on the original product.
      const source = renderBrandHtml(html, brand);
      const touchIcon = `<link rel="apple-touch-icon" href="${brand.icons.regular192}" />`;
      if (!source.includes(touchIcon)) throw new Error("Missing Apple touch icon in Web template.");
      return source.replace(touchIcon,
        `<link rel="apple-touch-icon" href="${prefix}standard-192.png" />\n    ` +
        `<meta name="apple-mobile-web-app-title" content="${installName}" />`);
    },
  };
}
