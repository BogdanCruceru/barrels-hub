import { resolveBrandProfile } from "./branding";

// The Vite build supplies the same validated value to React and the worker.
export const brand = resolveBrandProfile(import.meta.env.VITE_BRAND_PROFILE);
