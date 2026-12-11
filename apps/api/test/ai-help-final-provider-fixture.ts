
import type { spawn, SpawnOptions } from "node:child_process";
import { EventEmitter } from "node:events";
import type { IncomingMessage } from "node:http";
import type { request, RequestOptions } from "node:https";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { expect, vi } from "vitest";
import { WindowsHelpTransport } from "../src/ai-help/help-bridge";
import { HostedHelpTransport } from "../src/ai-help/hosted-help-transport";
import { type HostedHelpBinding } from "../src/ai-help/hosted-help-config";

type Operation = "Count" | "Generate" | "CountRoute" | "Route" | "CountSynthesis" | "Synthesize";
type Payload = Record<string, unknown> & { input: string };
type ExpectedCall = { operation: Operation; respond: (input: Payload) => object };
export type WindowsLaunch = (launch: typeof spawn, flags: readonly string[], options: SpawnOptions) => ReturnType<typeof spawn>;

export function providerSimulation(binding: HostedHelpBinding, sequence: readonly ExpectedCall[]) {
  const writes: Operation[] = [];
  const calls: { operation: Operation; bytes: number; ready: boolean }[] = [];
  const privateFixture = "BLOCK1_PRIVATE_SYNTHETIC";
  const requestId = "req_Block1Synthetic";
  let index = 0;

  function respond(operation: Operation, bytes: Buffer | string, ready: boolean) {
    const expected = sequence[index++];
    expect(operation).toBe(expected?.operation);
    const wire = bytes.toString().trimEnd();
    const payload = JSON.parse(wire) as Payload;
    expect(payload).toMatchObject({ model: "gpt-6.2-sol", reasoning: { effort: "high" } });
    if (operation.startsWith("Count")) expect(payload).not.toHaveProperty("store");
    else expect(payload).toMatchObject({ store: false, service_tier: "default", truncation: "disabled" });
    expect(wire).not.toContain(privateFixture);
    const call = { operation, bytes: Buffer.byteLength(wire), ready };
    calls.push(call);
    return { call, json: expected!.respond(payload) };
  }

  const windows: WindowsLaunch = (launch, flags, options) => {
    const [, , , fileFlag, worker, operationFlag, operation, timeoutFlag, timeout, guarded] = flags;
    expect([fileFlag, operationFlag, timeoutFlag, guarded]).toEqual(["-File", "-Operation", "-TimeoutSeconds", "-GuardedDispatch"]);
    expect(worker).toMatch(/Invoke-AiHelpOpenAI\.ps1$/);
    expect(operation).toBe(sequence[index]?.operation);
    // The response can be precomputed from this fixture's case. The real payload is checked again on stdin.
    const expected = sequence[index]!;
    const env = Object.fromEntries(Object.entries(process.env)
      .filter(([name]) => !/^(?:AI_HELP_OPENAI_|OPENAI_|RAILWAY_|SUPABASE_)/.test(name)));
    Object.assign(env, { NODE_ENV: "development", DATA_STORE: "postgres",
      DATABASE_URL: "postgresql://127.0.0.1/barrels_ai_help_devtest",
      AI_HELP_LOCAL_DEVTEST: "true", AI_HELP_PHASE3_LOCAL: "true", AI_HELP_EXPECTED_PHASE3_CAP_NANOS: "5000000000",
      BLOCK1_FINAL_PROVIDER_JSON: JSON.stringify(expected.respond({ input: "", model: "gpt-6.2-sol" })),
    });
    const child = launch("pwsh.exe", [...flags.slice(0, 4), join(worker!, "../Block1-FinalProvider.fixture.ps1"),
      "-Worker", worker!, "-Operation", operation!, "-TimeoutSeconds", timeout!, "-GuardedDispatch"], { ...options, env });
    let pipe = "";
    let sent: { call: (typeof calls)[number] } | undefined;
    child.stdout?.on("data", chunk => {
      pipe += String(chunk);
      if (sent && pipe.startsWith("AI_HELP_READY")) sent.call.ready = true;
    });
    const write = child.stdin!.write.bind(child.stdin);
    vi.spyOn(child.stdin!, "write").mockImplementation((chunk, ...args: unknown[]) => {
      if (typeof chunk === "string" && chunk.startsWith("{")) sent = respond(operation as Operation, chunk, false);
      return (write as (...items: unknown[]) => boolean)(chunk, ...args);
    });
    const end = child.stdin!.end.bind(child.stdin);
    vi.spyOn(child.stdin!, "end").mockImplementation((chunk, ...args: unknown[]) => {
      if (chunk === "DISPATCH\n") writes.push(operation as Operation);
      return (end as (...items: unknown[]) => NonNullable<typeof child.stdin>)(chunk, ...args);
    });
    child.on("close", () => {
      expect(pipe).not.toContain(privateFixture);
      expect(pipe).not.toContain('"type":"reasoning"');
    });
    return child;
  };

  const linux = new HostedHelpTransport({ ...binding, ledgerUrl: "postgresql://synthetic.invalid/fixture",
    apiKey: ["sk", "proj", randomBytes(24).toString("base64url")].join("-"),
    project: "proj_block1_synthetic", organization: "org-block1-synthetic",
  }, ((options: RequestOptions, receive: (result: IncomingMessage) => void) => {
    expect(options).toMatchObject({ hostname: "api.openai.com", servername: "api.openai.com", port: 443, method: "POST",
      rejectUnauthorized: true, minVersion: "TLSv1.2", agent: false });
    const operation = sequence[index]?.operation;
    expect(operation).toBeDefined();
    expect(options.path).toBe(operation!.startsWith("Count") ? "/v1/responses/input_tokens" : "/v1/responses");
    const socket = Object.assign(new EventEmitter(), { authorized: true });
    const outbound = Object.assign(new EventEmitter(), {
      end(bytes: Buffer) {
        writes.push(operation!);
        const { json } = respond(operation!, bytes, true);
        queueMicrotask(() => {
          const stream = Object.assign(new EventEmitter(), { statusCode: 200, headers: { "x-request-id": requestId }, destroy() {} });
          receive(stream as unknown as IncomingMessage);
          stream.emit("data", Buffer.from(JSON.stringify(json)));
          stream.emit("end");
        });
      },
      destroy() {},
    });
    queueMicrotask(() => { outbound.emit("socket", socket); socket.emit("secureConnect"); });
    return outbound;
  }) as unknown as typeof request);

  return { calls, writes, windows, transport: process.platform === "win32" ? new WindowsHelpTransport() : linux };
}

export const finalCount = () => ({ input_tokens: 300 });
const reasoning = { type: "reasoning", id: "rs_block1_fixture", summary: [], encrypted_content: "BLOCK1_PRIVATE_SYNTHETIC" };
export function finalResponse(item: object, variant: "valid" | "unknown" | "incomplete" = "valid") {
  return { model: "gpt-6.2-sol", service_tier: "default", status: variant === "incomplete" ? "incomplete" : "completed",
    incomplete_details: variant === "incomplete" ? { reason: "max_output_tokens" } : null,
    usage: { input_tokens: 300, output_tokens: 128, output_tokens_details: { reasoning_tokens: 96 }, total_tokens: 428 },
    output: [reasoning, ...(variant === "unknown" ? [{ type: "unexpected" }] : []), item] };
}
export function finalMessage(content: object) {
  return { type: "message", status: "completed", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(content) }] };
}
