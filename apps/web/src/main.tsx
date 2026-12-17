import React from "react";
import ReactDOM from "react-dom/client";
import { createBrowserRouter, RouterProvider, ScrollRestoration } from "react-router-dom";
import { startPwaUpdates } from "./pwa-updates";
import { App } from "./App";
import { AuthProvider } from "./auth";
import { listenForAppInstallation, PwaUpdateNotice, ReleaseSafetyNotice } from "./pwa";
import { startReleaseChecks } from "./api";
import "./styles.css";
import { brand } from "./brand";
import { commercial } from "./commercial/entry";

const root = document.getElementById("root");
if (!root) throw new Error("Elementul root nu există.");

listenForAppInstallation();

const router = createBrowserRouter([{ path: "*", Component: RoutedApp }]);

const application = <>
  <PwaUpdateNotice />
  <ReleaseSafetyNotice />
  <RouterProvider router={router} />
</>;

ReactDOM.createRoot(root).render(
  <React.StrictMode>
    {brand.id === "report-track" && commercial ? <commercial.ThemeProvider>{application}</commercial.ThemeProvider> : application}
  </React.StrictMode>,
);

function RoutedApp() {
  return <AuthProvider><App guardNavigation /><ScrollRestoration /></AuthProvider>;
}

startReleaseChecks();

if (import.meta.env.PROD) startPwaUpdates();
