export function document(objects: string[], padding = 0) {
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
export const pages = "<< /Type /Pages /Kids [3 0 R] /Count 1 >>";
export const catalog = (extra = "") => "<< /Type /Catalog /Pages 2 0 R " + extra + " >>";
export const page = (extra = "") => "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << >> " + extra + " >>";
