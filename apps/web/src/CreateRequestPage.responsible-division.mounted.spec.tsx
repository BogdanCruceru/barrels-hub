// @vitest-environment jsdom

import type { AuthPrincipal, WorkRequestDto } from "@barrels/contracts";
import { createElement } from "react";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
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
  canWriteProblemTriage: vi.fn(),
  createRequest: vi.fn(),
  getMe: vi.fn(),
  getReleaseCompatibility: vi.fn(),
  listAssignableUsers: vi.fn(),
  listAssignmentDivisionOptions: vi.fn(),
  listAssignmentEligibleAssignees: vi.fn(),
  listRequestManagementLocations: vi.fn(),
  listLocations: vi.fn(),
  supportsProblemAssignment: vi.fn(),
  listProblemAssignmentOptions: vi.fn(),
  listProblemAssignmentAssignees: vi.fn(),
  listReportDivisions: vi.fn(),
  checkReleaseCompatibility: vi.fn(),
}));

vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  canWriteProblemTriage: apiMocks.canWriteProblemTriage,
  createRequest: apiMocks.createRequest,
  getMe: apiMocks.getMe,
  getReleaseCompatibility: apiMocks.getReleaseCompatibility,
  listAssignableUsers: apiMocks.listAssignableUsers,
  listRequestAssignmentDivisionOptions: apiMocks.listAssignmentDivisionOptions,
  listRequestAssignmentEligibleAssignees: apiMocks.listAssignmentEligibleAssignees,
  listRequestManagementLocations: apiMocks.listRequestManagementLocations,
  listLocations: apiMocks.listLocations,
  supportsProblemAssignment: apiMocks.supportsProblemAssignment,
  listProblemAssignmentOptions: apiMocks.listProblemAssignmentOptions,
  listProblemAssignmentAssignees: apiMocks.listProblemAssignmentAssignees,
  listReportDivisions: apiMocks.listReportDivisions,
  checkReleaseCompatibility: apiMocks.checkReleaseCompatibility,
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

function primarySubmit(container: ParentNode): HTMLButtonElement {
  const submit = container.querySelector("form > button.primary[type=submit]");
  if (!(submit instanceof HTMLButtonElement)) throw new Error("Missing primary submit");
  return submit;
}

function directCheckbox(container: ParentNode): HTMLInputElement {
  const label = Array.from(container.querySelectorAll("label"))
    .find(item => item.textContent?.includes("Atribuie direct ca Task"));
  const checkbox = label?.querySelector("input[type=checkbox]");
  if (!(checkbox instanceof HTMLInputElement)) throw new Error("Missing direct assignment checkbox");
  return checkbox;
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

function deadlinePopup(): HTMLElement {
  const popup = document.querySelector(".ant-picker-dropdown");
  if (!(popup instanceof HTMLElement)) throw new Error("Deadline picker popup is missing.");
  return popup;
}

function nextYearDeadlineDate(): string {
  const date = new Date();
  date.setFullYear(date.getFullYear() + 1);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

async function chooseDeadline(
  container: HTMLElement,
  date: string,
  hour: string,
  minute: string,
): Promise<void> {
  await dispatchClick(labelControl(container, "Data termenului"));
  await flushReact();
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const cell = deadlinePopup().querySelector(`td[title="${date}"]`);
    if (cell instanceof HTMLTableCellElement) {
      await dispatchClick(cell);
      break;
    }
    const next = deadlinePopup().querySelector(".ant-picker-header-next-btn");
    if (!(next instanceof HTMLElement)) throw new Error(`Date cell ${date} is missing.`);
    await dispatchClick(next);
    await flushReact();
  }
  const columns = deadlinePopup().querySelectorAll(".ant-picker-time-panel-column");
  const hourCell = Array.from(columns.item(0)?.querySelectorAll("li") ?? []).find(
    (candidate) => candidate.textContent?.trim() === hour,
  );
  if (!(hourCell instanceof HTMLLIElement)) throw new Error(`Hour cell ${hour} is missing.`);
  await dispatchClick(hourCell);
  const minuteCell = Array.from(columns.item(1)?.querySelectorAll("li") ?? []).find(
    (candidate) => candidate.textContent?.trim() === minute,
  );
  if (!(minuteCell instanceof HTMLLIElement)) throw new Error(`Minute cell ${minute} is missing.`);
  await dispatchClick(minuteCell);
  const ok = deadlinePopup().querySelector(".ant-picker-ok button");
  if (!(ok instanceof HTMLButtonElement)) throw new Error("Deadline confirmation button is missing.");
  await dispatchClick(ok);
  await flushReact();
}

describe("CreateRequestPage Responsible Division assignment", () => {
  const mountedRoots: MountedReact[] = [];
  let restoreActEnvironment: (() => void) | undefined;

  beforeEach(() => {
    restoreActEnvironment = enableReactActEnvironment();
    vi.stubGlobal("ResizeObserver", class {
      observe(): void {}
      disconnect(): void {}
      unobserve(): void {}
    });
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn(() => ({
        addEventListener: vi.fn(), addListener: vi.fn(), matches: false, media: "",
        removeEventListener: vi.fn(), removeListener: vi.fn(),
      })),
      writable: true,
    });
    localStorage.clear();
    for (const mock of Object.values(apiMocks)) mock.mockReset();
    saveStoredAuthSession(localStorage, { principal: manager, token: "test-token" });
    apiMocks.getMe.mockResolvedValue(manager);
    apiMocks.getReleaseCompatibility.mockReturnValue("ready");
    apiMocks.listRequestManagementLocations.mockImplementation(async () => {
      const actor = await apiMocks.getMe();
      return actor.roles.includes("EXECUTIVE_MANAGER") ? actor.locationIds : [];
    });
    apiMocks.listLocations.mockResolvedValue([
      { id: locationA, name: "Barrels Pub" },
      { id: locationB, name: "Restaurant Nava" },
    ]);
    apiMocks.listAssignableUsers.mockResolvedValue([assignee]);
    apiMocks.listAssignmentEligibleAssignees.mockResolvedValue([
      { displayName: assignee.displayName, userId: assigneeId },
    ]);
    apiMocks.listAssignmentDivisionOptions.mockResolvedValue([
      { code: "TECHNICAL", divisionId: divisionA, name: "Întreținere / Tehnic" },
    ]);
    apiMocks.supportsProblemAssignment.mockReturnValue(false);
    apiMocks.canWriteProblemTriage.mockReturnValue(false);
    apiMocks.checkReleaseCompatibility.mockResolvedValue(true);
    apiMocks.createRequest.mockResolvedValue(createdRequest());
  });

  afterEach(async () => {
    for (const mounted of mountedRoots.splice(0).reverse()) await mounted.unmount();
    localStorage.clear();
    vi.unstubAllGlobals();
    restoreActEnvironment?.();
    vi.restoreAllMocks();
    vi.useRealTimers();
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
              element: createElement("div", null, "Cereri", createElement(Link, {
                to: "/new?kind=PROBLEM_REPORT",
              }, "Raportează din nou")),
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

  async function fillDetails(container: HTMLElement): Promise<void> {
    await chooseDeadline(container, nextYearDeadlineDate(), "18", "00");
    await changeValue(labelControl(container, "Titlu"), "Synthetic problem");
    await changeValue(labelControl(container, "Descriere"), "Synthetic request");
  }

  async function submitForm(container: HTMLElement): Promise<void> {
    const form = container.querySelector("form");
    if (!form) throw new Error("Form is missing.");
    await dispatchEventInAct(form, new Event("submit", { bubbles: true, cancelable: true }));
    await flushReact();
  }

  function twoDivisions(): void {
    apiMocks.listAssignmentDivisionOptions.mockResolvedValue([
      { code: "DINING", divisionId: divisionA, name: "Sala de mese" },
      { code: "TECHNICAL", divisionId: divisionB, name: "Întreținere / Tehnic" },
    ]);
  }

  function useScopedApi(roles: AuthPrincipal["roles"] = ["DIVISION_MANAGER"]): void {
    const principal = { ...manager, roles };
    saveStoredAuthSession(localStorage, { principal, token: "test-token" });
    apiMocks.getMe.mockResolvedValue(principal);
    apiMocks.supportsProblemAssignment.mockReturnValue(true);
    apiMocks.listProblemAssignmentOptions.mockResolvedValue({
      mode: "DIRECT_OPTIONAL",
      divisions: [{ code: "FINANCE", divisionId: divisionA, name: "Financiar Contabil" }],
    });
    apiMocks.listProblemAssignmentAssignees.mockResolvedValue([{ displayName: "Operator sintetic", userId: assigneeId }]);
  }

  function useTriageCatalog(): void {
    apiMocks.canWriteProblemTriage.mockReturnValue(true);
    apiMocks.listReportDivisions.mockResolvedValue([
      { code: "FIN", name: "Financiar Contabil", divisionId: divisionA },
      { code: "TECH", name: "Tehnic", divisionId: divisionB },
    ]);
  }

  it.each([[divisionA, divisionB], [divisionA, ""], ["", divisionB]] as const)(
    "starts each ordinary report with an empty triage selection and distinct identity", async (one, two) => {
      useScopedApi(["STAFF"]);
      useTriageCatalog();
      apiMocks.listProblemAssignmentOptions.mockResolvedValue({ mode: "REPORT_ONLY", divisions: [] });
      const { container } = await mountPage();
      for (const [index, division] of [one, two].entries()) {
        const catalog = labelSelect(container, "Divizia responsabilă (opțional)");
        expect(catalog.value).toBe("");
        expect(container.textContent).not.toContain("Data termenului");
        if (division) await changeValue(catalog, division);
        await changeValue(labelControl(container, "Titlu"), `Raport consecutiv ${index}`);
        await changeValue(labelControl(container, "Descriere"), `Descriere ${index}`);
        apiMocks.createRequest.mockResolvedValueOnce({ ...createdRequest(), id: crypto.randomUUID(), code: `BH-${index}` });
        await dispatchClick(primarySubmit(container));
        await flushReact();
        const sent = apiMocks.createRequest.mock.calls[index]?.[1];
        expect(sent.submissionMode).toBe("REPORT");
        expect(sent.triageDivisionId).toBe(division || undefined);
        expect(sent.assigneeId).toBeUndefined();
        if (index === 0) {
          const link = container.querySelector("a[href='/new?kind=PROBLEM_REPORT']");
          if (!(link instanceof HTMLElement)) throw new Error("Missing link to a new report");
          await dispatchClick(link);
          await flushReact();
        }
      }
      expect(apiMocks.createRequest.mock.calls[0]?.[2]).not.toBe(apiMocks.createRequest.mock.calls[1]?.[2]);
    },
  );

  it.each([
    ["ASSIGN_DIRECTLY", "ASSIGN_DIRECTLY"],
    ["REPORT", "REPORT"],
    ["ASSIGN_DIRECTLY", "REPORT"],
    ["REPORT", "ASSIGN_DIRECTLY"],
  ] as const)("resets independent form and submission IDs for consecutive %s and %s", async (first, second) => {
    useScopedApi();
    useTriageCatalog();
    const mounted = await mountPage();
    for (const [index, mode] of [first, second].entries()) {
      expect(directCheckbox(mounted.container).checked).toBe(true);
      expect(mounted.container.querySelector("output")?.textContent).toBe("Financiar Contabil");
      expect(labelSelect(mounted.container, "Executant").value).toBe("");
      expect(labelControl(mounted.container, "Data termenului").value).toBe("");
      expect(labelControl(mounted.container, "Titlu").value).toBe("");
      expect(labelControl(mounted.container, "Descriere").value).toBe("");
      const title = `Problemă consecutivă ${index + 1}`;
      await changeValue(labelControl(mounted.container, "Titlu"), title);
      await changeValue(labelControl(mounted.container, "Descriere"), `Descriere ${index + 1}`);
      if (mode === "REPORT") {
        await dispatchClick(directCheckbox(mounted.container));
        await changeValue(labelSelect(mounted.container, "Divizia responsabilă (opțional)"), divisionB);
        expect(mounted.container.textContent).not.toContain("Data termenului");
        expect(labelControl(mounted.container, "Descriere").value).toBe(`Descriere ${index + 1}`);
        expect(primarySubmit(mounted.container).textContent).toBe("Raportează problema");
      } else {
        await changeValue(labelSelect(mounted.container, "Executant"), assigneeId);
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        const date = [tomorrow.getFullYear(), String(tomorrow.getMonth() + 1).padStart(2, "0"), String(tomorrow.getDate()).padStart(2, "0")].join("-");
        await chooseDeadline(mounted.container, date, "18", "00");
        expect(primarySubmit(mounted.container).textContent).toBe("Creează și atribuie Task");
      }
      apiMocks.createRequest.mockResolvedValueOnce({
        ...createdRequest(), id: crypto.randomUUID(), code: `BH-${index + 1}`, title,
      });
      await dispatchClick(primarySubmit(mounted.container));
      await flushReact();
      expect(mounted.container.textContent).toContain("Cereri");
      const sent = apiMocks.createRequest.mock.calls[index]?.[1];
      expect(sent).toMatchObject({ submissionMode: mode, title, description: `Descriere ${index + 1}` });
      expect(sent.assigneeId).toBe(mode === "ASSIGN_DIRECTLY" ? assigneeId : undefined);
      expect(sent.responsibleDivisionId).toBe(mode === "ASSIGN_DIRECTLY" ? divisionA : undefined);
      expect(sent.triageDivisionId).toBe(mode === "REPORT" ? divisionB : undefined);
      if (index === 0) {
        const link = mounted.container.querySelector("a[href='/new?kind=PROBLEM_REPORT']");
        if (!(link instanceof HTMLElement)) throw new Error("Missing link to a new report");
        await dispatchClick(link);
        await flushReact();
      }
    }
    expect(apiMocks.createRequest).toHaveBeenCalledTimes(2);
    expect(apiMocks.createRequest.mock.calls[0]?.[2]).not.toBe(apiMocks.createRequest.mock.calls[1]?.[2]);
  }, 15_000);

  it("uses the applicable grant at the selected location and clears a previous assignee", async () => {
    useScopedApi(["DIVISION_MANAGER", "LOCATION_MANAGER"]);
    apiMocks.listProblemAssignmentOptions.mockImplementation(async (_token: string, location: string) => ({
      mode: location === locationA ? "DIRECT_OPTIONAL" : "DIRECT_REQUIRED",
      divisions: [{ code: "FINANCE", divisionId: divisionA, name: "Financiar Contabil" }],
    }));
    const { container } = await mountPage();
    expect(directCheckbox(container).checked).toBe(true);
    await changeValue(labelSelect(container, "Executant"), assigneeId);
    await changeValue(labelSelect(container, "Locația"), locationB);
    expect(container.textContent).not.toContain("Atribuie direct ca Task");
    expect(primarySubmit(container).textContent).toBe("Creează și atribuie Task");
    expect(labelSelect(container, "Executant").value).toBe("");
    expect(apiMocks.listProblemAssignmentAssignees).toHaveBeenLastCalledWith("test-token", locationB, divisionA);
  });

  it("blocks ordinary submission on an incomplete check and permits confirmed no-assignee fallback", async () => {
    useScopedApi(["LOCATION_MANAGER"]);
    apiMocks.listProblemAssignmentOptions.mockRejectedValueOnce(new TypeError("network"))
      .mockResolvedValueOnce({ mode: "NO_ELIGIBLE_ASSIGNEES", divisions: [] });
    const { container } = await mountPage();
    expect(primarySubmit(container).disabled).toBe(true);
    expect(container.textContent).not.toContain("nu sunt executanți eligibili");
    await dispatchClick(exactButton(container, "Reîncarcă opțiunile"));
    await flushReact();
    expect(container.textContent).toContain("În aria ta nu sunt executanți eligibili. Poți raporta problema.");
    expect(container.textContent).not.toContain("Atribuie direct ca Task");
    expect(primarySubmit(container).disabled).toBe(false);
    await changeValue(labelControl(container, "Titlu"), "Problemă fără executant");
    await changeValue(labelControl(container, "Descriere"), "Păstrează raportarea disponibilă");
    await dispatchClick(primarySubmit(container));
    await flushReact();
    expect(apiMocks.createRequest).toHaveBeenCalledWith(
      "test-token", expect.objectContaining({ submissionMode: "REPORT" }), expect.any(String),
    );
  });

  it("does not interpret unavailable release readiness as permission to use the old contract", async () => {
    apiMocks.getReleaseCompatibility.mockReturnValue("unavailable");
    const { container } = await mountPage();
    expect(container.textContent).toContain("Opțiunile de atribuire nu au putut fi verificate.");
    expect(container.textContent).not.toContain("nu sunt executanți eligibili");
    expect(primarySubmit(container).disabled).toBe(true);
    expect(apiMocks.listRequestManagementLocations).not.toHaveBeenCalled();
    await submitForm(container);
    expect(apiMocks.createRequest).not.toHaveBeenCalled();
  });

  it("renders Location → Division → Assignee → Due and never loads generic manager options", async () => {
    const mounted = await mountPage();
    const labels = Array.from(mounted.container.querySelectorAll("label"), (label) =>
      label.childNodes[0]?.textContent?.trim(),
    );
    const indices = ["Locația", "Divizie responsabilă", "Executant", "Data termenului"].map(
      (label) => labels.indexOf(label),
    );
    expect(indices.every((index) => index >= 0)).toBe(true);
    expect(indices).toEqual([...indices].sort((a, b) => a - b));
    expect(labelSelect(mounted.container, "Executant").disabled).toBe(true);
    expect(mounted.container.textContent).toContain("Selectează mai întâi divizia");
    expect(apiMocks.listAssignmentEligibleAssignees).not.toHaveBeenCalled();
    expect(apiMocks.listAssignableUsers).not.toHaveBeenCalled();
    await submitForm(mounted.container);
    expect(mounted.container.textContent).toContain("Selectează divizia responsabilă.");
    expect(apiMocks.createRequest).not.toHaveBeenCalled();
  });

  it("preselects the server's membership hint and still lets the operator choose another Division", async () => {
    apiMocks.listAssignmentDivisionOptions.mockResolvedValue([
      { code: "DINING", divisionId: divisionA, name: "Sala de mese", preferred: true },
      { code: "TECHNICAL", divisionId: divisionB, name: "Întreținere / Tehnic" },
    ]);
    const { container } = await mountPage();
    const select = labelSelect(container, "Divizie responsabilă");
    expect(select.value).toBe(divisionA);
    expect(apiMocks.listAssignmentEligibleAssignees).toHaveBeenLastCalledWith("test-token", locationA, divisionA);
    await changeValue(select, divisionB);
    expect(select.value).toBe(divisionB);
    expect(apiMocks.listAssignmentEligibleAssignees).toHaveBeenLastCalledWith("test-token", locationA, divisionB);
    expect(apiMocks.createRequest).not.toHaveBeenCalled();
  });

  it("displays a custom catalog name while submitting its original division ID", async () => {
    const name = "Divizie nouă / Custom";
    apiMocks.listAssignmentDivisionOptions.mockResolvedValue([
      { code: "INTERNAL_CUSTOM", divisionId: divisionA, name },
    ]);
    const { container } = await mountPage();
    const select = labelSelect(container, "Divizie responsabilă");
    expect(Array.from(select.options).slice(1).map((option) => [option.value, option.textContent]))
      .toEqual([[divisionA, name]]);
    await changeValue(select, divisionA);
    await changeValue(labelSelect(container, "Executant"), assigneeId);
    await fillDetails(container);
    await submitForm(container);
    expect(apiMocks.createRequest).toHaveBeenCalledWith("test-token", expect.objectContaining({
      responsibleDivisionId: divisionA,
      assigneeId,
    }), expect.any(String));
  });

  it.each([
    ["01", "00"],
    ["09", "45"],
  ])("explains a non-future deadline %s:%s and clears the error for a future local time", async (hour, minute) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-03T09:45:00"));
    const { container } = await mountPage();
    await changeValue(labelSelect(container, "Divizie responsabilă"), divisionA);
    await changeValue(labelSelect(container, "Executant"), assigneeId);
    await changeValue(labelControl(container, "Titlu"), "Synthetic problem");
    await changeValue(labelControl(container, "Descriere"), "Synthetic request");
    const deadline = labelControl(container, "Data termenului");
    expect(deadline.value).toBe("");
    expect(container.querySelector("#request-deadline-error")).toBeNull();
    expect(primarySubmit(container).disabled).toBe(true);

    await chooseDeadline(container, "2026-10-03", hour!, minute!);
    expect(deadline.value).toBe(`03.10.2026 ${hour}:${minute}`);
    const error = container.querySelector("#request-deadline-error");
    expect(error?.textContent).toBe("Termenul trebuie să fie în viitor.");
    expect(error?.closest("label")?.contains(deadline)).toBe(true);
    expect(deadline.getAttribute("aria-invalid")).toBe("true");
    expect(deadline.getAttribute("aria-describedby")).toBe("request-deadline-error");
    expect(container.querySelector(".ant-picker-status-error")).not.toBeNull();
    expect(primarySubmit(container).disabled).toBe(true);
    await submitForm(container);
    expect(apiMocks.createRequest).not.toHaveBeenCalled();

    await chooseDeadline(container, "2026-10-03", "09", "50");
    expect(container.querySelector("#request-deadline-error")).toBeNull();
    expect(deadline.getAttribute("aria-invalid")).not.toBe("true");
    expect(deadline.hasAttribute("aria-describedby")).toBe(false);
    expect(container.querySelector(".ant-picker-status-error")).toBeNull();
    expect(primarySubmit(container).disabled).toBe(false);
    await submitForm(container);
    expect(apiMocks.createRequest).toHaveBeenCalledWith("test-token", expect.objectContaining({
      dueAt: new Date("2026-10-03T09:50:00").toISOString(),
    }), expect.any(String));
  });

  it("keeps blank deadlines and other required fields invalid without a misleading past-time error", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-03T09:45:00"));
    const { container } = await mountPage();
    await changeValue(labelSelect(container, "Divizie responsabilă"), divisionA);
    await changeValue(labelSelect(container, "Executant"), assigneeId);
    await changeValue(labelControl(container, "Titlu"), "Synthetic problem");
    await changeValue(labelControl(container, "Descriere"), "Synthetic request");
    await chooseDeadline(container, "2026-10-03", "01", "00");
    const clear = container.querySelector(".ant-picker-clear");
    if (!(clear instanceof HTMLElement)) throw new Error("Deadline clear control is missing.");
    await dispatchClick(clear);
    await flushReact();
    expect(labelControl(container, "Data termenului").value).toBe("");
    expect(container.querySelector("#request-deadline-error")).toBeNull();
    expect(container.querySelector(".ant-picker-status-error")).toBeNull();
    expect(primarySubmit(container).disabled).toBe(true);
    await submitForm(container);
    expect(apiMocks.createRequest).not.toHaveBeenCalled();

    await chooseDeadline(container, "2026-10-03", "10", "00");
    await changeValue(labelSelect(container, "Executant"), "");
    expect(primarySubmit(container).disabled).toBe(true);
    expect(container.querySelector("#request-deadline-error")).toBeNull();
    await submitForm(container);
    expect(apiMocks.createRequest).not.toHaveBeenCalled();
    await changeValue(labelSelect(container, "Executant"), assigneeId);
    await changeValue(labelControl(container, "Titlu"), "");
    expect(labelControl(container, "Titlu").validity.valueMissing).toBe(true);
    expect(container.querySelector("form")?.checkValidity()).toBe(false);
    expect(container.querySelector("#request-deadline-error")).toBeNull();
    await changeValue(labelControl(container, "Titlu"), "Synthetic problem");
    await changeValue(labelControl(container, "Descriere"), "");
    expect(labelControl(container, "Descriere").validity.valueMissing).toBe(true);
    expect(container.querySelector("form")?.checkValidity()).toBe(false);
  });

  it("explains the existing midnight time default when today's date is confirmed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-03T09:45:00"));
    const { container } = await mountPage();
    const deadline = labelControl(container, "Data termenului");
    expect(deadline.value).toBe("");
    await dispatchClick(deadline);
    await flushReact();
    const today = deadlinePopup().querySelector('td[title="2026-10-03"]');
    if (!(today instanceof HTMLElement)) throw new Error("Today's date is missing.");
    await dispatchClick(today);
    const ok = deadlinePopup().querySelector(".ant-picker-ok button");
    if (!(ok instanceof HTMLButtonElement)) throw new Error("Deadline confirmation is missing.");
    await dispatchClick(ok);
    await flushReact();
    expect(deadline.value).toBe("03.10.2026 00:00");
    expect(container.querySelector("#request-deadline-error")?.textContent)
      .toBe("Termenul trebuie să fie în viitor.");
    expect(primarySubmit(container).disabled).toBe(true);
  });

  it("preserves the selected local calendar date and UTC payload across midnight", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-03T23:45:00"));
    const { container } = await mountPage();
    await changeValue(labelSelect(container, "Divizie responsabilă"), divisionA);
    await changeValue(labelSelect(container, "Executant"), assigneeId);
    await changeValue(labelControl(container, "Titlu"), "Synthetic problem");
    await changeValue(labelControl(container, "Descriere"), "Synthetic request");
    await chooseDeadline(container, "2026-10-04", "00", "10");
    expect(labelControl(container, "Data termenului").value).toBe("04.10.2026 00:10");
    expect(container.querySelector("#request-deadline-error")).toBeNull();
    expect(primarySubmit(container).disabled).toBe(false);
    await submitForm(container);
    expect(apiMocks.createRequest).toHaveBeenCalledWith("test-token", expect.objectContaining({
      dueAt: new Date("2026-10-04T00:10:00").toISOString(),
    }), expect.any(String));
  });

  it("clears Division and Assignee synchronously on Location change without fetching an old pair", async () => {
    const mounted = await mountPage();
    const container = mounted.container;
    await changeValue(labelSelect(container, "Divizie responsabilă"), divisionA);
    await changeValue(labelSelect(container, "Executant"), assigneeId);
    await fillDetails(container);
    expect(primarySubmit(container).disabled).toBe(false);
    apiMocks.listAssignmentEligibleAssignees.mockClear();
    await changeValue(labelSelect(container, "Locația"), locationB);
    expect(labelSelect(container, "Divizie responsabilă").value).toBe("");
    expect(labelSelect(container, "Executant").value).toBe("");
    expect(labelSelect(container, "Executant").options).toHaveLength(1);
    expect(apiMocks.listAssignmentDivisionOptions).toHaveBeenLastCalledWith(
      "test-token",
      locationB,
    );
    expect(apiMocks.listAssignmentEligibleAssignees).not.toHaveBeenCalled();
    await submitForm(container);
    expect(apiMocks.createRequest).not.toHaveBeenCalled();
  });

  it("requires explicit reselection even if the same assignee is eligible in the new Division", async () => {
    twoDivisions();
    const { container } = await mountPage();
    await changeValue(labelSelect(container, "Divizie responsabilă"), divisionA);
    await changeValue(labelSelect(container, "Executant"), assigneeId);
    await fillDetails(container);
    await changeValue(labelSelect(container, "Divizie responsabilă"), divisionB);
    expect(labelSelect(container, "Executant").value).toBe("");
    expect(apiMocks.listAssignmentEligibleAssignees).toHaveBeenLastCalledWith(
      "test-token",
      locationA,
      divisionB,
    );
    await submitForm(container);
    expect(container.textContent).toContain("Selectează executantul.");
    expect(apiMocks.createRequest).not.toHaveBeenCalled();
    await changeValue(labelSelect(container, "Executant"), assigneeId);
    const deadlineDate = nextYearDeadlineDate();
    await chooseDeadline(container, deadlineDate, "18", "15");
    expect(labelSelect(container, "Divizie responsabilă").value).toBe(divisionB);
    expect(apiMocks.listAssignmentEligibleAssignees).toHaveBeenCalledTimes(2);
    await submitForm(container);
    expect(apiMocks.createRequest).toHaveBeenCalledWith(
      "test-token",
      expect.objectContaining({
        locationId: locationA,
        responsibleDivisionId: divisionB,
        assigneeId,
        dueAt: new Date(`${deadlineDate}T18:15`).toISOString(),
      }),
      expect.any(String),
    );
  });

  it.each(["resolve", "reject"] as const)(
    "ignores a stale Division assignee %s after the new response",
    async (outcome) => {
      twoDivisions();
      const old = deferred<Array<{ userId: string; displayName: string }>>();
      const current = deferred<Array<{ userId: string; displayName: string }>>();
      apiMocks.listAssignmentEligibleAssignees.mockImplementation(
        (_token: string, _location: string, division: string) =>
          division === divisionA ? old.promise : current.promise,
      );
      const { container } = await mountPage();
      await changeValue(labelSelect(container, "Divizie responsabilă"), divisionA);
      expect(container.textContent).toContain("Se încarcă executanții...");
      await submitForm(container);
      expect(apiMocks.createRequest).not.toHaveBeenCalled();
      await changeValue(labelSelect(container, "Divizie responsabilă"), divisionB);
      current.resolve([{ userId: manager.userId, displayName: "Current Technical" }]);
      await flushReact();
      await changeValue(labelSelect(container, "Executant"), manager.userId);
      if (outcome === "resolve") old.resolve([{ userId: assigneeId, displayName: "Stale Dining" }]);
      else old.reject(new Error("stale raw failure"));
      await flushReact();
      expect(container.textContent).toContain("Current Technical");
      expect(container.textContent).not.toContain("Stale Dining");
      expect(container.textContent).not.toContain("Executanții eligibili nu au putut fi încărcați");
      expect(labelSelect(container, "Executant").value).toBe(manager.userId);
      await fillDetails(container);
      await submitForm(container);
      expect(apiMocks.createRequest).toHaveBeenCalledWith(
        "test-token",
        expect.objectContaining({
          responsibleDivisionId: divisionB,
          assigneeId: manager.userId,
        }),
        expect.any(String),
      );
    },
  );

  it("ignores a pending eligible response after changing Location", async () => {
    const old = deferred<Array<{ userId: string; displayName: string }>>();
    apiMocks.listAssignmentEligibleAssignees.mockReturnValue(old.promise);
    const { container } = await mountPage();
    await changeValue(labelSelect(container, "Divizie responsabilă"), divisionA);
    await changeValue(labelSelect(container, "Locația"), locationB);
    old.resolve([{ userId: assigneeId, displayName: "Old location operator" }]);
    await flushReact();
    expect(labelSelect(container, "Executant").disabled).toBe(true);
    expect(labelSelect(container, "Executant").options).toHaveLength(1);
    expect(container.textContent).not.toContain("Old location operator");
    expect(apiMocks.listAssignmentEligibleAssignees).toHaveBeenCalledTimes(1);
  });

  it("blocks an empty eligible list, including programmatic submit, without fallback", async () => {
    apiMocks.listAssignmentEligibleAssignees.mockResolvedValue([]);
    const { container } = await mountPage();
    await changeValue(labelSelect(container, "Divizie responsabilă"), divisionA);
    await fillDetails(container);
    expect(container.textContent).toContain(
      "Nu există utilizatori eligibili configurați pentru această divizie.",
    );
    expect(labelSelect(container, "Executant").value).toBe("");
    expect(primarySubmit(container).disabled).toBe(true);
    await submitForm(container);
    expect(apiMocks.createRequest).not.toHaveBeenCalled();
    expect(apiMocks.listAssignableUsers).not.toHaveBeenCalled();
  });

  it("shows a safe load error and retries only the current Location + Division", async () => {
    apiMocks.listAssignmentEligibleAssignees
      .mockRejectedValueOnce(new Error("private raw error"))
      .mockResolvedValueOnce([{ userId: assigneeId, displayName: assignee.displayName }]);
    const { container } = await mountPage();
    await changeValue(labelSelect(container, "Divizie responsabilă"), divisionA);
    expect(container.textContent).toContain(
      "Executanții eligibili nu au putut fi încărcați. Încearcă din nou.",
    );
    expect(container.textContent).not.toContain("private raw error");
    await submitForm(container);
    expect(apiMocks.createRequest).not.toHaveBeenCalled();
    await dispatchClick(exactButton(container, "Reîncarcă executanții"));
    await flushReact();
    expect(apiMocks.listAssignmentEligibleAssignees.mock.calls).toEqual([
      ["test-token", locationA, divisionA],
      ["test-token", locationA, divisionA],
    ]);
    expect(labelSelect(container, "Executant").value).toBe("");
    expect(container.textContent).toContain(assignee.displayName);
  });

  it("allows an Executive Manager returned by the backend to assign to themselves", async () => {
    apiMocks.listAssignmentEligibleAssignees.mockResolvedValue([
      { userId: manager.userId, displayName: manager.displayName },
    ]);
    const { container } = await mountPage();
    await changeValue(labelSelect(container, "Divizie responsabilă"), divisionA);
    expect(container.textContent).toContain(manager.displayName);
    await changeValue(labelSelect(container, "Executant"), manager.userId);
    await fillDetails(container);
    await submitForm(container);
    expect(apiMocks.createRequest).toHaveBeenCalledWith(
      "test-token",
      expect.objectContaining({
        assigneeId: manager.userId,
      }),
      expect.any(String),
    );
  });

  it.each(["assignee_not_eligible_for_division", "responsible_division_mapping_inactive"])(
    "recovers safely from %s without false success",
    async (code) => {
      apiMocks.createRequest.mockRejectedValue(new ApiError("raw conflict", 409, code));
      const { container } = await mountPage();
      await changeValue(labelSelect(container, "Divizie responsabilă"), divisionA);
      await changeValue(labelSelect(container, "Executant"), assigneeId);
      await fillDetails(container);
      await submitForm(container);
      expect(container.textContent).not.toContain("raw conflict");
      expect(labelSelect(container, "Executant").value).toBe("");
      expect(primarySubmit(container).disabled).toBe(true);
      if (code === "assignee_not_eligible_for_division") {
        expect(container.textContent).toContain(
          "Executantul selectat nu mai este eligibil pentru această divizie. Reîncarcă lista și alege din nou.",
        );
        expect(labelSelect(container, "Divizie responsabilă").value).toBe(divisionA);
        expect(apiMocks.listAssignmentEligibleAssignees).toHaveBeenCalledTimes(2);
        expect(apiMocks.listAssignmentEligibleAssignees).toHaveBeenLastCalledWith(
          "test-token",
          locationA,
          divisionA,
        );
      } else {
        expect(container.textContent).toContain(
          "Divizia selectată nu mai este disponibilă pentru această locație.",
        );
        expect(labelSelect(container, "Divizie responsabilă").value).toBe("");
        expect(apiMocks.listAssignmentDivisionOptions).toHaveBeenCalledTimes(2);
      }
    },
  );

  it("prevents duplicate programmatic submissions while the mutation is active", async () => {
    const saving = deferred<WorkRequestDto>();
    apiMocks.createRequest.mockReturnValue(saving.promise);
    const { container } = await mountPage();
    await changeValue(labelSelect(container, "Divizie responsabilă"), divisionA);
    await changeValue(labelSelect(container, "Executant"), assigneeId);
    await fillDetails(container);
    await submitForm(container);
    await submitForm(container);
    expect(apiMocks.createRequest).toHaveBeenCalledTimes(1);
    expect(exactButton(container, "Se trimite…").disabled).toBe(true);
    expect(labelSelect(container, "Divizie responsabilă").disabled).toBe(true);
    expect(labelSelect(container, "Executant").disabled).toBe(true);
    saving.resolve(createdRequest());
    await flushReact();
  });

  it.each(["EXECUTIVE_MANAGER", "LOCATION_MANAGER"] as const)(
    "requires and submits an authoritative Division for %s direct assignment",
    async (role) => {
      const current = { ...manager, roles: [role] };
      apiMocks.listRequestManagementLocations.mockResolvedValue(manager.locationIds);
      saveStoredAuthSession(localStorage, { principal: current, token: "test-token" });
      apiMocks.getMe.mockResolvedValue(current);
      const mounted = await mountPage();

      expect(apiMocks.listAssignmentDivisionOptions).toHaveBeenCalledWith("test-token", locationA);
      expect(mounted.container.textContent).toContain("Întreținere / Tehnic");
      expect(mounted.container.textContent).toContain("Selectează divizia responsabilă.");
      await changeValue(labelSelect(mounted.container, "Divizie responsabilă"), divisionA);
      await changeValue(labelSelect(mounted.container, "Executant"), assigneeId);
      await chooseDeadline(mounted.container, nextYearDeadlineDate(), "18", "00");
      await changeValue(labelControl(mounted.container, "Titlu"), "Synthetic problem");
      await changeValue(labelControl(mounted.container, "Descriere"), "Synthetic request");
      await dispatchClick(primarySubmit(mounted.container));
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

  it.each(["STAFF", "LOCATION_MANAGER", "DIVISION_MANAGER"] as const)(
    "keeps the %s reporter flow unchanged and omits Division",
    async (role) => {
      const reporter = { ...manager, roles: [role] };
      saveStoredAuthSession(localStorage, { principal: reporter, token: "test-token" });
      apiMocks.getMe.mockResolvedValue(reporter);
      const mounted = await mountPage();

      expect(mounted.container.textContent).not.toContain("Divizie responsabilă");
      expect(apiMocks.listAssignmentDivisionOptions).not.toHaveBeenCalled();
      expect(apiMocks.listAssignmentEligibleAssignees).not.toHaveBeenCalled();
      expect(apiMocks.listAssignableUsers).toHaveBeenCalledWith("test-token", locationA);
      await changeValue(labelSelect(mounted.container, "Recomandă un responsabil"), assigneeId);
      await changeValue(labelControl(mounted.container, "Titlu"), "Synthetic report");
      await changeValue(labelControl(mounted.container, "Descriere"), "Synthetic request");
      await dispatchClick(primarySubmit(mounted.container));
      await flushReact();

      const input = apiMocks.createRequest.mock.calls[0]?.[1];
      expect(JSON.parse(JSON.stringify(input))).not.toHaveProperty("responsibleDivisionId");
      expect(input).toMatchObject({ recommendedAssigneeId: assigneeId });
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
    expect(mounted.container.textContent).toContain("Bucătărie / Food");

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
    expect(primarySubmit(mounted.container).disabled).toBe(true);
    await dispatchClick(exactButton(mounted.container, "Reîncearcă"));
    await flushReact();
    await flushReact();

    expect(mounted.container.textContent).toContain(
      "Nu există o divizie activă configurată pentru această locație.",
    );
    expect(primarySubmit(mounted.container).disabled).toBe(true);
  });
});
