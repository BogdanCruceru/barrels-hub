import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { startPwaUpdates } from "./pwa-updates";
import { App } from "./App";
import { AuthProvider } from "./auth";
import { listenForAppInstallation, PwaUpdateNotice, ReleaseSafetyNotice } from "./pwa";
import { startReleaseChecks } from "./api";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("Elementul root nu există.");

listenForAppInstallation();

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

if (import.meta.env.PROD) startPwaUpdates();
