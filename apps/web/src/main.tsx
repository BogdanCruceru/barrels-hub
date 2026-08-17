import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { registerSW } from "virtual:pwa-register";
import { App } from "./App";
import { AuthProvider } from "./auth";
import {
  PwaUpdateNotice,
  pwaUpdateAvailableEvent,
  type PwaUpdateAvailableDetail,
} from "./pwa";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("Elementul root nu există.");

ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <PwaUpdateNotice />
        <App />
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
);

const updateServiceWorker = registerSW({
  immediate: true,
  onNeedRefresh() {
    window.dispatchEvent(
      new CustomEvent<PwaUpdateAvailableDetail>(pwaUpdateAvailableEvent, {
        detail: { applyUpdate: () => updateServiceWorker(true) },
      }),
    );
  },
});
