import { StringDecoder } from "node:string_decoder";
import type { ReadStream, WriteStream } from "node:tty";
import { BootstrapError } from "../database/first-administrator-guard";

/** All fields are non-echoing: a pasted credential cannot leak through another prompt. */
export class BootstrapTerminal {
  private readonly wasRaw: boolean;
  private readonly wasPaused: boolean;
  private readonly decoder = new StringDecoder("utf8");
  private buffer: string[] = [];
  private pending?: { resolve(value: string): void; reject(error: BootstrapError): void };
  private failure?: BootstrapError;
  private closed = false;

  constructor(
    private readonly input: ReadStream,
    private readonly output: WriteStream,
  ) {
    if (input.isTTY !== true || output.isTTY !== true || typeof input.setRawMode !== "function") {
      throw new BootstrapError("first_admin_interactive_tty_required");
    }
    this.wasRaw = input.isRaw;
    this.wasPaused = input.isPaused();
    input.on("data", this.onData);
    input.on("error", this.onError);
    input.on("end", this.onEnd);
    output.on("error", this.onError);
    try {
      input.setRawMode(true);
      input.resume();
    } catch {
      this.closeQuietly();
      throw new BootstrapError("first_admin_terminal_failed");
    }
  }

  read(label: string): Promise<string> {
    if (this.failure) return Promise.reject(this.failure);
    if (this.closed || this.pending)
      return Promise.reject(new BootstrapError("first_admin_terminal_failed"));
    return new Promise((resolve, reject) => {
      this.pending = { resolve, reject };
      try {
        this.output.write(label);
      } catch {
        this.fail("first_admin_terminal_failed");
        this.closeQuietly();
      }
    });
  }

  private fail(
    code: "first_admin_cancelled" | "first_admin_terminal_failed" | "first_admin_input_invalid",
  ): void {
    this.failure = new BootstrapError(code);
    this.pending?.reject(this.failure);
    this.pending = undefined;
    this.buffer.fill("");
    this.buffer = [];
  }
  private closeQuietly(): void {
    try {
      this.close();
    } catch {
      this.failure = new BootstrapError("first_admin_terminal_failed");
    }
  }
  private readonly onError = () => {
    this.fail("first_admin_terminal_failed");
    this.closeQuietly();
  };
  private readonly onEnd = () => {
    this.fail("first_admin_cancelled");
    this.closeQuietly();
  };
  private readonly onData = (chunk: Buffer | string) => {
    for (const character of typeof chunk === "string" ? chunk : this.decoder.write(chunk)) {
      if (character === "\u0003" || character === "\u0004") {
        this.fail("first_admin_cancelled");
        this.closeQuietly();
        return;
      }
      // Discard unsolicited/pasted-ahead input; each prompt must be answered separately.
      if (!this.pending) continue;
      if (character === "\r" || character === "\n") {
        const pending = this.pending;
        this.pending = undefined;
        const value = this.buffer.join("");
        this.buffer.fill("");
        this.buffer = [];
        try {
          this.output.write("\n");
          pending.resolve(value);
        } catch {
          pending.reject(new BootstrapError("first_admin_terminal_failed"));
          this.closeQuietly();
        }
      } else if (character === "\b" || character === "\u007f") this.buffer.pop();
      else if (character < " " || this.buffer.length >= 256) {
        this.fail("first_admin_input_invalid");
        this.closeQuietly();
        return;
      } else this.buffer.push(character);
    }
  };

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.pending?.reject(new BootstrapError("first_admin_cancelled"));
    this.pending = undefined;
    this.buffer.fill("");
    this.buffer = [];
    try {
      this.input.setRawMode(this.wasRaw);
    } catch {
      throw new BootstrapError("first_admin_terminal_failed");
    } finally {
      this.input.off("data", this.onData);
      this.input.off("error", this.onError);
      this.input.off("end", this.onEnd);
      this.output.off("error", this.onError);
      if (this.wasPaused) this.input.pause();
    }
  }
}
