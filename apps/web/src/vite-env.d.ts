/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  readonly VITE_BRAND_PROFILE?: string;
  readonly VITE_AUTH_RENEWABLE_SESSIONS_MODE?: string;
}
