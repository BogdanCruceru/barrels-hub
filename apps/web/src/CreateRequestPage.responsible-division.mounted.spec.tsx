// @vitest-environment jsdom

import type { AuthPrincipal, WorkRequestDto } from "@barrels/contracts";
import { createElement } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "./auth";
import { saveStoredAuthSession } from "./auth-session";
import { CreateRequestPage } from "./CreateRequestPage";
import {
  dispatchClick,
  dispatchEventInAct,
  enableReactActEnvironment,
  flushReact,
  type MountedReact,
  mountReact,
} from "./test/mounted-react";

const apiMocks = vi.hoisted(() => ({
  createRequest: vi.fn(),
  getMe: vi.fn(),
  listAssignableUsers: vi.fn(),
  listAssignmentDivisionOptions: vi.fn(),
  listLocations: vi.fn(),
}));

vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  createRequest: apiMocks.createRequest,
  getMe: apiMocks.getMe,
  listAssignableUsers: apiMocks.listAssignableUsers,
  listAssignmentDivisionOptions: apiMocks.listAssignmentDivisionOptions,
  listLocations: apiMocks.listLocations,
}));

vi.mock("./attachments/InitialRequestPhotoUploader", () => ({
  InitialRequestPhotoUploader: () => createElement("div", null, "Fotografii test"),
}));

const locationA = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const locationB = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02";
const assigneeId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4103";
const divisionA = "20000000-0000-4000-8000-000000000001";
const divisionB = "20000000-0000-4000-8000-000000000002";
const manager: AuthPrincipal = {
  displayName: "Synthetic Manager",
  locationIds: [locationA, locationB],
  roles: ["EXECUTIVE_MANAGER"],
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
};
const assignee = {
  displayName: "Synthetic Operator",
  id: assigneeId,
  locationIds: [locationA, locationB],
  roles: ["STAFF"],
} as const;

function createdRequest(): WorkRequestDto {
  return {
    code: "BR-TEST-DIVISION",
    createdAt: "2026-09-04T00:00:00.000Z",
    description: "Synthetic request",
    id: "84f652d3-12c0-4e31-8373-1a4785fb58ef",
    kind: "PROBLEM_REPORT",
    locationId: locationA,
    reportedSeverity: "NORMAL",
    reporterId: manager.userId,
    status: "ASSIGNED",
    title: "Synthetic problem",
    updatedAt: "2026-09-04T00:00:00.000Z",
  };
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(reason: unknown): void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

function labelSelect(container: ParentNode, text: string): HTMLSelectElement {
  const label = Array.from(container.querySelectorAll("label")).find(
    (candidate) => candidate.childNodes[0]?.textContent?.trim() === text,
  );
  const select = label?.querySelector("select");
  if (!(select instanceof HTMLSelectElement)) throw new Error(`${text} select is missing.`);
  return select;
}

function labelControl(container: ParentNode, text: string): HTMLInputElement | HTMLTextAreaElement {
  const label = Array.from(container.querySelectorAll("label")).find(
    (candidate) => candidate.childNodes[0]?.textContent?.trim() === text,
  );
  const control = label?.querySelector("input, textarea");
  if (!(control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement)) {
    throw new Error(`${text} control is missing.`);
  }
  return control;
}

function exactButton(container: ParentNode, text: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll("button")).find(
    (candidate) => candidate.textContent?.trim() === text,
  );
  if (!(button instanceof HTMLButtonElement)) throw new Error(`${text} button is missing.`);
  return button;
}

async function changeValue(
  control: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
): Promise<void> {
  const prototype =
    control instanceof HTMLInputElement
      ? HTMLInputElement.prototype
      : control instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLSelectElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(control, value);
  await dispatchEventInAct(
    control,
    new Event(control instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }),
  );
  await flushReact();
}

describe("CreateRequestPage Responsible Division assignment", () => {
  const mountedRoots: MountedReact[] = [];
  let restoreActEnvironment: (() => void) | undefined;

  beforeEach(() => {
    restoreActEnvironment = enableReactActEnvironment();
    localStorage.clear();
    for (const mock of Object.values(apiMocks)) mock.mockReset();
    saveStoredAuthSession(localStorage, { principal: manager, token: "test-token" });
    apiMocks.getMe.mockResolvedValue(manager);
    apiMocks.listLocations.mockResolvedValue([
      { id: locationA, name: "Barrels Pub" },
      { id: locationB, name: "Restaurant Nava" },
    ]);
    apiMocks.listAssignableUsers.mockResolvedValue([assignee]);
    apiMocks.listAssignmentDivisionOptions.mockResolvedValue([
      { code: "TECHNICAL", divisionId: divisionA, name: "Întreținere / Tehnic" },
    ]);
    apiMocks.createRequest.mockResolvedValue(createdRequest());
  });

  afterEach(async () => {
    for (const mounted of mountedRoots.splice(0).reverse()) await mounted.unmount();
    localStorage.clear();
    restoreActEnvironment?.();
    vi.restoreAllMocks();
  });

  async function mountPage(): Promise<MountedReact> {
    const mounted = await mountReact(
      createElement(
        MemoryRouter,
        { initialEntries: ["/new?kind=PROBLEM_REPORT"] },
        createElement(
          AuthProvider,
          null,
          createElement(
            Routes,
            null,
            createElement(Route, { element: createElement(CreateRequestPage), path: "/new" }),
            createElement(Route, {
              element: createElement("div", null, "Cereri"),
              path: "/requests",
            }),
          ),
        ),
      ),
    );
    mountedRoots.push(mounted);
    for (let index = 0; index < 5; index += 1) await flushReact();
    return mounted;
  }

  it.each(["EXECUTIVE_MANAGER", "DIVISION_MANAGER"] as const)(
    "requires and submits an authoritative Division for %s direct assignment",
    async (role) => {
      const current = { ...manager, roles: [role] };
      saveStoredAuthSession(localStorage, { principal: current, token: "test-token" });
      apiMocks.getMe.mockResolvedValue(current);
      const mounted = await mountPage();

      expect(apiMocks.listAssignmentDivisionOptions).toHaveBeenCalledWith("test-token", locationA);
      expect(mounted.container.textContent).toContain("TECHNICAL — Întreținere / Tehnic");
      expect(mounted.container.textContent).toContain("Selectează divizia responsabilă.");
      await changeValue(labelSelect(mounted.container, "Responsabil"), assigneeId);
      await changeValue(labelSelect(mounted.container, "Divizie responsabilă"), divisionA);
      await changeValue(labelControl(mounted.container, "Data termenului"), "2030-09-03");
      await changeValue(labelSelect(mounted.container, "Ora"), "18");
      await changeValue(labelControl(mounted.container, "Titlu"), "Synthetic problem");
      await changeValue(labelControl(mounted.container, "Descriere"), "Synthetic request");
      await dispatchClick(exactButton(mounted.container, "Trimite cererea"));
      await flushReact();

      expect(apiMocks.createRequest).toHaveBeenCalledWith(
        "test-token",
        expect.objectContaining({
          assigneeId,
          locationId: locationA,
          responsibleDivisionId: divisionA,
        }),
        expect.any(String),
      );
    },
  );

  it.each(["STAFF", "LOCATION_MANAGER"] as const)(
    "keeps the %s reporter flow unchanged and omits Division",
    async (role) => {
      const reporter = { ...manager, roles: [role] };
      saveStoredAuthSession(localStorage, { principal: reporter, token: "test-token" });
      apiMocks.getMe.mockResolvedValue(reporter);
      const mounted = await mountPage();

      expect(mounted.container.textContent).not.toContain("Divizie responsabilă");
      expect(apiMocks.listAssignmentDivisionOptions).not.toHaveBeenCalled();
      await changeValue(labelControl(mounted.container, "Titlu"), "Synthetic report");
      await changeValue(labelControl(mounted.container, "Descriere"), "Synthetic request");
      await dispatchClick(exactButton(mounted.container, "Trimite cererea"));
      await flushReact();

      const input = apiMocks.createRequest.mock.calls[0]?.[1];
      expect(JSON.parse(JSON.stringify(input))).not.toHaveProperty("responsibleDivisionId");
    },
  );

  it("clears the selection on Location change and ignores the old Location response", async () => {
    const first = deferred<Array<{ code: string; divisionId: string; name: string }>>();
    const second = deferred<Array<{ code: string; divisionId: string; name: string }>>();
    apiMocks.listAssignmentDivisionOptions.mockImplementation(
      (_token: string, currentLocationId: string) =>
        currentLocationId === locationA ? first.promise : second.promise,
    );
    const mounted = await mountPage();

    await changeValue(labelSelect(mounted.container, "Locația"), locationB);
    second.resolve([{ code: "FOOD", divisionId: divisionB, name: "Bucătărie / Food" }]);
    await flushReact();
    expect(mounted.container.textContent).toContain("FOOD — Bucătărie / Food");

    first.resolve([{ code: "TECHNICAL", divisionId: divisionA, name: "Old Location" }]);
    await flushReact();
    expect(mounted.container.textContent).not.toContain("Old Location");

    const division = labelSelect(mounted.container, "Divizie responsabilă");
    await changeValue(division, divisionB);
    await changeValue(labelSelect(mounted.container, "Locația"), locationA);
    expect(labelSelect(mounted.container, "Divizie responsabilă").value).toBe("");
  });

  it("blocks submission for empty options and exposes a safe retriable load error", async () => {
    apiMocks.listAssignmentDivisionOptions
      .mockRejectedValueOnce(new Error("raw synthetic failure"))
      .mockResolvedValueOnce([]);
    const mounted = await mountPage();

    expect(mounted.container.textContent).toContain(
      "Diviziile disponibile nu au putut fi încărcate. Încearcă din nou.",
    );
    expect(mounted.container.textContent).not.toContain("raw synthetic failure");
    expect(exactButton(mounted.container, "Trimite cererea").disabled).toBe(true);
    await dispatchClick(exactButton(mounted.container, "Reîncearcă"));
    await flushReact();
    await flushReact();

    expect(mounted.container.textContent).toContain(
      "Nu există o divizie activă configurată pentru această locație.",
    );
    expect(exactButton(mounted.container, "Trimite cererea").disabled).toBe(true);
  });
});
