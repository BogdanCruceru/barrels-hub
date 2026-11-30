import { execFile } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { UnprocessableEntityException, ServiceUnavailableException } from "@nestjs/common";

const run = promisify(execFile);
const rejected = () =>
  new UnprocessableEntityException("Documentul PDF nu a trecut verificarea de securitate.");
const blocked = new Set([
  "/Encrypt",
  "/Prev",
  "/JavaScript",
  "/JS",
  "/A",
  "/AA",
  "/OpenAction",
  "/Launch",
  "/EmbeddedFiles",
  "/EmbeddedFile",
  "/EF",
  "/Filespec",
  "/RichMedia",
  "/RichMediaContent",
  "/Movie",
  "/Sound",
  "/3D",
  "/XFA",
  "/AcroForm",
  "/GoToR",
  "/GoToE",
  "/URI",
  "/SubmitForm",
  "/ImportData",
  "/Rendition",
  "/FileAttachment",
  "/Collection",
  "/PostScript",
  "/PS",
  "/FDecodeParms",
  "/FFilter",
]);
function checkDictionaries(value: unknown) {
  const pending: unknown[] = [value];
  while (pending.length) {
    const item = pending.pop();
    if (typeof item === "string" && blocked.has(item)) throw rejected();
    if (!item || typeof item !== "object") continue;
    const stream = (item as { stream?: { dict?: Record<string, unknown> } }).stream;
    if (stream?.dict && "/F" in stream.dict) throw rejected();
    for (const [key, child] of Object.entries(item)) {
      if (blocked.has(key)) throw rejected();
      pending.push(child);
    }
  }
}
export function safeFilename(input: string, kind: "PDF" | "PHOTO") {
  const name = (input.split(/[\\/]/u).pop() ?? "")
    .normalize("NFC")
    .replace(/[\p{Cc}\p{Cf}<>"|:*?]/gu, "")
    .trim()
    .replace(/^[. ]+|[. ]+$/gu, "");
  if (kind === "PDF")
    return (
      (name
        .replace(/\.pdf$/iu, "")
        .slice(0, 144)
        .trim() || "Document") + ".pdf"
    );
  return name.slice(0, 150) || "Fotografie";
}
export async function validatePdf(input: Uint8Array) {
  const data = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  if (
    data.length > 10485760 ||
    !/^%PDF-(1\.[0-7]|2\.0)[\r\n]/u.test(data.subarray(0, 16).toString("latin1")) ||
    !/%%EOF[\x00\t\n\f\r ]*$/u.test(data.subarray(-1024).toString("latin1"))
  )
    throw rejected();
  if (process.platform !== "linux")
    throw new ServiceUnavailableException("Validarea PDF necesită runtime-ul Linux al API-ului.");
  const dir = await mkdtemp(join(tmpdir(), "communication-pdf-"));
  try {
    const file = join(dir, "document.pdf");
    await writeFile(file, data, { flag: "wx", mode: 0o600 });
    // Constant shell program. Arguments are positional. qpdf reads the private file and never rewrites it.
    const inspect = async (args: string[]) => {
      try {
        return (
          await run(
            "/bin/sh",
            [
              "-c",
              'ulimit -v 262144 && ulimit -t 6 && exec qpdf "$@"',
              "qpdf",
              "--suppress-recovery",
              ...args,
              file,
            ],
            { timeout: 8000, killSignal: "SIGKILL", maxBuffer: 4 * 1024 * 1024, encoding: "utf8" },
          )
        ).stdout;
      } catch (error) {
        if ((error as { code?: unknown }).code === 127)
          throw new ServiceUnavailableException("Parserul PDF lipsește din runtime.");
        throw rejected();
      }
    };
    await inspect(["--check"]);
    const structure = JSON.parse(
      await inspect(["--json=2", "--json-key=qpdf", "--json-stream-data=none"]),
    ) as { qpdf?: unknown[] };
    if (!Array.isArray(structure.qpdf) || structure.qpdf.length !== 2) throw rejected();
    checkDictionaries(structure.qpdf[1]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
