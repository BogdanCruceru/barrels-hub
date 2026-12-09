import type {
  AdminAccessConfigurationInput,
  AdminUserAccessStateDto,
  AdminUserDto,
  RoleCode,
} from "@barrels/contracts";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { AdminUsersPage } from "../AdminUsersPage";
import { AdminCatalogProvider } from "../AdminWorkspace";
import { managedNavigationBlocker, NavigationLeaveGuard } from "../NavigationLeaveGuard";
import type { AccessCatalog } from "../admin-user-access-model";
import { dispatchClick, dispatchEventInAct, flushReact, mountReact } from "./mounted-react";

export const stamp = "2026-09-07T00:00:00.000Z";
export const uid = "10000000-0000-4000-8000-000000000001";
export const tokenA = `v1:${"a".repeat(64)}`;
export const tokenB = `v1:${"b".repeat(64)}`;
export function catalogFixture(): AccessCatalog {
  const locations = [
    "Locație nouă din catalog",
    "Restaurant Nava",
    "Corner Pub",
    "Locație veche",
  ].map((name, i) => ({
    id: `30000000-0000-4000-8000-00000000000${i + 1}`,
    code: `LOC${i}`,
    name,
    active: i !== 3,
    createdAt: stamp,
    updatedAt: stamp,
  }));
  const divisions = ["Contabilitate / Financiar", "Bucătărie", "Divizie veche"].map((name, i) => ({
    id: `40000000-0000-4000-8000-00000000000${i + 1}`,
    code: ["FINANCE", "FOOD", "OLD"][i]!,
    name,
    active: i !== 2,
    createdAt: stamp,
    updatedAt: stamp,
  }));
  const mappings = locations.flatMap((location, i) =>
    divisions.map((division, j) => ({
      id: `50000000-0000-4000-8000-0000000000${i}${j}`,
      locationId: location.id,
      divisionId: division.id,
      active: location.active && division.active,
      createdAt: stamp,
      updatedAt: stamp,
    })),
  );
  return { locations, divisions, mappings };
}
export function snapshotFixture(
  catalog: AccessCatalog,
  roles: RoleCode[] = ["DIVISION_MANAGER"],
  desired: AdminAccessConfigurationInput = {
    memberships: [],
    managementScopes: [
      { locationId: catalog.locations[0]!.id, divisionId: catalog.divisions[0]!.id },
    ],
  },
): AdminUserAccessStateDto {
  return {
    id: uid,
    displayName: "Utilizator Test",
    employeeCode: "user.test",
    active: true,
    roles,
    locationIds: [catalog.locations[0]!.id],
    createdAt: stamp,
    updatedAt: stamp,
    accessStateToken: tokenA,
    accessConfiguration: {
      memberships: desired.memberships.map((pair, i) => ({
        ...pair,
        id: `60000000-0000-4000-8000-00000000000${i}`,
        userId: uid,
        active: true,
        createdAt: stamp,
        updatedAt: stamp,
      })),
      managementScopes: desired.managementScopes.map((pair, i) => ({
        ...pair,
        id: `70000000-0000-4000-8000-00000000000${i}`,
        userId: uid,
        active: true,
        createdAt: stamp,
        updatedAt: stamp,
        locationCode: "LOC",
        locationName: "Locație",
        divisionCode: pair.divisionId ? "FINANCE" : null,
        divisionName: pair.divisionId ? "Financiar" : null,
      })),
    },
  };
}
export const json = (value: unknown, status = 200): Response =>
  new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
export interface RecordedRequest {
  path: string;
  method: string;
  body: Record<string, unknown> | null;
  headers: Headers;
}
export function httpFixture() {
  const catalog = catalogFixture();
  const state = snapshotFixture(catalog);
  let created = 10;
  const api = {
    catalog,
    users: [state] as AdminUserDto[],
    states: new Map([[uid, state]]),
    requests: [] as RecordedRequest[],
    overrides: new Map<string, (request: RecordedRequest) => Response | Promise<Response>>(),
    fetch: async (url: string | URL | Request, options: RequestInit = {}): Promise<Response> => {
      const endpoint = String(url).split("/api/v1")[1]!;
      const path = endpoint.split("?")[0]!;
      const method = options.method ?? "GET";
      const request = {
        path,
        method,
        body: options.body ? (JSON.parse(String(options.body)) as Record<string, unknown>) : null,
        headers: new Headers(options.headers),
      };
      api.requests.push(request);
      const override = api.overrides.get(`${method} ${endpoint}`) ?? api.overrides.get(`${method} ${path}`);
      if (override) return override(request);
      if (method === "GET") {
        if (path === "/admin/users") return json(api.users);
        if (path === "/admin/locations") return json(api.catalog.locations);
        if (path === "/admin/divisions") return json(api.catalog.divisions);
        if (path === "/admin/location-divisions") return json(api.catalog.mappings);
        if (path.endsWith("/access-state")) return json(api.states.get(path.split("/")[3]!));
      }
      if (
        (method === "POST" && path === "/admin/users") ||
        (method === "PATCH" && path.startsWith("/admin/users/"))
      ) {
        const input = request.body!;
        const id = method === "POST" ? `10000000-0000-4000-8000-${String(++created).padStart(12, "0")}` : path.split("/")[3]!;
        const previous = api.states.get(id);
        const next = {
          ...snapshotFixture(
            api.catalog,
            input.roles as RoleCode[],
            input.accessConfiguration as AdminAccessConfigurationInput,
          ),
          id,
          active: input.active as boolean,
          displayName: input.displayName as string,
          employeeCode: input.employeeCode as string,
          email: input.email as string,
          locationIds: input.locationIds as string[],
          accessStateToken: tokenB,
        };
        for (const collection of ["memberships", "managementScopes"] as const) {
          for (const row of next.accessConfiguration[collection]) row.userId = id;
          const before = previous?.accessConfiguration[collection] ?? [];
          for (const old of before) {
            if (!next.accessConfiguration[collection].some(row => row.locationId === old.locationId && row.divisionId === old.divisionId)) {
              if (collection === "memberships" && old.divisionId !== null) next.accessConfiguration.memberships.push({ ...old, divisionId: old.divisionId, active: false });
              else if (collection === "managementScopes" && "locationCode" in old) next.accessConfiguration.managementScopes.push({ ...old, active: false });
            }
          }
        }
        api.states.set(id, next);
        api.users = previous ? api.users.map(row => row.id === id ? next : row) : [...api.users, next];
        return json(next);
      }
      throw new Error(`Unexpected HTTP request: ${method} ${path}`);
    },
  };
  return api;
}
export type AdminHttpFixture = ReturnType<typeof httpFixture>;
export async function mountAdminUsers(initial = "/admin/users") {
  const router = createMemoryRouter([{ path: "/admin/users", element: <AdminCatalogProvider>
    <NavigationLeaveGuard getReason={managedNavigationBlocker} /><AdminUsersPage />
  </AdminCatalogProvider> }], { initialEntries: [initial] });
  const page = await mountReact(<RouterProvider router={router} />);
  await settle();
  return { ...page, router };
}
export async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) await flushReact();
}
export function button(container: HTMLElement, text: string): HTMLButtonElement {
  const result = [...container.querySelectorAll("button")].find(
    (row) => row.textContent?.trim() === text,
  );
  if (!result) throw new Error(`Missing button: ${text}`);
  return result;
}
export function choice(container: HTMLElement, text: string): HTMLInputElement {
  const result = [
    ...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"], input[type="radio"]'),
  ].find(
    (row) =>
      row.getAttribute("aria-label") === text || row.closest("label")?.textContent?.trim() === text,
  );
  if (!result) throw new Error(`Missing choice: ${text}`);
  return result;
}
export async function clickChoice(container: HTMLElement, text: string): Promise<void> {
  await dispatchClick(choice(container, text));
}
export async function fill(container: HTMLElement, name: string, value: string): Promise<void> {
  const input = container.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  await dispatchEventInAct(input, new Event("input", { bubbles: true }));
}
export async function submit(container: HTMLElement): Promise<void> {
  await dispatchEventInAct(
    container.querySelector("form")!,
    new Event("submit", { bubbles: true, cancelable: true }),
  );
  await settle();
}
export const mutations = (api: AdminHttpFixture) =>
  api.requests.filter((request) => request.method !== "GET");
