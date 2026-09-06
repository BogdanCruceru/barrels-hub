import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  buildRequestWorkbook,
  REQUEST_REPORT_HEADERS,
  RequestReportingXlsxService,
  requestReportCells,
} from "./request-reporting-xlsx.service";
import { requestRow } from "./request-reporting.test-fixture";

// Inspect actual generated ZIP entries, not just the XLSX writer input.
export function zipText(buffer: Buffer, name: string): string {
  for (let i = 0; i < buffer.length - 46; i += 1) {
    if (buffer.readUInt32LE(i) !== 0x02014b50) continue;
    const size = buffer.readUInt32LE(i + 20);
    const length = buffer.readUInt16LE(i + 28);
    if (buffer.subarray(i + 46, i + 46 + length).toString() !== name) continue;
    const offset = buffer.readUInt32LE(i + 42);
    const start = offset + 30 + buffer.readUInt16LE(offset + 26) + buffer.readUInt16LE(offset + 28);
    const bytes = buffer.subarray(start, start + size);
    return (buffer.readUInt16LE(i + 10) === 8 ? inflateRawSync(bytes) : bytes).toString();
  }
  throw new Error(`Missing ZIP entry ${name}`);
}
const metadata = {
  generatedAt: "2026-03-29T10:00:00.000Z",
  rowCount: 1,
  labels: [["Tip", "ALL"]] as Array<[string, string]>,
};
describe("Request XLSX", () => {
  it("writes the entire allowed 10000-row workbook without truncation", async () => {
    const rows = Array.from({ length: 10000 }, (_, index) =>
      requestRow({ code: `CAP-${index + 1}` }),
    );
    const file = await new RequestReportingXlsxService().generate(rows, {
      ...metadata,
      rowCount: 10000,
    });
    const xml = zipText(file.buffer, "xl/worksheets/sheet1.xml");
    expect(xml.match(/<row /g)).toHaveLength(10001);
    expect(zipText(file.buffer, "xl/sharedStrings.xml")).toContain("CAP-10000");
  }, 30000);
  it("has exactly 34 required columns, blank nonapplicable fields and no fake decision date", () => {
    const r = requestRow({ type: "APPROVAL_REQUEST", status: "APPROVED", decision: "APPROVED" });
    const cells = requestReportCells(r);
    expect(REQUEST_REPORT_HEADERS).toHaveLength(34);
    expect(cells).toHaveLength(34);
    expect(REQUEST_REPORT_HEADERS.slice(0, 9)).toEqual([
      "Cod cerere",
      "Tip",
      "Status cerere",
      "Locație",
      "Titlu",
      "Descriere",
      "Raportat de",
      "Creat la",
      "Actualizat la",
    ]);
    expect(cells.slice(9, 15)).toEqual(Array(6).fill(""));
    expect(cells[15]).toBe("Nu");
    expect(cells.slice(22, 25)).toEqual(["", "", ""]);
    expect(cells[7]).toBe("2026-03-29 13:00:00");
    expect(cells[29]).toBe("");
    expect(cells[30]).toBe("");
  });
  it("only applicable missing Task divisions use Neatribuită; all user text sanitized", () => {
    const row = requestRow({
      assignedTaskId: "task",
      title: "=SUM(1,1)",
      description: "\u0000@formula",
      reporterName: "+Reporter",
    });
    const sheets = buildRequestWorkbook([row], metadata);
    expect(sheets[0]?.data[1]?.[10]?.value).toBe("Neatribuită");
    expect(sheets[0]?.data[1]?.[19]?.value).toBe("");
    expect(sheets[0]?.data[1]?.[4]?.value).toBe("'=SUM(1,1)");
    expect(sheets[0]?.data[1]?.[5]?.value).toBe("'@formula");
    expect(sheets[0]?.data[1]?.[6]?.value).toBe("'+Reporter");
  });
  it("generates real ZIP with Cereri/Filtre only, diacritics, normalized filter note and safe string cells", async () => {
    const file = await new RequestReportingXlsxService().generate(
      [requestRow({ title: "=Întreținere" })],
      metadata,
    );
    expect(file.buffer.subarray(0, 4)).toEqual(Buffer.from([80, 75, 3, 4]));
    const workbook = zipText(file.buffer, "xl/workbook.xml");
    expect(workbook).toContain('name="Cereri"');
    expect(workbook).toContain('name="Filtre"');
    expect(workbook.match(/<sheet /g)).toHaveLength(2);
    const xml = zipText(file.buffer, "xl/worksheets/sheet1.xml");
    const strings = zipText(file.buffer, "xl/sharedStrings.xml");
    expect(xml).not.toContain("<f>");
    expect(strings).toContain("Întreținere");
    expect(strings).toContain("Divizie fulfillment");
    expect(strings).toContain("2026-03-29 13:00:00");
    expect(strings).toContain("datele istorice persistate explicit");
    expect(zipText(file.buffer, "xl/worksheets/sheet2.xml")).toContain("<sheetData>");
    expect(file.filename).toBe("barrel-hub-requests-20260329-130000.xlsx");
  });
});
