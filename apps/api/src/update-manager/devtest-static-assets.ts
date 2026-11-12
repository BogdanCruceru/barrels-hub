import { createHash } from "node:crypto";
import { inflateSync } from "node:zlib";

// Only existing, fixed-purpose Barrels PWA icons are in this policy. In
// particular, arbitrary public files, SVG and customer branding are not.
const icons: Readonly<Record<string, number>> = Object.freeze({
  "apps/web/public/pwa-192x192.png": 192,
  "apps/web/public/pwa-512x512.png": 512,
  "apps/web/public/pwa-maskable-192x192.png": 192,
  "apps/web/public/pwa-maskable-512x512.png": 512,
});
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const gitSha = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{40}$/.test(v);
export type StaticIconFile = Readonly<{ path: string; name: string; blob: string; dimension: number }>;
export type StaticIconResult = Readonly<{ status: "VERIFIED" | "NOT_STATIC" | "UNKNOWN"; reason: "VERIFIED_PNG_ICONS" | "UNSUPPORTED_CHANGE" | "INVALID_PNG" | "ASSET_PROOF_UNAVAILABLE" }>;
export const notStatic: StaticIconResult = Object.freeze({ status: "NOT_STATIC", reason: "UNSUPPORTED_CHANGE" });
export const unknownStatic: StaticIconResult = Object.freeze({ status: "UNKNOWN", reason: "ASSET_PROOF_UNAVAILABLE" });
export const invalidStatic: StaticIconResult = Object.freeze({ status: "NOT_STATIC", reason: "INVALID_PNG" });
export const verifiedStatic: StaticIconResult = Object.freeze({ status: "VERIFIED", reason: "VERIFIED_PNG_ICONS" });

/** The caller must first validate the complete, authenticated comparison. */
export function staticIconInventory(comparison: unknown): StaticIconFile[] | null | undefined {
  if (!object(comparison) || !Array.isArray(comparison.files) || !comparison.files.length || comparison.files.length > Object.keys(icons).length) return null;
  const result: StaticIconFile[] = [], seen = new Set<string>();
  for (const file of comparison.files) {
    if (!object(file) || typeof file.filename !== "string" || !Object.hasOwn(icons, file.filename) || file.status !== "modified" || seen.has(file.filename)) return null;
    if (!gitSha(file.sha)) return undefined;
    seen.add(file.filename);
    result.push(Object.freeze({ path: file.filename, name: file.filename.slice("apps/web/public/".length), blob: file.sha, dimension: icons[file.filename]! }));
  }
  return result;
}

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Strict PNG subset: bounded 8-bit RGB/RGBA pixels, no animation, text,
 * scripts, embedded profiles, unknown chunks, or trailing data. */
export function isSafeStaticIcon(bytes: Buffer, dimension: number): boolean {
  if (!Buffer.isBuffer(bytes) || bytes.length > 1024 * 1024 || bytes.length < 45 || !bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) || ![192,512].includes(dimension)) return false;
  let offset = 8, header = false, pixels = false, ended = false, finishedPixels = false, channels = 0;
  const seen = new Set<string>(), imageData: Buffer[] = [];
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset), end = offset + 12 + length;
    if (end > bytes.length || end < offset) return false;
    const type = bytes.toString("ascii", offset + 4, offset + 8), data = bytes.subarray(offset + 8, offset + 8 + length);
    if (crc32(bytes.subarray(offset + 4, offset + 8 + length)) !== bytes.readUInt32BE(offset + 8 + length)) return false;
    if (!header) {
      if (type !== "IHDR" || length !== 13 || data.readUInt32BE(0) !== dimension || data.readUInt32BE(4) !== dimension || data[8] !== 8 || ![2,6].includes(data[9]!) || data[10] !== 0 || data[11] !== 0 || data[12] !== 0) return false;
      channels = data[9] === 6 ? 4 : 3; header = true;
    } else if (type === "IDAT") {
      if (finishedPixels || !length) return false;
      pixels = true; imageData.push(data);
    } else if (type === "IEND") {
      if (!pixels || length !== 0 || end !== bytes.length) return false;
      ended = true; break;
    } else {
      if (pixels) finishedPixels = true;
      if (pixels || seen.has(type) || !["sRGB", "gAMA", "pHYs"].includes(type)) return false;
      if (type === "sRGB" && (length !== 1 || data[0]! > 3) || type === "gAMA" && (length !== 4 || data.readUInt32BE(0) === 0) || type === "pHYs" && (length !== 9 || data[8]! > 1)) return false;
      seen.add(type);
    }
    offset = end;
  }
  if (!ended) return false;
  try {
    const compressed = Buffer.concat(imageData), expected = dimension * (1 + dimension * channels);
    // Node returns { buffer, engine } with info:true; its declaration still
    // describes only the default Buffer return shape.
    const decoded = inflateSync(compressed, { maxOutputLength: expected + 1, info: true }) as unknown as { buffer: Buffer; engine: { bytesWritten: number } };
    if (decoded.buffer.length !== expected || decoded.engine.bytesWritten !== compressed.length) return false;
    for (let row = 0; row < dimension; row++) if (decoded.buffer[row * (1 + dimension * channels)]! > 4) return false;
    return true;
  } catch { return false; }
}

/** Git blob hash, encoding and size are all checked before content inspection. */
export function verifyStaticIconBlob(raw: unknown, file: StaticIconFile): "VERIFIED" | "INVALID_PNG" | "UNKNOWN" {
  if (!object(raw) || raw.sha !== file.blob || raw.encoding !== "base64" || typeof raw.content !== "string" || !Number.isSafeInteger(raw.size) || (raw.size as number) < 1) return "UNKNOWN";
  if ((raw.size as number) > 1024 * 1024) return "INVALID_PNG";
  const encoded = raw.content.replace(/[\r\n]/g, "");
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) return "UNKNOWN";
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length !== raw.size || bytes.toString("base64") !== encoded) return "UNKNOWN";
  const actual = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
  if (actual !== file.blob) return "UNKNOWN";
  return isSafeStaticIcon(bytes, file.dimension) ? "VERIFIED" : "INVALID_PNG";
}
