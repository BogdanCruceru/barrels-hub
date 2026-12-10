import { spawn } from "node:child_process";
import { join } from "node:path";
import type { HelpModelProfile, HelpProviderPayload } from "./help-provider";

export type HelpWireResult = { http: number; body: unknown; requestReference?: string };
export interface HelpTransport {
  count(payload: HelpProviderPayload): Promise<HelpWireResult>;
  generate(payload: HelpProviderPayload, timeoutMs: number): Promise<HelpWireResult>;
}

export class HelpTransportError extends Error {
  constructor(readonly code: "timeout" | "unavailable") { super(code); }
}

export interface OperationalTransport {
  countOperational(payload: Record<string, unknown>, synthesis: boolean): Promise<HelpWireResult>;
  operational(payload: Record<string, unknown>, synthesis: boolean, timeoutMs: number): Promise<HelpWireResult>;
}

type Operation = "Count" | "Generate" | "Models" | "CountRoute" | "Route" | "CountSynthesis" | "Synthesize";

export class WindowsHelpTransport implements HelpTransport, OperationalTransport {
  private readonly script = join(__dirname, "../../../../tools/ai-help/Invoke-AiHelpOpenAI.ps1");

  count({ model, input, instructions, text, reasoning }: HelpProviderPayload) {
    return this.invoke("Count", { model, input, instructions, text, reasoning }, 15_000);
  }

  generate(payload: HelpProviderPayload, timeoutMs: number) {
    return this.invoke("Generate", payload, timeoutMs);
  }

  countOperational(payload: Record<string, unknown>, synthesis: boolean) {
    const { model, input, instructions, text, reasoning, tools, tool_choice, parallel_tool_calls } = payload;
    return this.invoke(synthesis ? "CountSynthesis" : "CountRoute",
      { model, input, instructions, text, reasoning, tools, tool_choice, parallel_tool_calls }, 15_000);
  }

  operational(payload: Record<string, unknown>, synthesis: boolean, timeoutMs: number) {
    return this.invoke(synthesis ? "Synthesize" : "Route", payload, timeoutMs);
  }

  models(profile: HelpModelProfile) {
    return this.invoke("Models", { model: profile.model }, 15_000);
  }

  private invoke(operation: Operation, data: object, timeoutMs: number): Promise<HelpWireResult> {
    if (process.platform !== "win32") return Promise.reject(new HelpTransportError("unavailable"));
    return new Promise((resolve, reject) => {
      const child = spawn("pwsh.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-File", this.script,
        "-Operation", operation, "-TimeoutSeconds", String(Math.ceil(timeoutMs / 1_000))], {
        windowsHide: true, stdio: ["pipe", "pipe", "pipe"], shell: false,
      });
      let output = "";
      const deadline = setTimeout(() => {
        reject(new HelpTransportError("timeout"));
        child.kill();
      }, timeoutMs + 4_000);
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (part: string) => {
        if (output.length + part.length <= 64_000) output += part;
        else { reject(new HelpTransportError("unavailable")); child.kill(); }
      });
      child.stderr.resume();
      child.on("error", () => { clearTimeout(deadline); reject(new HelpTransportError("unavailable")); });
      child.stdin.on("error", () => { reject(new HelpTransportError("unavailable")); child.kill(); });
      child.on("close", exit => {
        clearTimeout(deadline);
        try {
          const value = JSON.parse(output) as { http?: number; body?: unknown; requestReference?: string; timeout?: boolean };
          if (value.timeout) throw new HelpTransportError("timeout");
          if (exit !== 0 || !Number.isInteger(value.http) || value.http! < 100 || value.http! > 599) throw new HelpTransportError("unavailable");
          const requestReference = typeof value.requestReference === "string" && /^req_[a-zA-Z0-9]{8,100}$/.test(value.requestReference)
            ? value.requestReference : undefined;
          resolve({ http: value.http!, body: value.body, requestReference });
        } catch (error) {
          reject(error instanceof HelpTransportError ? error : new HelpTransportError("unavailable"));
        } finally { output = ""; }
      });
      child.stdin.end(JSON.stringify(data), "utf8");
    });
  }
}
