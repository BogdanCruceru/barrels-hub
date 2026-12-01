import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { validatePdf } from "./pdf-security";

function document(objects: string[], padding = 0) {
  let text = "%PDF-1.4\n" + (padding ? "%" + " ".repeat(padding) + "\n" : "");
  const offsets = ["0000000000 65535 f "];
  for (const [i, item] of objects.entries()) {
    offsets.push(String(text.length).padStart(10, "0") + " 00000 n ");
    text += (i + 1) + " 0 obj\n" + item + "\nendobj\n";
  }
  const xref = text.length;
  return Buffer.from(text + "xref\n0 " + offsets.length + "\n" + offsets.join("\n") +
    "\ntrailer\n<< /Size " + offsets.length + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n", "ascii");
}
const pages = "<< /Type /Pages /Kids [3 0 R] /Count 1 >>";
const catalog = (extra = "") => "<< /Type /Catalog /Pages 2 0 R " + extra + " >>";
const page = (extra = "") => "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << >> " + extra + " >>";
const uri = "<< /Type /Action /S /URI /URI (https://example.org/help) >>";
function link(action: string, extra: string[] = []) {
  return document([catalog(), pages, page("/Annots [4 0 R]"),
    "<< /Type /Annot /Subtype /Link /Rect [10 10 20 20] /A " + action + " >>", ...extra]);
}
function form(extra = "") {
  return document([catalog("/AcroForm 4 0 R"), pages, page("/Annots [5 0 R]"),
    "<< /Fields [5 0 R] /NeedAppearances true " + extra + " >>",
    "<< /Type /Annot /Subtype /Widget /FT /Tx /T (sample) /Rect [10 10 60 40] /P 3 0 R >>"]);
}
function outline(previous = "5 0 R") {
  return document([catalog("/Outlines 4 0 R"), pages, page(),
    "<< /Type /Outlines /First 5 0 R /Last 6 0 R /Count 2 >>",
    "<< /Title (A) /Parent 4 0 R /Next 6 0 R /Dest [3 0 R /Fit] >>",
    "<< /Title (B) /Parent 4 0 R /Prev " + previous + " /Dest [3 0 R /Fit] >>"]);
}
function incremental() {
  const first = document([catalog(), pages, page()]).toString("ascii");
  const oldXref = /startxref\n(\d+)/.exec(first)![1];
  const update = "1 0 obj\n" + catalog() + "\nendobj\n";
  return Buffer.from(first + update + "xref\n1 1\n" + String(first.length).padStart(10, "0") +
    " 00000 n \ntrailer\n<< /Size 4 /Root 1 0 R /Prev " + oldXref + " >>\nstartxref\n" +
    (first.length + update.length) + "\n%%EOF\n", "ascii");
}

// Run in the Linux API image with the packaged qpdf, exactly as finish() invokes it.
describe.skipIf(process.platform !== "linux")("communication PDF security", () => {
  it.each([
    ["ordinary", document([catalog(), pages, page()])],
    ["874 KiB ordinary", document([catalog(), pages, page()], 894560)],
    ["inline HTTPS link", link(uri)],
    ["indirect HTTPS link", link("5 0 R", [uri])],
    ["passive text form", form()],
    ["outline sibling references", outline()],
  ])("accepts %s without changing any bytes", async (_label, original) => {
    const bytes = Buffer.from(original);
    await validatePdf(bytes);
    expect(bytes.equals(Buffer.from(original))).toBe(true);
  });
  it.each([
    ["invalid header", Buffer.from("synthetic"), /valid|structur/i],
    ["broken structure", Buffer.from("%PDF-1.4\ntrailer\n%%EOF"), /structur/i],
    ["automatic action", document([catalog("/OpenAction [3 0 R /Fit]"), pages, page()]), /acțiune/i],
    ["non-web link", link("<< /S /URI /URI (file:///example) >>"), /acțiune/i],
    ["chained action", link(uri.replace(" >>", " /Next << >> >>")), /acțiune/i],
    ["unassociated URI action", document([catalog(), pages, page(), uri]), /acțiune/i],
    ["URI action reused outside the annotation", document([catalog("/Metadata 5 0 R"), pages,
      page("/Annots [4 0 R]"), "<< /Type /Annot /Subtype /Link /Rect [0 0 10 10] /A 5 0 R >>", uri]), /acțiune|structur/i],
    ["script action with empty body", link("<< /S /JavaScript /JS () >>"), /acțiune|JavaScript/i],
    ["non-passive form", form("/XFA []"), /formular/i],
    ["incremental trailer", incremental(), /revizii/i],
    ["unrelated previous reference", outline("2 0 R"), /revizii|structur/i],
  ])("rejects %s", async (_label, bytes, reason) => {
    await expect(validatePdf(bytes as Buffer)).rejects.toMatchObject({
      response: {error: "pdf_rejected", message: expect.stringMatching(reason as RegExp)},
    });
  });
  it("recognizes password protection", async () => {
    const dir = await mkdtemp(join(tmpdir(), "pdf-fixture-"));
    try {
      const input = join(dir, "plain.pdf"), output = join(dir, "encrypted.pdf");
      await writeFile(input, document([catalog(), pages, page()]));
      execFileSync("qpdf", ["--encrypt", "fixture", "fixture-owner", "256", "--", input, output]);
      await expect(validatePdf(await readFile(output))).rejects.toMatchObject({
        response: {error: "pdf_rejected", message: expect.stringMatching(/criptate/)},
      });
    } finally { await rm(dir, {recursive: true, force: true}); }
  });
  it("reports the file size limit as definitive", async () => {
    await expect(validatePdf(Buffer.alloc(10 * 1024 * 1024 + 1))).rejects.toMatchObject({
      status: 422, response: {error: "pdf_rejected", message: expect.stringMatching(/limitele/)},
    });
  });
  it("reports missing parser availability as temporary", async () => {
    vi.stubEnv("PATH", "/nonexistent-pdf-fixture-directory");
    try {
      await expect(validatePdf(document([catalog(), pages, page()]))).rejects.toMatchObject({status: 503});
    } finally { vi.unstubAllEnvs(); }
  });
});
