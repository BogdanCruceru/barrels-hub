import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { HelpDispatchRefused, WindowsHelpTransport } from "./help-bridge";

vi.mock("node:child_process", () => ({ spawn: vi.fn() }));

function pipeFixture() {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn(),
  });
  const input: string[] = [];
  child.stdin.setEncoding("utf8").on("data", chunk => input.push(chunk));
  vi.mocked(spawn).mockReturnValueOnce(child as unknown as ReturnType<typeof spawn>);
  return { child, input, transport: new WindowsHelpTransport() };
}

describe.skipIf(process.platform !== "win32")("Windows anonymous dispatch pipe", () => {
  it("writes the dispatch command only after readiness and a successful final gate", async () => {
    const { child, input, transport } = pipeFixture();
    let release!: () => void;
    const gate = vi.fn(() => new Promise<void>(resolve => { release = resolve; }));
    const result = transport.operational({ input: "synthetic" }, false, 500, gate);
    expect(input).toEqual(['{"input":"synthetic"}\n']);
    expect(vi.mocked(spawn).mock.lastCall?.[1]).toContain("-GuardedDispatch");
    expect(gate).not.toHaveBeenCalled();
    child.stdout.write("AI_HELP_");
    expect(gate).not.toHaveBeenCalled();
    child.stdout.write("READY\r\n");
    expect(gate).toHaveBeenCalledOnce();
    expect(input).toHaveLength(1);
    release();
    await vi.waitFor(() => expect(input).toHaveLength(2));
    expect(input[1]).toBe("DISPATCH\n");
    child.stdout.write('{"http":200,"body":{"status":"completed"},"requestReference":"req_synthetic01"}');
    child.emit("close", 0);
    await expect(result).resolves.toEqual({ http: 200, body: { status: "completed" }, requestReference: "req_synthetic01" });
  });

  it("stops the local worker before dispatch if the gate declines", async () => {
    const { child, input, transport } = pipeFixture();
    const refused = new HelpDispatchRefused("access_changed");
    const result = transport.operational({}, false, 500, async () => { throw refused; });
    child.stdout.write("AI_HELP_READY\n");
    await expect(result).rejects.toBe(refused);
    expect(input).toEqual(["{}\n"]);
    expect(child.kill).toHaveBeenCalledOnce();
  });

  it("refuses a response before the handshake and sanitizes unexpected output", async () => {
    const { child, input, transport } = pipeFixture();
    const gate = vi.fn(async () => undefined);
    const result = transport.operational({}, false, 500, gate);
    child.stdout.write('{"http":200,"body":"synthetic premature output"}\n');
    await expect(result).rejects.toMatchObject({ code: "unavailable" });
    expect(gate).not.toHaveBeenCalled();
    expect(input).toEqual(["{}\n"]);
  });
});
