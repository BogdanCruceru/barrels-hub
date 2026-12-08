import { afterEach, describe, expect, it, vi } from "vitest";
import { checkReleaseCompatibility, getReleaseCompatibility, reassignTask } from "./api";
const ready={status:"ready",protocols:{reassignment:"reassign-v19-uuid-v1",reconciliation:"reassignment-terminal-v1"}};
afterEach(()=>vi.unstubAllGlobals());
describe("readiness advisory gate",()=>{
  it.each([{}, {status:"ready"}, {...ready,protocols:{reassignment:"legacy",reconciliation:"reassignment-terminal-v1"}}])("blocks an old or unrecognized readiness response",async body=>{
    vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify(body))));
    expect(await checkReleaseCompatibility()).toBe(false);expect(getReleaseCompatibility()).toBe("incompatible");
  });
  it("checks fresh readiness and never falls back if a later request reaches an old API",async()=>{
    const fetchMock=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify(ready)))
      .mockResolvedValueOnce(new Response(JSON.stringify({message:"Not Found"}),{status:404}));
    vi.stubGlobal("fetch",fetchMock);
    expect(await checkReleaseCompatibility()).toBe(true);
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({cache:"no-store"});
    await expect(reassignTask("synthetic","task",{operationId:crypto.randomUUID(),assigneeId:crypto.randomUUID(),dueAt:"2031-01-01T00:00:00.000Z"})).rejects.toMatchObject({status:404});
    expect(fetchMock).toHaveBeenCalledTimes(2);expect(fetchMock.mock.calls[1]![0]).toMatch(/reassign-v19$/);
  });
  it("shares only a pending background probe and starts a fresh read after it settles", async () => {
    let finish!: (response: Response) => void;
    const fetchMock = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce(new Response("{}", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    const first = checkReleaseCompatibility();
    expect(checkReleaseCompatibility()).toBe(first);
    await Promise.resolve();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    finish(new Response(JSON.stringify(ready)));
    expect(await first).toBe(true);
    expect(await checkReleaseCompatibility()).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not let a late ready response override a newer maintenance check",async()=>{
    let finish!:(response:Response)=>void;
    vi.stubGlobal("fetch",vi.fn().mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;})).mockResolvedValueOnce(new Response("{}",{status:503})));
    const old = checkReleaseCompatibility();
    await Promise.resolve();
    expect(await checkReleaseCompatibility({ fresh: true })).toBe(false);
    finish(new Response(JSON.stringify(ready)));expect(await old).toBe(false);expect(getReleaseCompatibility()).toBe("maintenance");
  });
});
