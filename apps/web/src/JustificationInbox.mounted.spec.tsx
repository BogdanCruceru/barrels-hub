// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { TaskJustificationNotificationDto } from "@barrels/contracts";
import { RequestsPage } from "./RequestsPage";
import { dispatchClick, dispatchEventInAct, enableReactActEnvironment, flushReact, mountReact, runInAct, type MountedReact } from "./test/mounted-react";

const api = vi.hoisted(() => ({
  listJustificationNotifications: vi.fn(),
  markJustificationNotificationRead: vi.fn(),
  listInbox: vi.fn(),
  listManagerNotifications: vi.fn(),
  listTaskAssignmentNotifications: vi.fn(),
  getAttentionOverview: vi.fn(),
}));
const auth = vi.hoisted(() => ({
  token: "synthetic",
  principal: { userId: "actor", displayName: "Synthetic", roles: ["STAFF"], locationIds: ["location"] },
}));
vi.mock("./auth", () => ({ useAuth: () => auth }));
vi.mock("./api", async importOriginal => ({ ...(await importOriginal<typeof import("./api")>()), ...api }));
const notice: TaskJustificationNotificationDto = { id: "notice", taskId: "task", taskCode: "BT-SYNTHETIC", title: "Synthetic Task",
  justificationRequestId: "request", assignmentCycleId: "cycle", type: "JUSTIFICATION_REQUESTED", currentAssignment: true, state: "PENDING", createdAt: "2026-10-19T10:00:00Z", read: false, reason: null };
let mounted: MountedReact | undefined, reset: () => void;
beforeEach(() => {
  vi.resetAllMocks();
  reset = enableReactActEnvironment();
  api.listJustificationNotifications.mockResolvedValue([notice]);
  api.markJustificationNotificationRead.mockResolvedValue({ ...notice, read: true });
  api.listInbox.mockResolvedValue([]);
  api.listManagerNotifications.mockResolvedValue([]);
  api.listTaskAssignmentNotifications.mockResolvedValue([]);
  api.getAttentionOverview.mockResolvedValue({ tasks: [], taskActions: [], entries: [], actionCount: 0, unreadInformationCount: 0 });
});
afterEach(async () => { await mounted?.unmount(); mounted = undefined; reset(); });
function Destination() { const location = useLocation(); return <p>{location.pathname}{location.search}</p>; }
function page(token = "synthetic") {
  auth.token = token;
  return <MemoryRouter initialEntries={["/inbox"]}><Routes>
    <Route path="/inbox" element={<RequestsPage inbox />} />
    <Route path="/tasks" element={<Destination />} />
  </Routes></MemoryRouter>;
}
async function render() { mounted = await mountReact(page()); await flushReact(); }
function button(label: string) { return [...mounted!.container.querySelectorAll("button")].find(item => item.textContent === label)!; }
function open() { return button("Deschide taskul"); }

describe("persistent justification Inbox", () => {
  it("loads server-persisted notification and reauthorizes navigation to its canonical Task", async () => {
    await render();
    expect(mounted!.container.textContent).toContain("BT-SYNTHETIC");
    expect(mounted!.container.textContent).toContain("Necitită");
    await dispatchClick(open());
    expect(api.markJustificationNotificationRead).toHaveBeenCalledWith("synthetic", "notice", "inbox-read:actor:justification:notice");
    expect(mounted!.container.textContent).toBe("/tasks?taskId=task");
  });
  it("reloads read state after remount/login without browser persistence", async () => {
    await render(); await mounted!.unmount();
    api.listJustificationNotifications.mockResolvedValue([{ ...notice, read: true }]);
    await render();
    expect(mounted!.container.querySelector("article")).toBeNull();
    await dispatchClick(button("Citite"));
    expect(mounted!.container.querySelector("article")?.textContent).toContain("Citită");
    expect(mounted!.container.querySelector("article")?.textContent).not.toContain("Necitită");
  });
  it("shows authorized reply safely and wraps long text on mobile", async () => {
    api.listJustificationNotifications.mockResolvedValue([{ ...notice, type: "JUSTIFICATION_RESPONDED", reason: "<script>reason</script>" }]);
    await render();
    expect(mounted!.container.textContent).toContain("Executantul a răspuns");
    expect(mounted!.container.textContent).toContain("<script>reason</script>");
    expect(mounted!.container.querySelector("script")).toBeNull();
    expect([...mounted!.container.querySelectorAll("p")].find(p => p.textContent === "<script>reason</script>")!.style.whiteSpace).toBe("pre-wrap");
  });
  it("clears private cached notifications after authoritative revocation", async () => {
    await render(); api.listJustificationNotifications.mockResolvedValue([]);
    await dispatchEventInAct(window, new Event("barrels:task-access-revalidate"));
    expect(mounted!.container.querySelector("article")).toBeNull();
  });
  it("fails closed on unavailable authorization refresh", async () => {
    await render(); api.listJustificationNotifications.mockRejectedValue(new Error("Unavailable"));
    await dispatchEventInAct(window, new Event("focus"));
    expect(mounted!.container.textContent).not.toContain("Synthetic Task");
    expect(mounted!.container.querySelector('[role="alert"]')).not.toBeNull();
  });
  it("does not navigate after denied mark-read and suppresses duplicate activation", async () => {
    let reject!: (error: Error) => void;
    api.markJustificationNotificationRead.mockReturnValue(new Promise((_, no) => { reject = no; }));
    await render(); const button = open(); await dispatchClick(button); await dispatchClick(button);
    expect(api.markJustificationNotificationRead).toHaveBeenCalledTimes(1);
    api.listJustificationNotifications.mockResolvedValue([]);
    await runInAct(() => reject(new Error("Denied")));
    expect(mounted!.container.textContent).not.toContain("/tasks");
    expect(mounted!.container.textContent).not.toContain("Synthetic Task");
  });
  it("ignores stale reads after switching account context", async () => {
    let resolve!: (value: TaskJustificationNotificationDto[]) => void;
    api.listJustificationNotifications.mockReturnValueOnce(new Promise(yes => { resolve = yes; }));
    await render(); api.listJustificationNotifications.mockResolvedValue([]);
    await mounted!.rerender(page("other-actor"));
    await runInAct(() => resolve([notice]));
    expect(mounted!.container.textContent).not.toContain("Synthetic Task");
  });
  it("never navigates a new actor when an old actor's opening request completes late", async () => {
    let resolve!: (value: TaskJustificationNotificationDto) => void;
    api.markJustificationNotificationRead.mockReturnValueOnce(new Promise(yes => { resolve = yes; }));
    await render(); await dispatchClick(open());
    api.listJustificationNotifications.mockResolvedValue([]);
    await mounted!.rerender(page("other-actor"));
    await runInAct(() => resolve({ ...notice, read: true }));
    expect(mounted!.container.textContent).not.toContain("/tasks");
  });
  it.each([
    ['JUSTIFICATION_ANALYZED','Justificarea a fost analizată.'],
    ['JUSTIFICATION_CLARIFICATION_REQUESTED','Ți s-au solicitat clarificări suplimentare.'],
    ['JUSTIFICATION_CLARIFICATION_RESPONDED','Executantul a răspuns clarificării solicitate de tine.'],
  ] as const)('renders the %s review event without acceptance/rejection semantics',async(type,label)=>{
    api.listJustificationNotifications.mockResolvedValue([{...notice,type,reason:type==='JUSTIFICATION_ANALYZED'?null:'Clarification message'}]);
    await render();expect(mounted!.container.textContent).toContain(label);
    if(type==='JUSTIFICATION_ANALYZED')expect(mounted!.container.textContent).toContain('nu reprezintă acceptare sau respingere');
  });
});
