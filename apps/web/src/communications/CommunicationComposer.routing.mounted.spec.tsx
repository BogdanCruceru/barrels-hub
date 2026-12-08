// @vitest-environment jsdom
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { App } from "../App";
import { dispatchClick, enableReactActEnvironment, mountReact, runInAct } from "../test/mounted-react";

vi.mock("../auth", () => ({
  useAuth: () => ({
    principal: { displayName: "Synthetic Manager", locationIds: [], roles: ["EXECUTIVE_MANAGER"], userId: "qa-manager" },
    status: "authenticated",
    token: "synthetic",
  }),
}));

vi.mock("../AppShell", async () => {
  const { Outlet } = await import("react-router-dom");
  const { AppBackNavigation } = await import("../app-navigation");
  return { AppShell: () => <AppBackNavigation manager><Outlet /></AppBackNavigation> };
});

vi.mock("../api", async (importOriginal) => ({
  ...await importOriginal<typeof import("../api")>(),
  supportsCommunications: () => true,
  canWriteCommunications: () => true,
  communicationApi: async (_token: string, path: string) => {
    if (!path.startsWith("?archived=")) throw new Error("Unplanned request: " + path);
    return [];
  },
}));

vi.mock("./CommunicationComposer", () => ({
  CommunicationComposer: ({ id, onSent }: { id: string; onSent: () => void }) => (
    <section>
      <output aria-label="Draft ID">{id}</output>
      <button type="button" onClick={onSent}>Confirma publicarea</button>
    </section>
  ),
}));

vi.mock("./CommunicationThread", async () => {
  const { BackButton } = await import("../app-navigation");
  return { CommunicationThread: ({ id }: { id: string }) => (
    <section>
      <output aria-label="Published ID">{id}</output>
      <BackButton />
    </section>
  ) };
});

it("starts a separate draft when a second notice is opened after a publication", async () => {
  const restore = enableReactActEnvironment();
  const view = await mountReact(<MemoryRouter initialEntries={["/communications"]}><App /></MemoryRouter>);
  try {
    const openNotice = () => runInAct(() => view.container.querySelector<HTMLAnchorElement>('a[href="/communications/new"]')!.click());
    const draftId = () => view.container.querySelector('[aria-label="Draft ID"]')?.textContent;
    await openNotice();
    const first = draftId();
    expect(first).toMatch(/^[a-f0-9-]{36}$/);
    const buttons = [...view.container.querySelectorAll("button")];
    await dispatchClick(buttons.find((button) => button.textContent === "Confirma publicarea")!);
    expect(view.container.querySelector('[aria-label="Published ID"]')?.textContent).toBe(first);
    await dispatchClick(view.container.querySelector('[aria-label="Înapoi"]')!);
    await openNotice();
    expect(draftId()).toMatch(/^[a-f0-9-]{36}$/);
    expect(draftId()).not.toBe(first);
  } finally {
    await view.unmount();
    restore();
  }
});
