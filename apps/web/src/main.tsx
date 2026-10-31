import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { registerSW } from "virtual:pwa-register";
import { App } from "./App";
import { AuthProvider } from "./auth";
import { PwaUpdateNotice, ReleaseSafetyNotice, setPwaUpdateAvailable } from "./pwa";
import { preparePwaUpdate } from "./pwa-update-safety";
import { startReleaseChecks } from "./api";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("Elementul root nu există.");

ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <PwaUpdateNotice />
    <ReleaseSafetyNotice />
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
);

startReleaseChecks();

let pwaRegistration: ServiceWorkerRegistration | undefined;
const updateServiceWorker = registerSW({
  immediate: true,
  onRegisteredSW(_url, registration) { pwaRegistration = registration; },
  // The installed plugin ignores updateServiceWorker(false) and otherwise adds
  // a controlling/reload handler. Explicitly prevent reloads in every open tab.
  onNeedReload() {},
  onNeedRefresh() {
    // Activate only. Never install a controller-change handler that reloads an
    // open tab while another tab may start an uncertain operation later.
    setPwaUpdateAvailable(() => preparePwaUpdate(() => updateServiceWorker(false), pwaRegistration));
  },
});
