// @vitest-environment jsdom
import type { AuthPrincipal, ManagerNotificationDto } from "@barrels/contracts";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ResolutionVerification } from "./RequestsPage";
import { dispatchClick, dispatchEventInAct, enableReactActEnvironment, flushReact, mountReact, type MountedReact } from "./test/mounted-react";
const mocks = vi.hoisted(() => ({ verifyTaskResolution: vi.fn(), getTaskFollowUpOptions: vi.fn() }));
vi.mock("./api", async original => ({ ...await original<typeof import("./api")>(), ...mocks }));
const principal: AuthPrincipal = { userId: "manager", displayName: "Manager", roles: ["LOCATION_MANAGER"], locationIds: ["location"] };
const notification: ManagerNotificationDto = { id: "notification", taskId: "task", taskCode: "BT-1", requestId: "request", requestCode: "BR-1",
  assigneeId: "executor", assigneeName: "Executant", locationId: "location", taskStatus: "RESOLVED", taskUpdatedAt: "2026-10-03T09:00:00.000Z",
  createdAt: "2026-10-03T09:00:00.000Z", title: "Problemă", message: "Rezolvare", read: false, type: "TASK_RESOLVED" };
let mounted: MountedReact | undefined, restore: () => void;
beforeEach(() => { restore = enableReactActEnvironment(); mocks.verifyTaskResolution.mockReset(); mocks.getTaskFollowUpOptions.mockResolvedValue({ canCreateFollowUp: false, responsibleDivisions: [] }); });
afterEach(async () => { await mounted?.unmount(); mounted = undefined; restore(); });
describe("Existing resolution review correction", () => {
  it("keeps Inbox confirm-close on the same endpoint and callback", async () => {
    mocks.verifyTaskResolution.mockResolvedValue({ id: "task", managerDecision: "CLOSED" });
    const decided = vi.fn();
    mounted = await mountReact(createElement(ResolutionVerification, { notification, principal, token: "test", onDecision: decided }));
    const button = [...mounted.container.querySelectorAll("button")].find(x => x.textContent === "Confirmă și închide")!;
    await dispatchClick(button); await flushReact();
    expect(mocks.verifyTaskResolution).toHaveBeenCalledWith("test", "task", { action: "CONFIRM_CLOSE", reason: undefined });
    expect(decided).toHaveBeenCalledWith("task", "CLOSED");
  });
  it("uses the existing reason and stable retry key without duplicate text fields", async () => {
    mocks.verifyTaskResolution.mockRejectedValueOnce(new Error("Conexiune întreruptă")).mockResolvedValueOnce({ id: "task", managerDecision: "REOPENED" });
    const decided = vi.fn();
    mounted = await mountReact(createElement(ResolutionVerification, { notification, principal, token: "test", onDecision: decided }));
    const textarea = mounted.container.querySelector("textarea")!;
    expect(mounted.container.querySelectorAll("textarea")).toHaveLength(1);
    const button = [...mounted.container.querySelectorAll("button")].find(x => x.textContent === "Trimite pentru corectare")!;
    expect(button.disabled).toBe(true);
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, "Verifică etanșarea.");
    await dispatchEventInAct(textarea, new Event("input", { bubbles: true }));
    await dispatchClick(button); await flushReact();
    expect(mounted.container.textContent).toContain("Conexiune întreruptă");
    // A visibility refresh after an ambiguous response must not change the retry fingerprint.
    await mounted.rerender(createElement(ResolutionVerification, { notification: { ...notification, taskUpdatedAt: "2026-10-03T09:01:00.000Z" }, principal, token: "test", onDecision: decided }));
    await dispatchClick(button); await flushReact();
    const first = mocks.verifyTaskResolution.mock.calls[0]![2];
    expect(first).toMatchObject({ action: "REOPEN", reason: "Verifică etanșarea.", expectedTaskUpdatedAt: notification.taskUpdatedAt, idempotencyKey: expect.any(String) });
    expect(mocks.verifyTaskResolution.mock.calls[1]![2]).toEqual(first);
    expect(decided).toHaveBeenCalledWith("task", "REOPENED");
  });
  it("keeps self-REOPEN unavailable, including for Executive", async () => {
    mounted = await mountReact(createElement(ResolutionVerification, { notification, principal: { ...principal, userId: "executor", roles: ["EXECUTIVE_MANAGER"] }, token: "test", onDecision: vi.fn() }));
    expect(mounted.container.textContent).not.toContain("Trimite pentru corectare");
    expect(mounted.container.textContent).toContain("Confirmă și închide");
  });
});
