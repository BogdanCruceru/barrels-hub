// @vitest-environment jsdom
import type { TaskJustificationContextDto } from "@barrels/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TaskJustificationPanel } from "./TaskJustificationPanel";
import { ApiError } from "./api";
import { dispatchClick, dispatchEventInAct, enableReactActEnvironment, flushReact, mountReact, runInAct, type MountedReact } from "./test/mounted-react";

const api = vi.hoisted(() => ({ listTaskJustifications: vi.fn(), createTaskJustification: vi.fn(), respondTaskJustification: vi.fn() }));
vi.mock("./api", async original => ({ ...await original<typeof import("./api")>(), ...api }));
const pending: TaskJustificationContextDto = { assignmentCycleId: "cycle", canCreate: false, requests: [{ id: "request", assignmentCycleId: "cycle", state: "PENDING", createdAt: new Date().toISOString(), completedAt: null, reason: null, canRespond: true }] };
let mounted: MountedReact | undefined, resetAct: () => void;
beforeEach(() => {
  vi.resetAllMocks(); resetAct = enableReactActEnvironment(); api.listTaskJustifications.mockResolvedValue(pending);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(async () => { await mounted?.unmount(); mounted = undefined; resetAct(); vi.unstubAllGlobals(); });
async function render() { mounted = await mountReact(<TaskJustificationPanel taskId="task" token="synthetic" />); await flushReact(); }
function button(text: string) { return [...mounted!.container.querySelectorAll("button")].find(node => node.textContent === text)!; }
async function fill(text: string) {
  const textarea = mounted!.container.querySelector("textarea")!;
  await runInAct(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, text);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
describe("manual justification UI", () => {
  it("shows a recoverable read failure without exposing cached data or initiating writes", async () => {
    api.listTaskJustifications.mockRejectedValueOnce(new Error("Offline")).mockResolvedValue(pending);
    await render();
    expect(mounted!.container.textContent).toContain("Justificările nu pot fi încărcate.");
    expect(api.createTaskJustification).not.toHaveBeenCalled();
    await dispatchClick(button("Reîncearcă încărcarea"));
    expect(mounted!.container.querySelector("textarea")).not.toBeNull();
  });
  it("creates with the server cycle and no automatic trigger", async () => {
    api.listTaskJustifications.mockResolvedValue({ ...pending, canCreate: true, requests: [] });
    api.createTaskJustification.mockResolvedValue(pending);
    await render(); expect(api.createTaskJustification).not.toHaveBeenCalled();
    await dispatchClick(button("Solicită justificare"));
    expect(api.createTaskJustification).toHaveBeenCalledWith("synthetic", "task", "cycle");
    expect(mounted!.container.textContent).toContain("Justificare solicitată");
  });
  it("submits a reason once, displays persisted result and removes the form", async () => {
    api.respondTaskJustification.mockResolvedValue({ ...pending, requests: [{ ...pending.requests[0], state: "COMPLETED", reason: "Synthetic reason", canRespond: false }] });
    await render(); await fill("  Synthetic reason  ");
    await dispatchClick(button("Trimite justificarea"));
    expect(api.respondTaskJustification).toHaveBeenCalledWith("synthetic", "task", "request", "Synthetic reason");
    expect(mounted!.container.textContent).toContain("Synthetic reason");
    expect(mounted!.container.querySelector("textarea")).toBeNull();
  });
  it("retains uncertain draft, reloads the same request and suppresses double click", async () => {
    let reject!: (error: Error) => void;
    api.respondTaskJustification.mockReturnValue(new Promise((_, no) => { reject = no; }));
    await render(); await fill("Keep for retry");
    const submit = button("Trimite justificarea");
    await dispatchClick(submit); await dispatchClick(submit);
    expect(api.respondTaskJustification).toHaveBeenCalledTimes(1);
    await runInAct(() => reject(new Error("Lost response"))); await flushReact();
    expect(mounted!.container.querySelector("textarea")!.value).toBe("Keep for retry");
    expect(api.listTaskJustifications).toHaveBeenCalledTimes(2);
    expect(mounted!.container.querySelector('[role="alert"]')).not.toBeNull();
  });
  it("recovers a lost creation response by reading the existing request", async () => {
    api.listTaskJustifications.mockResolvedValueOnce({ ...pending, canCreate: true, requests: [] }).mockResolvedValue(pending);
    api.createTaskJustification.mockRejectedValue(new Error("Lost response after commit"));
    await render(); await dispatchClick(button("Solicită justificare"));
    expect(api.createTaskJustification).toHaveBeenCalledTimes(1);
    expect(mounted!.container.textContent).toContain("Justificare solicitată");
    expect([...mounted!.container.querySelectorAll("button")].some(node => node.textContent === "Solicită justificare")).toBe(false);
  });
  it("clears private content on access revocation", async () => {
    await render(); await fill("Private draft");
    api.listTaskJustifications.mockRejectedValue(new ApiError("Denied", 404));
    await dispatchEventInAct(window, new Event("barrels:task-access-revalidate"));
    expect(mounted!.container.textContent).toBe("");
  });
  it("never carries an old-cycle draft into a new assignment", async () => {
    await render(); await fill("Old-cycle reason");
    api.listTaskJustifications.mockResolvedValue({ ...pending, assignmentCycleId: "new-cycle", requests: [{ ...pending.requests[0], id: "new-request", assignmentCycleId: "new-cycle" }] });
    await dispatchEventInAct(window, new Event("barrels:task-access-revalidate"));
    expect(mounted!.container.querySelector("textarea")!.value).toBe("");
    expect(button("Trimite justificarea").disabled).toBe(true);
  });
  it("does not show another actor's stale response after context switch", async () => {
    let resolve!: (value: TaskJustificationContextDto) => void;
    api.listTaskJustifications.mockReturnValueOnce(new Promise(yes => { resolve = yes; }));
    await render();
    api.listTaskJustifications.mockResolvedValue({ assignmentCycleId: null, canCreate: false, requests: [] });
    await mounted!.rerender(<TaskJustificationPanel taskId="different" token="different-actor" />);
    await runInAct(() => resolve({ ...pending, requests: [{ ...pending.requests[0]!, reason: "Private old actor" }] }));
    expect(mounted!.container.textContent).not.toContain("Private old actor");
  });
  it("manager read displays escaped text without a response form", async () => {
    api.listTaskJustifications.mockResolvedValue({ ...pending, requests: [{ ...pending.requests[0], state: "COMPLETED", reason: "<script>private</script>", canRespond: false }] });
    await render();
    expect(mounted!.container.textContent).toContain("<script>private</script>");
    expect(mounted!.container.querySelector("script,textarea")).toBeNull();
  });
});
