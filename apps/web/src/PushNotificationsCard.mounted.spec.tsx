// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PushNotificationsCard } from "./PushNotificationsCard";
import { mountReact, flushReact, dispatchClick, enableReactActEnvironment, type MountedReact } from "./test/mounted-react";
const push=vi.hoisted(()=>({loadPushNotificationState:vi.fn(),activatePushNotifications:vi.fn()}));
vi.mock("./push-notifications", async (original) => ({
  ...await original<typeof import("./push-notifications")>(),
  ...push,
}));
let mounted:MountedReact|undefined,restore:()=>void;
beforeEach(()=>{restore=enableReactActEnvironment();vi.clearAllMocks();vi.spyOn(console,"warn").mockImplementation(()=>undefined);});
afterEach(async()=>{await mounted?.unmount();mounted=undefined;restore();vi.restoreAllMocks();});
describe("Push feedback without changing enrollment",()=>{
  it("shows an unavailable-state error instead of silently hiding it, then clears on successful reload",async()=>{
    push.loadPushNotificationState.mockRejectedValueOnce(Error("Technical internal error"));
    mounted=await mountReact(<PushNotificationsCard token="synthetic"/>);await flushReact();
    expect(mounted.container.querySelector('[role="alert"]')?.textContent).toContain("după reconectare");
    expect(console.warn).toHaveBeenCalledWith("push_state_check_failed",{category:"unclassified"});
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("Technical internal");
    expect(mounted.container.textContent).not.toContain("Technical");expect(mounted.container.querySelector('button')).toBeNull();
    push.loadPushNotificationState.mockResolvedValueOnce("active");await mounted.rerender(<PushNotificationsCard token="new-synthetic"/>);await flushReact();
    expect(mounted.container.textContent).toBe("");expect(push.activatePushNotifications).not.toHaveBeenCalled();
  });
  it("checks a renewed session only after the pending registration has settled", async () => {
    let confirm!: (state: string) => void;
    let respond!: (state: string) => void;
    const registration = new Promise<string>((resolve) => { confirm = resolve; });
    const stale = new Promise<string>((resolve) => { respond = resolve; });
    let saved = false;
    push.loadPushNotificationState.mockResolvedValueOnce("available")
      .mockImplementationOnce(() => saved ? Promise.resolve("active") : stale);
    push.activatePushNotifications.mockReturnValueOnce(registration);
    mounted = await mountReact(<PushNotificationsCard token="initial" />);
    await dispatchClick(mounted.container.querySelector("button")!);
    await mounted.rerender(<PushNotificationsCard token="renewed" />);
    saved = true;
    confirm("active");
    await flushReact();
    respond("available");
    await flushReact();
    expect(push.loadPushNotificationState).toHaveBeenLastCalledWith("renewed");
    expect(mounted.container.querySelector("button")).toBeNull();
    expect(push.activatePushNotifications).toHaveBeenCalledOnce();
  });
  it("retains explicit retry after activation failure without exposing browser internals",async()=>{
    push.loadPushNotificationState.mockResolvedValue("available");
    push.activatePushNotifications.mockRejectedValueOnce(Error("Push service endpoint details")).mockResolvedValueOnce("active");
    mounted=await mountReact(<PushNotificationsCard token="synthetic"/>);await flushReact();
    await dispatchClick(mounted.container.querySelector('button')!);await flushReact();
    expect(mounted.container.textContent).toContain("nu este confirmată");expect(mounted.container.textContent).not.toContain("endpoint");
    expect(push.activatePushNotifications).toHaveBeenCalledTimes(1);
    await dispatchClick(mounted.container.querySelector('button')!);await flushReact();expect(mounted.container.textContent).toBe("");
  });
});
