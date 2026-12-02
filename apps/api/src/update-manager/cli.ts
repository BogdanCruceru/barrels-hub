import { Readable } from "node:stream";
import { TextDecoder } from "node:util";
import { evaluate, obj } from "./validator";
import { blockedRelease, evaluateRelease, type ReleaseReport } from "./release-evidence";
import type { ReleaseGitEvidence } from "./release-git-evidence";
import { isReleaseManifest, type ReleaseManifest, type ReleaseMode } from "./release-manifest";
import { renderReleaseReport } from "./release-report";

export const MAX_BYTES = 1024 * 1024;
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
type GitCollector = (manifest: ReleaseManifest, mode: ReleaseMode) => ReleaseGitEvidence;
const releaseFlags = new Set(["--v2", "--markdown", "--historical-replay"]);
function releaseOutput(report: ReleaseReport, markdown: boolean): Result {
  const codes = { CHECKS_PASSED: 0, CHECKS_UNMET: 1, INPUT_INVALID: 2, INTERNAL_ERROR: 3 } as const;
  return { code: codes[report.result], output: markdown ? renderReleaseReport(report) : JSON.stringify(report, null, 2) };
}

/** No file paths are accepted. The stream's producer is outside our trust boundary. */
export async function runCli(args: string[], input: Readable, collect?: GitCollector): Promise<Result> {
  const requestedV2 = args.some(arg => releaseFlags.has(arg));
  const markdown = args.includes("--markdown");
  const mode: ReleaseMode = args.includes("--historical-replay") ? "HISTORICAL_REPLAY" : "CURRENT_RELEASE_PREPARATION";
  let v2 = requestedV2;
  const fail = (reason: string, internal = false): Result => v2 ?
    releaseOutput(blockedRelease([reason], mode, internal ? "INTERNAL_ERROR" : "INPUT_INVALID"), markdown) : error(reason);
  if (new Set(args).size !== args.length || args.some(arg => !releaseFlags.has(arg))) return fail("usage");
  const read = await readBounded(input);
  if ("reason" in read) return fail(read.reason, read.reason === "input_read_failed");
  if (read.length === 0) return fail("empty_input");
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(read.buffer.subarray(0, read.length)));
  } catch { return fail("invalid_json"); }
  const manifestVersion = obj(payload) && obj(payload.manifest) ? payload.manifest.version : undefined;
  if (manifestVersion === 1 && args.length === 1 && markdown) return error("usage");
  v2 = requestedV2 || manifestVersion === 2;
  if (!obj(payload) || Object.keys(payload).length !== 3 ||
      !["registry", "manifest", "evidence"].every(key => Object.hasOwn(payload, key))) return fail("invalid_envelope");
  try {
    if (v2) {
      // Lazy loading keeps the legacy v1 path free of Git and filesystem imports.
      const git = isReleaseManifest(payload.manifest) ?
        (collect ?? (require("./release-git-evidence") as typeof import("./release-git-evidence")).collectReleaseGit)(payload.manifest, mode) :
        undefined;
      const report = evaluateRelease(payload.registry, payload.manifest, payload.evidence, new Date(), { mode, git });
      return releaseOutput(report, markdown);
    }
    const report = evaluate(payload.registry, payload.manifest, payload.evidence);
    return { code: report.errors ? 2 : report.status === "READY" ? 0 : 1, output: JSON.stringify(report, null, 2) };
  } catch { return fail("internal_error", true); }
}
if (require.main === module) {
  void runCli(process.argv.slice(2), process.stdin).then(result => {
    console.log(result.output);
    process.exitCode = result.code;
  });
}
