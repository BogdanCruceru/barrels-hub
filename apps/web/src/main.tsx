import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { registerSW } from "virtual:pwa-register";
import { App } from "./App";
import { AuthProvider } from "./auth";
import { PwaUpdateNotice, ReleaseSafetyNotice, setPwaUpdateAvailable } from "./pwa";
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

const updateServiceWorker = registerSW({
  immediate: true,
  onNeedRefresh() {
    // Activate only. Never install a controller-change handler that reloads an
    // open tab while another tab may start an uncertain operation later.
    setPwaUpdateAvailable(() => updateServiceWorker(false));
  },
});
