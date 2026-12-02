import { Readable } from "node:stream";
import { TextDecoder } from "node:util";
import { evaluate, obj } from "./validator";
import { evaluateRelease } from "./release-evidence";
import { renderReleaseReport } from "./release-report";

const MAX_BYTES = 1024 * 1024;
type Result = { code: number; output: string };
function error(reason: string): Result {
  return { code: 2, output: JSON.stringify({ status: "BLOCKED", reason, authorizedToDeploy: false }) };
}
type ReadResult = { buffer: Buffer; length: number } | { reason: string };
/** Pull at most MAX_BYTES + 1 from stdin, independently of upstream chunk boundaries. */
function readBounded(input: Readable): Promise<ReadResult> {
  return new Promise(resolve => {
    const buffer = Buffer.allocUnsafe(MAX_BYTES + 1);
    let length = 0;
    let finished = false;
    const finish = (value: ReadResult, stop: boolean) => {
      if (finished) return;
      finished = true;
      input.removeListener("readable", onReadable);
      input.removeListener("end", onEnd);
      input.removeListener("error", onError);
      input.removeListener("close", onClose);
      if (stop) input.destroy();
      resolve(value);
    };
    const onReadable = () => {
      try {
        let chunk: unknown;
        while ((chunk = input.read(MAX_BYTES + 1 - length)) !== null) {
          if (!(chunk instanceof Uint8Array) || chunk.byteLength === 0 || chunk.byteLength > MAX_BYTES + 1 - length) {
            finish({ reason: "input_read_failed" }, true); return;
          }
          buffer.set(chunk, length);
          length += chunk.byteLength;
          if (length > MAX_BYTES) { finish({ reason: "input_too_large" }, true); return; }
        }
      } catch { finish({ reason: "input_read_failed" }, true); }
    };
    const onEnd = () => finish({ buffer, length }, false);
    const onError = () => finish({ reason: "input_read_failed" }, false);
    const onClose = () => finish({ reason: "input_read_failed" }, false);
    input.on("readable", onReadable);
    input.once("end", onEnd);
    input.once("error", onError);
    input.once("close", onClose);
    onReadable();
  });
}
/** No file paths are accepted. The stream's producer is outside our trust boundary. */
export async function runCli(args: string[], input: Readable): Promise<Result> {
  const markdown = args.length === 1 && args[0] === "--markdown";
  if (args.length !== 0 && !markdown) return error("usage");
  const read = await readBounded(input);
  if ("reason" in read) return error(read.reason);
  if (read.length === 0) return error("empty_input");
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(read.buffer.subarray(0, read.length)));
  } catch { return error("invalid_json"); }
  if (payload === null || typeof payload !== "object" || Array.isArray(payload) ||
      Object.keys(payload).length !== 3 || !["registry", "manifest", "evidence"].every(key => Object.hasOwn(payload, key))) return error("invalid_envelope");
  try {
    const data = payload as Record<string, unknown>;
    if (obj(data.manifest) && data.manifest.version === 2) {
      const report = evaluateRelease(data.registry, data.manifest, data.evidence);
      return { code: report.errors ? 2 : 1, output: markdown ? renderReleaseReport(report) : JSON.stringify(report, null, 2) };
    }
    if (markdown) return error("usage");
    const report = evaluate(data.registry, data.manifest, data.evidence);
    return { code: report.errors ? 2 : report.status === "READY" ? 0 : 1, output: JSON.stringify(report, null, 2) };
  } catch { return error("internal_error"); }
}
if (require.main === module) {
  void runCli(process.argv.slice(2), process.stdin).then(result => {
    console.log(result.output);
    process.exitCode = result.code;
  });
}
