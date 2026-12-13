import { spawn } from "node:child_process";
import { join } from "node:path";
import { localAiHelpEligible, type HelpModelProfile, type HelpProviderPayload } from "./help-provider";

export type HelpWireResult = { http: number; body: unknown; requestReference?: string };
export type BeforeHelpDispatch = () => Promise<void>;
export const AI_HELP_TRANSPORT = Symbol("AI_HELP_TRANSPORT");

export interface HelpTransport {
  count(payload: HelpProviderPayload, beforeDispatch: BeforeHelpDispatch): Promise<HelpWireResult>;
  generate(payload: HelpProviderPayload, timeoutMs: number, beforeDispatch: BeforeHelpDispatch): Promise<HelpWireResult>;
}

export interface OperationalTransport {
  readonly routingOnly?: boolean;
  countOperational(payload: Record<string, unknown>, synthesis: boolean, beforeDispatch: BeforeHelpDispatch): Promise<HelpWireResult>;
  operational(payload: Record<string, unknown>, synthesis: boolean, timeoutMs: number, beforeDispatch: BeforeHelpDispatch): Promise<HelpWireResult>;
}

export type AiHelpTransport = HelpTransport & OperationalTransport & {
  semantic?(payload: Record<string, unknown>, count: boolean, timeoutMs: number, beforeDispatch: BeforeHelpDispatch): Promise<HelpWireResult>;
};

export class HelpTransportError extends Error {
  constructor(readonly code: "timeout" | "unavailable") { super(code); }
}

export class HelpDispatchRefused extends Error {
  constructor(readonly code: "access_changed" | "disabled") { super(code); }
}

export function helpCountBody({ model, input, instructions, text, reasoning }: HelpProviderPayload) {
  return { model, input, instructions, text, reasoning };
}

export function operationalCountBody(payload: Record<string, unknown>) {
  const { model, input, instructions, text, reasoning, tools, tool_choice, parallel_tool_calls } = payload;
  return { model, input, instructions, text, reasoning, tools, tool_choice, parallel_tool_calls };
}

export function helpRequestReference(value: unknown): string | undefined {
  return typeof value === "string" && /^req_[a-zA-Z0-9]{8,100}$/.test(value) ? value : undefined;
}

type Operation = "Count" | "Generate" | "Models" | "CountRoute" | "Route" | "CountSynthesis" | "Synthesize" | "CountSemantic" | "GenerateSemantic";

export class WindowsHelpTransport implements AiHelpTransport {
  private readonly script = join(__dirname, "../../../../tools/ai-help/Invoke-AiHelpOpenAI.ps1");

  count(payload: HelpProviderPayload, beforeDispatch: BeforeHelpDispatch) {
    return this.invoke("Count", helpCountBody(payload), 15_000, beforeDispatch);
  }

  generate(payload: HelpProviderPayload, timeoutMs: number, beforeDispatch: BeforeHelpDispatch) {
    return this.invoke("Generate", payload, timeoutMs, beforeDispatch);
  }

  countOperational(payload: Record<string, unknown>, synthesis: boolean, beforeDispatch: BeforeHelpDispatch) {
    return this.invoke(synthesis ? "CountSynthesis" : "CountRoute", operationalCountBody(payload), 15_000, beforeDispatch);
  }

  operational(payload: Record<string, unknown>, synthesis: boolean, timeoutMs: number, beforeDispatch: BeforeHelpDispatch) {
    return this.invoke(synthesis ? "Synthesize" : "Route", payload, timeoutMs, beforeDispatch);
  }

  semantic(payload: Record<string, unknown>, count: boolean, timeoutMs: number, beforeDispatch: BeforeHelpDispatch) {
    if (!localAiHelpEligible(process.env) || process.env.AI_HELP_V3_ENABLED !== "true") {
      return Promise.reject(new HelpDispatchRefused("disabled"));
    }
    return this.invoke(count ? "CountSemantic" : "GenerateSemantic", count ? operationalCountBody(payload) : payload, timeoutMs, beforeDispatch);
  }

  models(profile: HelpModelProfile) {
    return this.invoke("Models", { model: profile.model }, 15_000);
  }

  private invoke(operation: Operation, data: object, timeoutMs: number, beforeDispatch?: BeforeHelpDispatch): Promise<HelpWireResult> {
    if (process.platform !== "win32") return Promise.reject(new HelpTransportError("unavailable"));
    return new Promise((resolve, reject) => {
      const flags = ["-NoLogo", "-NoProfile", "-NonInteractive", "-File", this.script,
        "-Operation", operation, "-TimeoutSeconds", String(Math.ceil(timeoutMs / 1_000))];
      if (beforeDispatch) flags.push("-GuardedDispatch");
      const child = spawn("pwsh.exe", flags, { windowsHide: true, stdio: ["pipe", "pipe", "pipe"], shell: false });
      let output = "";
      let waiting = !!beforeDispatch;
      let sent = !beforeDispatch;
      let closed = false;
      const fail = (error: unknown) => {
        if (closed) return;
        closed = true;
        clearTimeout(deadline);
        reject(error);
        child.kill();
      };
      const deadline = setTimeout(() => fail(new HelpTransportError("timeout")), timeoutMs + (operation.endsWith("Semantic") ? 0 : 4_000));
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (part: string) => {
        if (closed) return;
        if (output.length + part.length > 64_000) {
          fail(new HelpTransportError("unavailable"));
          return;
        }
        output += part;
        const lineBreak = output.indexOf("\n");
        if (!waiting || lineBreak < 0) return;
        waiting = false;
        if (output.slice(0, lineBreak).trimEnd() !== "AI_HELP_READY") {
          fail(new HelpTransportError("unavailable"));
          return;
        }
        output = output.slice(lineBreak + 1);
        void beforeDispatch!().then(() => {
          if (closed) return;
          sent = true;
          child.stdin.end("DISPATCH\n", "utf8");
        }, fail);
      });
      child.stderr.resume();
      child.on("error", () => fail(new HelpTransportError("unavailable")));
      child.stdin.on("error", () => fail(new HelpTransportError("unavailable")));
      child.on("close", exit => {
        if (closed) return;
        closed = true;
        clearTimeout(deadline);
        try {
          if (!sent) throw new HelpTransportError("unavailable");
          const value = JSON.parse(output) as { http?: number; body?: unknown; requestReference?: string; timeout?: boolean };
          if (value.timeout) throw new HelpTransportError("timeout");
          if (exit !== 0 || !Number.isInteger(value.http) || value.http! < 100 || value.http! > 599) throw new HelpTransportError("unavailable");
          resolve({ http: value.http!, body: value.body, requestReference: helpRequestReference(value.requestReference) });
        } catch (error) {
          reject(error instanceof HelpTransportError ? error : new HelpTransportError("unavailable"));
        } finally { output = ""; }
      });
      const payload = JSON.stringify(data);
      if (beforeDispatch) child.stdin.write(payload + "\n", "utf8");
      else child.stdin.end(payload, "utf8");
    });
  }
}
