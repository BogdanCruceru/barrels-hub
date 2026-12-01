// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { LoginPage } from "./LoginPage";
import { dispatchEventInAct, enableReactActEnvironment, mountReact } from "./test/mounted-react";

const { login, prepare } = vi.hoisted(() => ({ login: vi.fn(), prepare: vi.fn() }));
vi.mock("./auth", () => ({ useAuth: () => ({ ready: true, token: null, login }) }));
vi.mock("./communications/communication-tone", () => ({ prepareCommunicationAudio: prepare }));

it("uses the login gesture to prepare audio without making authentication wait for audio permission", async () => {
  const restore = enableReactActEnvironment();
  const order: string[] = [];
  prepare.mockImplementation(() => {
    order.push("audio");
    return new Promise<void>(() => {});
  });
  login.mockImplementation(async () => { order.push("login"); });
  const view = await mountReact(<LoginPage />);
  try {
    expect(order).toEqual([]);
    await dispatchEventInAct(view.container.querySelector("form")!, new Event("submit", {
      bubbles: true, cancelable: true,
    }));
    expect(order).toEqual(["audio", "login"]);
  } finally {
    await view.unmount();
    restore();
  }
});
