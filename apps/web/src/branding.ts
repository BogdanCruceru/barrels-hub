export type BrandId = "barrel-hub" | "report-track";

export interface BrandProfile {
  readonly id: BrandId;
  readonly productName: string;
  readonly serviceName: string;
  readonly shortName: string;
  readonly headerLabel: string;
  readonly brandLine: string | null;
  readonly loginSupportingCopy: string;
  readonly description: string;
  readonly logo: Readonly<{ src: string; headerSrc?: string; alt: string; compact: boolean }>;
  readonly icons: Readonly<{ regular192: string; regular512: string; maskable192: string; maskable512: string }>;
  readonly exportPrefix: BrandId;
  readonly themeColor: string;
  readonly backgroundColor: string;
}

const profiles: Readonly<Record<BrandId, BrandProfile>> = {
  "barrel-hub": {
    id: "barrel-hub",
    productName: "Barrels Hub",
    serviceName: "Barrel Hub",
    shortName: "Barrels",
    headerLabel: "OPERATIONS HUB",
    brandLine: "OPERATIONS HUB",
    loginSupportingCopy: "Taskuri, cereri și decizii într-un singur loc.",
    description: "Platforma operațională Barrels",
    logo: { src: "/barrels-logo-white.png", alt: "Barrels Pub", compact: true },
    icons: {
      regular192: "/pwa-192x192.png",
      regular512: "/pwa-512x512.png",
      maskable192: "/pwa-maskable-192x192.png",
      maskable512: "/pwa-maskable-512x512.png",
    },
    exportPrefix: "barrel-hub",
    themeColor: "#14251e",
    backgroundColor: "#f6f1e8",
  },
  "report-track": {
    id: "report-track",
    productName: "Report & Track",
    serviceName: "Report & Track",
    shortName: "R&Track",
    headerLabel: "REPORT & TRACK",
    brandLine: null,
    loginSupportingCopy: "Report. Assign. Resolve. Verify.",
    description: "Report. Assign. Resolve. Verify.",
    logo: {
      src: "/branding/report-track/cplus/reper-dark.svg",
      headerSrc: "/branding/report-track/cplus/reper-dark.svg",
      alt: "Report & Track",
      compact: false,
    },
    icons: {
      regular192: "/branding/report-track/cplus/reper-192.png",
      regular512: "/branding/report-track/cplus/reper-512.png",
      maskable192: "/branding/report-track/cplus/reper-maskable-192.png",
      maskable512: "/branding/report-track/cplus/reper-maskable-512.png",
    },
    exportPrefix: "report-track",
    themeColor: "#0e121b",
    backgroundColor: "#0e121b",
  },
};

export function resolveBrandProfile(value?: unknown): BrandProfile {
  if (value === undefined) return profiles["barrel-hub"];
  if (value === "barrel-hub" || value === "report-track") return profiles[value];
  // Do not echo an arbitrary environment value into logs.
  throw new Error("Invalid VITE_BRAND_PROFILE: expected barrel-hub or report-track.");
}

export function renderBrandHtml(html: string, brand: BrandProfile): string {
  const values: Record<string, string> = {
    BRAND_PROFILE: brand.id,
    BRAND_NAME: brand.productName,
    BRAND_ICON: brand.icons.regular192,
    // Use the full-bleed, opaque Reper tile for the Apple corner mask.
    BRAND_APPLE_ICON: brand.id === "report-track" ? brand.icons.maskable192 : brand.icons.regular192,
    BRAND_THEME: brand.themeColor,
  };
  return html.replace(/%BRAND_(?:PROFILE|NAME|ICON|APPLE_ICON|THEME)%/g, (token) =>
    values[token.slice(1, -1)]!.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;"),
  );
}
