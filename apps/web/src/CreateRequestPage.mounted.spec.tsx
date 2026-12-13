// @vitest-environment jsdom

import type {
  AttachmentDto,
  AuthPrincipal,
  InitiateAttachmentResponseDto,
  WorkRequestDto,
  WorkRequestKind,
} from "@barrels/contracts";
import { createElement } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAttachmentFeatureAvailabilityForTests } from "./attachments/attachment-feature-state";
import { ATTACHMENT_POLL_INTERVAL_MS, requestPhotoLabels } from "./attachments/attachment-ui-policy";
import { AuthProvider } from "./auth";
import { saveStoredAuthSession } from "./auth-session";
import { CreateRequestPage } from "./CreateRequestPage";
import {
  advanceTimers,
  dispatchClick,
  dispatchEventInAct,
  enableReactActEnvironment,
  flushReact,
  type MountedReact,
  mountReact,
} from "./test/mounted-react";

const apiMocks = vi.hoisted(() => ({
  createRequest: vi.fn(),
  finalizeAttachment: vi.fn(),
  getMe: vi.fn(),
  getReleaseCompatibility: vi.fn(),
  initiateRequestAttachment: vi.fn(),
  listAssignableUsers: vi.fn(),
  listAssignmentDivisionOptions: vi.fn(),
  listAssignmentEligibleAssignees: vi.fn(),
  listRequestManagementLocations: vi.fn(),
  listLocations: vi.fn(),
  listRequestAttachments: vi.fn(),
  supportsProblemAssignment: vi.fn(),
  supportsAttachmentDocuments: vi.fn(),
  listProblemAssignmentOptions: vi.fn(),
  listProblemAssignmentAssignees: vi.fn(),
}));
const uploadMocks = vi.hoisted(() => ({ uploadFileToSignedUrl: vi.fn() }));

vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  createRequest: apiMocks.createRequest,
  finalizeAttachment: apiMocks.finalizeAttachment,
  getMe: apiMocks.getMe,
  getReleaseCompatibility: apiMocks.getReleaseCompatibility,
  initiateRequestAttachment: apiMocks.initiateRequestAttachment,
  listAssignableUsers: apiMocks.listAssignableUsers,
  listRequestAssignmentDivisionOptions: apiMocks.listAssignmentDivisionOptions,
  listRequestAssignmentEligibleAssignees: apiMocks.listAssignmentEligibleAssignees,
  listRequestManagementLocations: apiMocks.listRequestManagementLocations,
  listLocations: apiMocks.listLocations,
  listRequestAttachments: apiMocks.listRequestAttachments,
  supportsProblemAssignment: apiMocks.supportsProblemAssignment,
  supportsAttachmentDocuments: apiMocks.supportsAttachmentDocuments,
  listProblemAssignmentOptions: apiMocks.listProblemAssignmentOptions,
  listProblemAssignmentAssignees: apiMocks.listProblemAssignmentAssignees,
}));

vi.mock("./attachments/attachment-upload", () => ({
  uploadFileToSignedUrl: uploadMocks.uploadFileToSignedUrl,
}));

const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const requestId = "84f652d3-12c0-4e31-8373-1a4785fb58ef";
const divisionId = "20000000-0000-4000-8000-000000000001";
const principal: AuthPrincipal = {
  displayName: "Synthetic Reporter",
  locationIds: [locationId],
  roles: ["STAFF"],
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
};

function createdRequest(kind: WorkRequestKind): WorkRequestDto {
  return {
    code: "BR-TEST-INITIAL",
    createdAt: "2026-08-25T00:00:00.000Z",
    description: "Synthetic request",
    expectedBenefit: kind === "SUGGESTION" ? "Synthetic benefit" : undefined,
    id: requestId,
    kind,
    locationId,
    reportedSeverity: kind === "PROBLEM_REPORT" ? "LOW" : undefined,
    reporterId: principal.userId,
    requestedDecision: kind === "APPROVAL_REQUEST" ? "Synthetic decision" : undefined,
    status: kind === "PROBLEM_REPORT" ? "AWAITING_TRIAGE" : "SUBMITTED",
    title: "Synthetic initial photos",
    updatedAt: "2026-08-25T00:00:00.000Z",
  };
}

function attachment(id: string, status: AttachmentDto["status"]): AttachmentDto {
  return {
    createdAt: "2026-08-25T00:00:00.000Z",
    declaredMimeType: "image/jpeg",
    declaredSizeBytes: 4,
    id,
    role: "REPORT",
    status,
    updatedAt: "2026-08-25T00:00:00.000Z",
    uploadedByUserId: principal.userId,
    workRequestId: requestId,
  };
}

function initiated(id = crypto.randomUUID()): InitiateAttachmentResponseDto {
  return {
    attachment: attachment(id, "INITIATED"),
    upload: {
      expiresInSeconds: 600,
      method: "PUT",
      url: `https://storage.invalid/${id}`,
    },
  };
}

function findLabelControl(
  container: HTMLElement,
  labelText: string,
): HTMLInputElement | HTMLTextAreaElement {
  const label = Array.from(container.querySelectorAll("label")).find((candidate) =>
    candidate.textContent?.includes(labelText),
  );
  const control = label?.querySelector("input, textarea");
  if (!(control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement)) {
    throw new Error(`Control ${labelText} is missing.`);
  }
  return control;
}

function findLabelSelect(container: HTMLElement, labelText: string): HTMLSelectElement {
  const label = Array.from(container.querySelectorAll("label")).find((candidate) =>
    candidate.textContent?.includes(labelText),
  );
  const control = label?.querySelector("select");
  if (!(control instanceof HTMLSelectElement)) {
    throw new Error(`Select ${labelText} is missing.`);
  }
  return control;
}

async function setControlValue(
  control: HTMLInputElement | HTMLTextAreaElement,
  value: string,
): Promise<void> {
  const prototype =
    control instanceof HTMLInputElement
      ? HTMLInputElement.prototype
      : HTMLTextAreaElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(control, value);
  await dispatchEventInAct(control, new Event("input", { bubbles: true }));
}

async function setSelectValue(control: HTMLSelectElement, value: string): Promise<void> {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(control, value);
  await dispatchEventInAct(control, new Event("change", { bubbles: true }));
}
function deadlinePopup(): HTMLElement {
  const popup = document.querySelector(".ant-picker-dropdown");
  if (!(popup instanceof HTMLElement)) throw new Error("Deadline picker popup is missing.");
  return popup;
}
async function chooseDeadline(
  container: HTMLElement,
  date: string,
  hour: string,
  minute?: string,
): Promise<void> {
  const input = findLabelControl(container, "Data termenului");
  await dispatchClick(input);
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
  if (minute) {
    const minuteCell = Array.from(columns.item(1)?.querySelectorAll("li") ?? []).find(
      (candidate) => candidate.textContent?.trim() === minute,
    );
    if (!(minuteCell instanceof HTMLLIElement)) throw new Error(`Minute cell ${minute} is missing.`);
    await dispatchClick(minuteCell);
  }
  const ok = deadlinePopup().querySelector(".ant-picker-ok button");
  if (!(ok instanceof HTMLButtonElement)) throw new Error("Deadline confirmation button is missing.");
  await dispatchClick(ok);
  await flushReact();
}

function galleryInput(container: HTMLElement): HTMLInputElement {
  const input = container.querySelector('input[aria-label="Alege fotografii din galerie"]');
  if (!(input instanceof HTMLInputElement)) throw new Error("Gallery input is missing.");
  return input;
}

async function selectFiles(container: HTMLElement, files: File[]): Promise<void> {
  const input = galleryInput(container);
  Object.defineProperty(input, "files", { configurable: true, value: files });
  await dispatchEventInAct(input, new Event("change", { bubbles: true }));
  await flushReact();
}

function button(container: HTMLElement, label: string): HTMLButtonElement {
  const result = Array.from(container.querySelectorAll("button")).find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  if (!(result instanceof HTMLButtonElement)) throw new Error(`Button ${label} is missing.`);
  return result;
}

async function settleReact(cycles = 8): Promise<void> {
  for (let index = 0; index < cycles; index += 1) await flushReact();
}

describe("CreateRequestPage initial photo orchestration", () => {
  const mountedRoots: MountedReact[] = [];
  let restoreActEnvironment: (() => void) | undefined;
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;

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
    saveStoredAuthSession(localStorage, { principal, token: "test-token" });
    for (const mock of Object.values(apiMocks)) mock.mockReset();
    uploadMocks.uploadFileToSignedUrl.mockReset();
    apiMocks.getMe.mockResolvedValue(principal);
    apiMocks.getReleaseCompatibility.mockReturnValue("ready");
    apiMocks.listRequestManagementLocations.mockImplementation(async () => {
      const actor = await apiMocks.getMe();
      return actor.roles.includes("EXECUTIVE_MANAGER") ? actor.locationIds : [];
    });
    apiMocks.listLocations.mockResolvedValue([{ id: locationId, name: "Barrels Pub" }]);
    apiMocks.listAssignableUsers.mockResolvedValue([]);
    apiMocks.listAssignmentEligibleAssignees.mockResolvedValue([]);
    apiMocks.listAssignmentDivisionOptions.mockResolvedValue([
      { code: "TECHNICAL", divisionId, name: "Întreținere / Tehnic" },
    ]);
    apiMocks.listRequestAttachments.mockResolvedValue([]);
    apiMocks.supportsProblemAssignment.mockReturnValue(false);
    apiMocks.supportsAttachmentDocuments.mockReturnValue(false);
    uploadMocks.uploadFileToSignedUrl.mockResolvedValue(undefined);
    resetAttachmentFeatureAvailabilityForTests();
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: vi.fn(() => "blob:synthetic-preview"),
      revokeObjectURL: vi.fn(),
    });
    errorSpy = vi.spyOn(console, "error");
    warnSpy = vi.spyOn(console, "warn");
  });

  afterEach(async () => {
    for (const mounted of mountedRoots.splice(0).reverse()) await mounted.unmount();
    const unexpectedErrors = [...errorSpy.mock.calls];
    const unexpectedWarnings = [...warnSpy.mock.calls];
    errorSpy.mockRestore();
    warnSpy.mockRestore();
    vi.unstubAllGlobals();
    localStorage.clear();
    resetAttachmentFeatureAvailabilityForTests();
    restoreActEnvironment?.();
    vi.restoreAllMocks();
    expect(unexpectedErrors).toEqual([]);
    expect(unexpectedWarnings).toEqual([]);
  });

  async function mountPage(kind: WorkRequestKind): Promise<MountedReact> {
    const mounted = await mountReact(
      createElement(
        MemoryRouter,
        { initialEntries: [`/new?kind=${kind}`] },
        createElement(
          AuthProvider,
          null,
          createElement(
            Routes,
            null,
            createElement(Route, {
              element: createElement(CreateRequestPage),
              path: "/new",
            }),
            createElement(Route, {
              element: createElement("div", { "data-testid": "requests-destination" }, "Cereri"),
              path: "/requests",
            }),
          ),
        ),
      ),
    );
    mountedRoots.push(mounted);
    await settleReact(3);
    return mounted;
  }

  async function fillValidForm(container: HTMLElement, kind: WorkRequestKind): Promise<void> {
    await setControlValue(findLabelControl(container, "Titlu"), "Synthetic initial photos");
    await setControlValue(findLabelControl(container, "Descriere"), "Synthetic request");
    if (kind === "APPROVAL_REQUEST") {
      await setControlValue(
        findLabelControl(container, "Ce decizie soliciți?"),
        "Synthetic decision",
      );
    }
    if (kind === "SUGGESTION") {
      await setControlValue(
        findLabelControl(container, "Care este beneficiul așteptat?"),
        "Synthetic benefit",
      );
    }
  }

  it.each(["PROBLEM_REPORT", "APPROVAL_REQUEST", "SUGGESTION"] as const)(
    "creates %s before starting its selected REPORT upload",
    async (kind) => {
      const created = createdRequest(kind);
      const response = initiated();
      apiMocks.createRequest.mockResolvedValue(created);
      apiMocks.initiateRequestAttachment.mockResolvedValue(response);
      apiMocks.finalizeAttachment.mockResolvedValue(
        attachment(response.attachment.id, "AVAILABLE"),
      );
      const mounted = await mountPage(kind);
      await fillValidForm(mounted.container, kind);

      expect(mounted.container.textContent).toContain(requestPhotoLabels[kind]);
      await selectFiles(mounted.container, [
        new File(["jpeg"], "photo.jpg", { type: "image/jpeg" }),
      ]);
      expect(apiMocks.initiateRequestAttachment).not.toHaveBeenCalled();

      await dispatchClick(button(mounted.container, kind === "PROBLEM_REPORT" ? "Raportează problema" : "Trimite cererea"));
      await settleReact();

      expect(apiMocks.createRequest).toHaveBeenCalledTimes(1);
      expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledWith(
        "test-token",
        created.id,
        expect.objectContaining({ declaredSizeBytes: 4 }),
      );
      expect(apiMocks.createRequest.mock.invocationCallOrder[0]).toBeLessThan(
        apiMocks.initiateRequestAttachment.mock.invocationCallOrder[0] ?? 0,
      );
      expect(uploadMocks.uploadFileToSignedUrl).toHaveBeenCalledTimes(1);
      expect(
        mounted.container.querySelector('[data-testid="requests-destination"]'),
      ).not.toBeNull();
    },
  );

  it("keeps zero-photo request creation unchanged", async () => {
    apiMocks.createRequest.mockResolvedValue(createdRequest("PROBLEM_REPORT"));
    const mounted = await mountPage("PROBLEM_REPORT");
    await fillValidForm(mounted.container, "PROBLEM_REPORT");

    await dispatchClick(button(mounted.container, "Raportează problema"));
    await settleReact();

    expect(apiMocks.createRequest).toHaveBeenCalledTimes(1);
    expect(apiMocks.initiateRequestAttachment).not.toHaveBeenCalled();
    expect(mounted.container.querySelector('[data-testid="requests-destination"]')).not.toBeNull();
  });

  it("defaults a new direct-assignment deadline to minute 00 without minute interaction", async () => {
    const manager: AuthPrincipal = {
      ...principal,
      displayName: "Synthetic Executive",
      roles: ["EXECUTIVE_MANAGER"],
    };
    const assignee = {
      displayName: "Synthetic Operator",
      id: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4103",
      locationIds: [locationId],
      roles: ["STAFF"],
    } as const;
    saveStoredAuthSession(localStorage, { principal: manager, token: "test-token" });
    apiMocks.getMe.mockResolvedValue(manager);
    apiMocks.listAssignmentEligibleAssignees.mockResolvedValue([
      { displayName: assignee.displayName, userId: assignee.id },
    ]);
    apiMocks.createRequest.mockResolvedValue(createdRequest("PROBLEM_REPORT"));
    const mounted = await mountPage("PROBLEM_REPORT");
    await fillValidForm(mounted.container, "PROBLEM_REPORT");

    const assigneeSelect = findLabelSelect(mounted.container, "Executant");
    const divisionSelect = findLabelSelect(mounted.container, "Divizie responsabilă");
    const deadline = findLabelControl(mounted.container, "Data termenului");
    expect(deadline).toBeInstanceOf(HTMLInputElement);
    expect(mounted.container.querySelectorAll("input[type=date], select").length).toBeGreaterThan(0);

    await setSelectValue(divisionSelect, divisionId);
    await settleReact(2);
    await setSelectValue(assigneeSelect, assignee.id);
    expect(button(mounted.container, "Creează și atribuie Task").disabled).toBe(true);
    await chooseDeadline(mounted.container, "2030-09-03", "18");
    expect(button(mounted.container, "Creează și atribuie Task").disabled).toBe(false);
    await dispatchClick(button(mounted.container, "Creează și atribuie Task"));
    await settleReact();

    expect(apiMocks.createRequest).toHaveBeenCalledWith(
      "test-token",
      expect.objectContaining({
        assigneeId: assignee.id,
        dueAt: new Date("2030-09-03T18:00").toISOString(),
        responsibleDivisionId: divisionId,
      }),
      expect.any(String),
    );
  });

  it("removes a selected photo locally before request submission", async () => {
    apiMocks.createRequest.mockResolvedValue(createdRequest("SUGGESTION"));
    const mounted = await mountPage("SUGGESTION");
    await fillValidForm(mounted.container, "SUGGESTION");
    await selectFiles(mounted.container, [
      new File(["jpeg"], "remove.jpg", { type: "image/jpeg" }),
    ]);

    await dispatchClick(button(mounted.container, "Elimină selecția"));
    await dispatchClick(button(mounted.container, "Trimite cererea"));
    await settleReact();

    expect(apiMocks.createRequest).toHaveBeenCalledTimes(1);
    expect(apiMocks.initiateRequestAttachment).not.toHaveBeenCalled();
  });

  it("enforces the shared ten-photo capacity and existing invalid-file validation", async () => {
    const mounted = await mountPage("APPROVAL_REQUEST");
    const files = Array.from(
      { length: 11 },
      (_, index) => new File([String(index)], `photo-${index}.jpg`, { type: "image/jpeg" }),
    );
    await selectFiles(mounted.container, files);

    expect(mounted.container.querySelectorAll(".attachment-upload-item")).toHaveLength(10);
    expect(mounted.container.textContent).toContain("Poți selecta numai fișierele");
    expect(mounted.container.textContent).toContain("0 din 10 locuri disponibile");
    expect(apiMocks.initiateRequestAttachment).not.toHaveBeenCalled();

    for (const remove of Array.from(mounted.container.querySelectorAll("button")).filter(
      (candidate) => candidate.textContent?.trim() === "Elimină selecția",
    )) {
      await dispatchClick(remove);
    }
    await selectFiles(mounted.container, [
      new File(["text"], "invalid.txt", { type: "text/plain" }),
    ]);
    expect(mounted.container.textContent).toContain(
      "Formatul aparent al fotografiei nu este acceptat.",
    );
  });

  it("reuses the same creation idempotency key after a creation failure", async () => {
    const created = createdRequest("PROBLEM_REPORT");
    const response = initiated();
    apiMocks.createRequest
      .mockRejectedValueOnce(new TypeError("synthetic create failure"))
      .mockResolvedValueOnce(created);
    apiMocks.initiateRequestAttachment.mockResolvedValue(response);
    apiMocks.finalizeAttachment.mockResolvedValue(attachment(response.attachment.id, "AVAILABLE"));
    const mounted = await mountPage("PROBLEM_REPORT");
    await fillValidForm(mounted.container, "PROBLEM_REPORT");
    await selectFiles(mounted.container, [new File(["jpeg"], "retry.jpg", { type: "image/jpeg" })]);

    await dispatchClick(button(mounted.container, "Raportează problema"));
    await settleReact();
    expect(apiMocks.initiateRequestAttachment).not.toHaveBeenCalled();
    expect(mounted.container.textContent).toContain("Trimiterea nu a fost confirmată.");

    await dispatchClick(button(mounted.container, "Verifică rezultatul"));
    await settleReact();
    expect(apiMocks.createRequest).toHaveBeenCalledTimes(2);
    expect(apiMocks.createRequest.mock.calls[0]?.[2]).toBe(
      apiMocks.createRequest.mock.calls[1]?.[2],
    );
    expect(apiMocks.createRequest.mock.calls[0]?.[1]).toEqual(apiMocks.createRequest.mock.calls[1]?.[1]);
    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledTimes(1);
  });

  it("preserves a mixed selection across toggles and retries only the attachment after direct creation", async () => {
    const manager = { ...principal, roles: ["DIVISION_MANAGER"] as const };
    const assigneeId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4103";
    saveStoredAuthSession(localStorage, { principal: { ...manager, roles: [...manager.roles] }, token: "test-token" });
    apiMocks.getMe.mockResolvedValue(manager);
    apiMocks.supportsProblemAssignment.mockReturnValue(true);
    apiMocks.supportsAttachmentDocuments.mockReturnValue(true);
    apiMocks.listProblemAssignmentOptions.mockResolvedValue({
      mode: "DIRECT_OPTIONAL", divisions: [{ code: "FINANCE", divisionId, name: "Financiar Contabil" }],
    });
    apiMocks.listProblemAssignmentAssignees.mockResolvedValue([{ displayName: "Operator sintetic", userId: assigneeId }]);
    apiMocks.createRequest.mockResolvedValue({
      ...createdRequest("PROBLEM_REPORT"), status: "ASSIGNED", assignedTaskId: crypto.randomUUID(),
    });
    apiMocks.initiateRequestAttachment.mockResolvedValueOnce(initiated())
      .mockRejectedValueOnce(new TypeError("synthetic upload interruption"));
    apiMocks.finalizeAttachment.mockImplementation((_token: string, id: string) => Promise.resolve(attachment(id, "AVAILABLE")));
    const mounted = await mountPage("PROBLEM_REPORT");
    await fillValidForm(mounted.container, "PROBLEM_REPORT");
    const checkbox = mounted.container.querySelector("input[type=checkbox]");
    if (!(checkbox instanceof HTMLInputElement)) throw new Error("Missing mode checkbox");
    expect(checkbox.checked).toBe(true);
    await selectFiles(mounted.container, [new File(["jpeg"], "photo.jpg", { type: "image/jpeg" })]);
    const documentInput = mounted.container.querySelector('input[accept="application/pdf,.pdf"]');
    if (!(documentInput instanceof HTMLInputElement)) throw new Error("Missing PDF input");
    Object.defineProperty(documentInput, "files", {
      configurable: true, value: [new File(["%PDF"], "dovada.pdf", { type: "application/pdf" })],
    });
    await dispatchEventInAct(documentInput, new Event("change", { bubbles: true }));
    await dispatchClick(checkbox);
    expect(mounted.container.textContent).toContain("dovada.pdf");
    expect(mounted.container.querySelectorAll(".attachment-upload-item")).toHaveLength(2);
    await dispatchClick(checkbox);
    expect(mounted.container.querySelectorAll(".attachment-upload-item")).toHaveLength(2);
    await setSelectValue(findLabelSelect(mounted.container, "Executant"), assigneeId);
    await chooseDeadline(mounted.container, "2030-09-03", "18");
    expect(apiMocks.initiateRequestAttachment).not.toHaveBeenCalled();
    await dispatchClick(button(mounted.container, "Creează și atribuie Task"));
    await settleReact(12);
    expect(mounted.container.textContent).toContain("Taskul a fost atribuit, dar unele fișiere nu au putut fi încărcate.");
    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledWith(
      "test-token", requestId, expect.objectContaining({ pdfFilename: "dovada.pdf" }),
    );
    apiMocks.initiateRequestAttachment.mockResolvedValueOnce(initiated());
    await dispatchClick(button(mounted.container, "Reîncearcă fișierele"));
    await settleReact(12);
    expect(apiMocks.createRequest).toHaveBeenCalledOnce();
    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledTimes(3);
    expect(apiMocks.initiateRequestAttachment.mock.calls.every(([, target]) => target === requestId)).toBe(true);
  }, 15_000);

  it("keeps the request created, reports partial failure, and retries photos only", async () => {
    const created = createdRequest("SUGGESTION");
    const first = initiated("b4f652d3-12c0-4e31-8373-1a4785fb5801");
    const retried = initiated("b4f652d3-12c0-4e31-8373-1a4785fb5802");
    apiMocks.createRequest.mockResolvedValue(created);
    apiMocks.initiateRequestAttachment
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(new TypeError("synthetic upload failure"));
    apiMocks.finalizeAttachment.mockImplementation((_token: string, attachmentId: string) =>
      Promise.resolve(attachment(attachmentId, "AVAILABLE")),
    );
    const mounted = await mountPage("SUGGESTION");
    await fillValidForm(mounted.container, "SUGGESTION");
    await selectFiles(mounted.container, [
      new File(["one"], "one.jpg", { type: "image/jpeg" }),
      new File(["two"], "two.jpg", { type: "image/jpeg" }),
    ]);

    await dispatchClick(button(mounted.container, "Trimite cererea"));
    await settleReact(12);

    expect(mounted.container.textContent).toContain(
      "Cererea a fost creată, dar unele fotografii nu au putut fi încărcate.",
    );
    expect(mounted.container.textContent).toContain("1 reușite, 1 eșuate");
    expect(apiMocks.createRequest).toHaveBeenCalledTimes(1);
    expect(mounted.container.textContent).toContain("Deschide cererea");

    apiMocks.initiateRequestAttachment.mockResolvedValueOnce(retried);
    await dispatchClick(button(mounted.container, "Reîncearcă fotografiile"));
    await settleReact(12);

    expect(apiMocks.createRequest).toHaveBeenCalledTimes(1);
    expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledTimes(3);
    expect(mounted.container.querySelector('[data-testid="requests-destination"]')).not.toBeNull();
  });

  it("keeps checking the confirmed request when the first attachment poll still reports processing", async () => {
    vi.useFakeTimers();
    try {
      const upload = initiated();
      const waiting = attachment(upload.attachment.id, "UPLOADED");
      apiMocks.createRequest.mockResolvedValue(createdRequest("PROBLEM_REPORT"));
      apiMocks.initiateRequestAttachment.mockResolvedValue(upload);
      apiMocks.finalizeAttachment.mockResolvedValue(waiting);
      apiMocks.listRequestAttachments.mockResolvedValue([waiting]);
      const mounted = await mountPage("PROBLEM_REPORT");
      await fillValidForm(mounted.container, "PROBLEM_REPORT");
      await selectFiles(mounted.container, [new File(["photo"], "sample.jpg", { type: "image/jpeg" })]);
      await dispatchClick(button(mounted.container, "Raportează problema"));
      await settleReact(12);

      const reads = apiMocks.listRequestAttachments.mock.calls.length;
      await advanceTimers(ATTACHMENT_POLL_INTERVAL_MS);
      expect(apiMocks.listRequestAttachments).toHaveBeenCalledTimes(reads + 1);
      expect(mounted.container.textContent).toContain("Se încarcă fotografiile");

      apiMocks.listRequestAttachments.mockResolvedValue([attachment(upload.attachment.id, "AVAILABLE")]);
      await advanceTimers(ATTACHMENT_POLL_INTERVAL_MS);
      await settleReact(12);
      expect(mounted.container.querySelector('[data-testid="requests-destination"]')).not.toBeNull();
      expect(apiMocks.createRequest).toHaveBeenCalledOnce();
      expect(apiMocks.initiateRequestAttachment).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
});
