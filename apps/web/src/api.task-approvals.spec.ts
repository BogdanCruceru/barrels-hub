import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createTaskApproval,
  decideTaskApproval,
  getTaskApprovalOptions,
  listTaskApprovals,
  supersedeTaskApproval,
  adminCloseTask,
  ApiError,
} from "./api";
afterEach(() => vi.unstubAllGlobals());
describe("Task approvals client", () => {
  it("supersedes through the exact parent/predecessor route with stable key and only revision fields",async()=>{
    const fetcher=vi.fn(async(_url: string, _init: RequestInit)=>new Response("{}"));vi.stubGlobal("fetch",fetcher);
    const input={title:"Revised title",description:"Revised description",requestedDecision:"Revised decision"};
    await supersedeTaskApproval("test","parent","predecessor",input,"revision-key");
    expect(fetcher).toHaveBeenCalledWith("http://localhost:3000/api/v1/requests/tasks/parent/approvals/predecessor/supersede",
      expect.objectContaining({method:"POST",body:JSON.stringify(input)}));
    const init=fetcher.mock.calls[0]![1];
    expect(new Headers(init.headers).get("Idempotency-Key")).toBe("revision-key");
  });
  it("uses authenticated task-bound routes, canonical contract and stable idempotency key", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(new Response("{}", { headers: { "Content-Type": "application/json" } }));
    fetcher.mockImplementation(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetcher);
    const input = {
      title: "Approval",
      description: "Description",
      requestedDecision: "Decision",
      approvalAuthorityType: "EXECUTIVE" as const,
      approvalDivisionId: null,
      fulfillmentDivisionId: null,
      blocksCompletion: true,
    };
    await getTaskApprovalOptions("test", "task");
    await listTaskApprovals("test", "task");
    await createTaskApproval("test", "task", input, "stable");
    await decideTaskApproval("test", "task", "approval", {
      decision: "REJECT",
      decisionReason: "Reason",
    });
    expect(fetcher.mock.calls.map((c) => c[0])).toEqual([
      "http://localhost:3000/api/v1/requests/tasks/task/approvals/options",
      "http://localhost:3000/api/v1/requests/tasks/task/approvals",
      "http://localhost:3000/api/v1/requests/tasks/task/approvals",
      "http://localhost:3000/api/v1/requests/tasks/task/approvals/approval/decision",
    ]);
    for (const call of fetcher.mock.calls)
      expect(new Headers(call[1].headers).get("Authorization")).toBe("Bearer test");
    expect(new Headers(fetcher.mock.calls[2]![1].headers).get("Idempotency-Key")).toBe("stable");
    expect(JSON.parse(fetcher.mock.calls[2]![1].body)).toEqual(input);
    expect(JSON.parse(fetcher.mock.calls[3]![1].body)).toEqual({
      decision: "REJECT",
      decisionReason: "Reason",
    });
  });
  it("maps completion gate to safe Romanian message and preserves code", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ error: "task_approval_gate_blocked" }), { status: 409 }),
        ),
    );
    await expect(adminCloseTask("test", "task", { closureReason: "Test" })).rejects.toMatchObject({
      message: "Taskul nu poate fi finalizat până când aprobările obligatorii sunt soluționate.",
      stableCode: "task_approval_gate_blocked",
      status: 409,
    });
  });
  it("keeps 403 status for decision UX", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 403 })));
    await expect(
      decideTaskApproval("test", "task", "approval", { decision: "APPROVE" }),
    ).rejects.toBeInstanceOf(ApiError);
  });
});
