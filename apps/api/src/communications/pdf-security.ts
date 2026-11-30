import { execFile } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { Logger, UnprocessableEntityException, ServiceUnavailableException } from "@nestjs/common";

const run = promisify(execFile);
const reasons = {
  structure: "Fișierul nu este un PDF valid sau structura lui necesită reparare.",
  encrypted: "Documentele PDF criptate sau protejate cu parolă nu pot fi atașate.",
  revisions: "Această versiune a documentului PDF conține revizii incrementale neacceptate.",
  form: "Acest tip de formular PDF nu poate fi atașat.",
  action: "Documentul PDF conține o acțiune sau un atașament neacceptat.",
  script: "Documentele PDF cu JavaScript nu pot fi atașate.",
  limit: "Documentul PDF depășește limitele de verificare.",
};
const logger = new Logger("PdfValidation");
function rejected(reason: keyof typeof reasons) {
  logger.warn({ event: "communication_pdf_validation", reason });
  return new UnprocessableEntityException({ error: "pdf_rejected", message: reasons[reason] });
}
function unavailable(reason: string) {
  logger.warn({ event: "communication_pdf_validation", reason });
  return new ServiceUnavailableException("Verificarea PDF este temporar indisponibilă. Reîncearcă.");
}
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
type Dictionary = Record<string, unknown>;
function dictionary(value: unknown): value is Dictionary {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function resolve(value: unknown, objects: Dictionary): unknown {
  if (typeof value !== "string" || !/^\d+ \d+ R$/.test(value)) return value;
  const entry = objects["obj:" + value];
  return dictionary(entry) ? entry.value : undefined;
}
function webLink(action: unknown): boolean {
  if (!dictionary(action) || action["/S"] !== "/URI" ||
      !Object.keys(action).every(key => ["/Type", "/S", "/URI"].includes(key)) ||
      ("/Type" in action && action["/Type"] !== "/Action")) return false;
  const address = action["/URI"];
  if (typeof address !== "string" || !/^u:https?:\/\//i.test(address) ||
      /[\s\\\p{Cc}\p{Cf}]/u.test(address)) return false;
  try {
    const url = new URL(address.slice(2));
    return !!url.hostname && !url.username && !url.password;
  } catch { return false; }
}
// Flat, passive text fields only. Other form features need a separate policy review.
function passiveForm(value: unknown, objects: Dictionary): boolean {
  const form = resolve(value, objects);
  if (!dictionary(form) || !Object.keys(form).every(k => ["/Fields", "/DR", "/DA", "/Q", "/NeedAppearances"].includes(k))) return false;
  const fields = resolve(form["/Fields"], objects);
  return Array.isArray(fields) && fields.every(ref => {
    const field = resolve(ref, objects);
    if (!dictionary(field) || field["/FT"] !== "/Tx" || field["/Subtype"] !== "/Widget") return false;
    const flags = field["/Ff"] ?? 0;
    // Permit only ReadOnly, Required, NoExport and Multiline.
    return Number.isSafeInteger(flags) && typeof flags === "number" && flags >= 0 && flags <= 4103 &&
      (flags & ~4103) === 0 && Object.keys(field).every(k =>
        ["/Type", "/Subtype", "/FT", "/T", "/TU", "/V", "/DV", "/Rect", "/P", "/F", "/Ff",
         "/DA", "/Q", "/MaxLen", "/AP", "/MK", "/BS", "/Border"].includes(k));
  });
}
function blockedReason(name: string): keyof typeof reasons {
  if (name === "/Encrypt") return "encrypted";
  if (name === "/Prev") return "revisions";
  if (name === "/JavaScript" || name === "/JS") return "script";
  if (name === "/AcroForm" || name === "/XFA") return "form";
  return "action";
}
// /Prev is also the backward sibling link in a document outline. Cross-check
// the relationship so a trailer offset or an unrelated dictionary stays blocked.
function outlinePrevious(item: Dictionary, previous: unknown, objects: Dictionary) {
  const sibling = resolve(previous, objects);
  return typeof item["/Title"] === "string" && typeof item["/Parent"] === "string" &&
    typeof previous === "string" && sibling !== item && dictionary(sibling) &&
    typeof sibling["/Title"] === "string" && sibling["/Parent"] === item["/Parent"] &&
    resolve(sibling["/Next"], objects) === item;
}
function checkDictionaries(value: Dictionary) {
  const linkedActions = new Set<string>();
  const indirectActions = new Set<string>();
  for (const [key, object] of Object.entries(value)) {
    if (key.startsWith("obj:") && dictionary(object) && webLink(object.value))
      indirectActions.add(key.slice(4));
  }
  const trailer = value.trailer;
  const catalog = dictionary(trailer) && dictionary(trailer.value) ? resolve(trailer.value["/Root"], value) : null;
  const pending: unknown[] = [value];
  while (pending.length) {
    const item = pending.pop();
    if (typeof item === "string" && blocked.has(item)) throw rejected(blockedReason(item));
    if (typeof item === "string" && indirectActions.has(item)) throw rejected("action");
    if (!item || typeof item !== "object") continue;
    const stream = (item as { stream?: { dict?: Record<string, unknown> } }).stream;
    if (stream?.dict && "/F" in stream.dict) throw rejected("action");
    for (const [key, child] of Object.entries(item)) {
      // qpdf stores indirect objects independently. Match an exact web action to
      // its link annotation even when the action precedes the annotation in the file.
      if (item === value && key.startsWith("obj:") && indirectActions.has(key.slice(4))) continue;
      if (key === "/Prev" && dictionary(item) && outlinePrevious(item, child, value)) continue;
      if (key === "/A" && dictionary(item) && item["/Subtype"] === "/Link") {
        if (typeof child === "string" && indirectActions.has(child)) {
          linkedActions.add(child);
          continue;
        }
        if (webLink(child)) continue;
      }
      if (key === "/AcroForm" && item === catalog && dictionary(item) && item["/Type"] === "/Catalog" && passiveForm(child, value)) {
        pending.push(child);
        continue;
      }
      if (blocked.has(key)) {
        const action = (key === "/A" || key === "/OpenAction") && resolve(child, value);
        if (dictionary(action) && (action["/S"] === "/JavaScript" || "/JS" in action)) throw rejected("script");
        throw rejected(blockedReason(key));
      }
      pending.push(child);
    }
  }
  if (indirectActions.size !== linkedActions.size) throw rejected("action");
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
  if (data.length > 10485760) throw rejected("limit");
  if (
    !/^%PDF-(1\.[0-7]|2\.0)[\r\n]/u.test(data.subarray(0, 16).toString("latin1")) ||
    !/%%EOF[\x00\t\n\f\r ]*$/u.test(data.subarray(-1024).toString("latin1"))
  )
    throw rejected("structure");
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
        const failure = error as { code?: unknown; signal?: string; killed?: boolean; stderr?: string };
        if (failure.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" || failure.signal === "SIGXCPU")
          throw rejected("limit");
        if (failure.killed || failure.signal === "SIGKILL") throw unavailable("timeout_or_resource");
        if (failure.code === 2 && /invalid password/i.test(failure.stderr ?? "")) throw rejected("encrypted");
        if (failure.code === 2 && /bad_alloc|out of memory|cannot allocate memory/i.test(failure.stderr ?? "")) throw rejected("limit");
        if (failure.code === 2 || failure.code === 3) throw rejected("structure");
        throw unavailable("parser_error");
      }
    };
    await inspect(["--check"]);
    const json = await inspect(["--json=2", "--json-key=qpdf", "--json-stream-data=none"]);
    let structure;
    try { structure = JSON.parse(json); } catch { throw unavailable("parser_output"); }
    if (!Array.isArray(structure?.qpdf) || structure.qpdf.length !== 2 || !dictionary(structure.qpdf[1]))
      throw unavailable("parser_output");
    checkDictionaries(structure.qpdf[1]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
