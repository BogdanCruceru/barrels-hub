import React from "react";
import ReactDOM from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { ThreadLeaveGuard } from "./communications/ThreadLeaveGuard";
import { startPwaUpdates } from "./pwa-updates";
import { App } from "./App";
import { AuthProvider } from "./auth";
import { listenForAppInstallation, PwaUpdateNotice, ReleaseSafetyNotice } from "./pwa";
import { startReleaseChecks } from "./api";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("Elementul root nu există.");

listenForAppInstallation();

const router = createBrowserRouter([{ path: "*", Component: RoutedApp }]);

ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <PwaUpdateNotice />
    <ReleaseSafetyNotice />
    <RouterProvider router={router} />
  </React.StrictMode>,
);

function RoutedApp() {
  return <AuthProvider><ThreadLeaveGuard /><App /></AuthProvider>;
}

startReleaseChecks();

if (import.meta.env.PROD) startPwaUpdates();
