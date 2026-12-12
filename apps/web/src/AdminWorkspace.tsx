import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { ApiError, getAiHelpCatalog, listAdminDivisions, listAdminLocationDivisions, listAdminLocations } from "./api";
import { appNavigationState } from "./app-navigation";
import { useAuth } from "./auth";
import type { AccessCatalog } from "./admin-user-access-model";
import { useSessionRequestGuard } from "./useSessionRequestGuard";
import "./admin-ux.css";

export const adminCategories = [
  { path: "/admin/users", label: "Utilizatori" },
  { path: "/admin/locations", label: "Locații" },
  { path: "/admin/divisions", label: "Divizii" },
] as const;

export const adminUserPath = (id: string) => `/admin/users?user=${encodeURIComponent(id)}`;
export const adminCatalogPath = (group: "locations" | "divisions", id: string) =>
  `/admin/${group}?item=${encodeURIComponent(id)}`;

type CatalogState = { context: object; state: "loading" | "ready" | "error"; data?: AccessCatalog };

type CatalogContext = {
  catalog: AccessCatalog | null;
  loading: boolean;
  reload: () => Promise<AccessCatalog | null>;
  update: (apply: (catalog: AccessCatalog) => AccessCatalog) => void;
};
const Catalog = createContext<CatalogContext | null>(null);

export function AdminCatalogProvider({ children }: { children: ReactNode }) {
  const { token } = useAuth();
  const { context, begin } = useSessionRequestGuard("administration-catalog");
  const [data, setData] = useState<CatalogState>();
  const reload = useCallback(async () => {
    if (!token) return null;
    const current = begin();
    setData(value => ({ context, state: "loading", data: value?.context === context ? value.data : undefined }));
    try {
      const [locations, divisions, mappings] = await Promise.all([
        listAdminLocations(token), listAdminDivisions(token), listAdminLocationDivisions(token),
      ]);
      if (!current()) return null;
      const catalog = { locations, divisions, mappings };
      setData({ context, state: "ready", data: catalog });
      return catalog;
    } catch (error) {
      if (current()) setData(value => ({ context, state: "error",
        data: error instanceof ApiError && [401, 403].includes(error.status) ? undefined : value?.data,
      }));
      return null;
    }
  }, [begin, context, token]);
  useEffect(() => { void reload(); }, [reload]);

  const update = useCallback((apply: (catalog: AccessCatalog) => AccessCatalog) => {
    setData(current => current?.context === context && current.state === "ready" && current.data
      ? { ...current, data: apply(current.data) } : current);
  }, [context]);
  const current = data?.context === context ? data : undefined;
  return <Catalog.Provider value={{
    catalog: current?.data ?? null,
    loading: !current || current.state === "loading", reload, update,
  }}>{children}</Catalog.Provider>;
}

export function useAdminCatalog() {
  const catalog = useContext(Catalog);
  if (!catalog) throw new Error("AdminCatalogProvider is required");
  return catalog;
}

export function AdminWorkspace() {
  const route = useLocation();
  const { token } = useAuth();
  const { context, begin } = useSessionRequestGuard("administration-ai");
  const [aiAccess, setAiAccess] = useState<object | null>(null);
  useEffect(() => {
    if (!token) return;
    const current = begin();
    const abort = new AbortController();
    void getAiHelpCatalog(token, "other", abort.signal).then(result => {
      if (current() && !abort.signal.aborted) setAiAccess(result.features?.quality ? context : null);
    }).catch(() => undefined);
    return () => abort.abort();
  }, [begin, context, token]);
  return <AdminCatalogProvider>
    <nav className="admin-section-navigation" aria-label="Categorii de administrare">
      {adminCategories.map(({ path, label }) => <NavLink to={path} state={appNavigationState(route)} key={path}>{label}</NavLink>)}
      {aiAccess === context && <NavLink to="/admin/ai-analytics" state={appNavigationState(route)}>Asistent AI</NavLink>}
    </nav>
    <Outlet />
  </AdminCatalogProvider>;
}
