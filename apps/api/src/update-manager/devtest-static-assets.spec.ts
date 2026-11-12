import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { crc32 } from "node:zlib";
import { isSafeStaticIcon, staticIconInventory, verifyStaticIconBlob } from "./devtest-static-assets";

const root = resolve(process.cwd(), "../web/public");
const path = "apps/web/public/pwa-192x192.png";
const png = () => readFileSync(resolve(root, "pwa-192x192.png"));
const hash = (bytes: Buffer) => createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
const file = (bytes: Buffer) => ({ path, name: "pwa-192x192.png", dimension: 192, blob: hash(bytes) });
const blob = (bytes: Buffer) => ({ sha: hash(bytes), size: bytes.length, encoding: "base64", content: bytes.toString("base64") });
const chunk = (name: string, data: Buffer) => {
  const type = Buffer.from(name, "ascii"), length = Buffer.alloc(4), crc = Buffer.alloc(4);
  length.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(Buffer.concat([type, data])));
  return Buffer.concat([length, type, data, crc]);
};
const chunks = (bytes: Buffer) => {
  const result: { name: string; data: Buffer }[] = [];
  for (let offset=8; offset<bytes.length;) { const size=bytes.readUInt32BE(offset); result.push({name:bytes.toString("ascii",offset+4,offset+8),data:bytes.subarray(offset+8,offset+8+size)}); offset+=size+12; }
  return result;
};
const encode = (items: { name: string; data: Buffer }[]) => Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), ...items.map(item => chunk(item.name, item.data))]);

describe("bounded DevTest static icon evidence", () => {
  it("recognizes the actual four approved PNG icon shapes", () => {
    for (const name of ["pwa-192x192.png", "pwa-512x512.png", "pwa-maskable-192x192.png", "pwa-maskable-512x512.png"]) {
      const bytes = readFileSync(resolve(root, name));
      expect(isSafeStaticIcon(bytes, name.includes("192") ? 192 : 512)).toBe(true);
    }
  });
  it("accepts only existing fixed icon paths, modified once, with complete blob identities", () => {
    const valid = { filename: path, status: "modified", sha: hash(png()) };
    expect(staticIconInventory({ files: [valid] })).toEqual([{ path, name: "pwa-192x192.png", dimension: 192, blob: valid.sha }]);
    for (const entry of [
      { ...valid, status: "added" }, { ...valid, status: "removed" }, { ...valid, status: "renamed" },
      { ...valid, filename: "apps/web/src/App.tsx" }, { ...valid, filename: "apps/web/public/icon.svg" },
      { ...valid, filename: "apps/web/public/barrels-logo-white.png" },
      { ...valid, filename: "apps/web/public/branding/report-track/report-track-192x192.png" },
    ]) expect(staticIconInventory({ files: [entry] })).toBeNull();
    expect(staticIconInventory({ files: [] })).toBeNull();
    expect(staticIconInventory({ files: [valid, valid] })).toBeNull();
    expect(staticIconInventory({ files: [valid, { ...valid, filename: "apps/web/src/styles.css" }] })).toBeNull();
    expect(staticIconInventory({ files: [{...valid,sha:'bad'}] })).toBeUndefined();
  });
  it("checks the exact Git blob and rejects malformed or inconsistent encodings", () => {
    const bytes = png(), candidate = file(bytes), raw = blob(bytes);
    expect(verifyStaticIconBlob({ ...raw, content: raw.content.replace(/.{60}/g, "$&\n") }, candidate)).toBe('VERIFIED');
    for (const change of [{ sha: "a".repeat(40) }, { size: raw.size + 1 }, { encoding: "utf8" }, { content: raw.content + "#" }, { content: raw.content.slice(0, -4) }]) expect(verifyStaticIconBlob({ ...raw, ...change }, candidate)).toBe('UNKNOWN');
    const altered = Buffer.from(bytes); altered[100] = altered[100]! ^ 1;
    expect(verifyStaticIconBlob(blob(altered), candidate)).toBe('UNKNOWN');
    expect(verifyStaticIconBlob(blob(altered), file(altered))).toBe('INVALID_PNG');
  });
  it("rejects wrong dimensions, malformed images, trailing data and polyglots", () => {
    const bytes = png(), changed = Buffer.from(bytes); changed[100] = changed[100]! ^ 1;
    expect(isSafeStaticIcon(bytes, 512)).toBe(false);
    expect(isSafeStaticIcon(changed, 192)).toBe(false);
    expect(isSafeStaticIcon(bytes.subarray(0, bytes.length - 1), 192)).toBe(false);
    expect(isSafeStaticIcon(Buffer.concat([bytes, Buffer.from("<script>bad</script>")]), 192)).toBe(false);
    expect(isSafeStaticIcon(Buffer.from("<svg onload='bad'/>") as Buffer, 192)).toBe(false);
    expect(isSafeStaticIcon(Buffer.alloc(1024 * 1024 + 1), 192)).toBe(false);
  });
  it("rejects valid-CRC animation, text and extra bytes in the compressed stream", () => {
    const original=chunks(png()), idat=original.findIndex(item=>item.name==='IDAT');
    expect(idat).toBeGreaterThan(0);
    for(const extra of [{name:'tEXt',data:Buffer.from('comment\0text')},{name:'acTL',data:Buffer.alloc(8)}]) {
      const altered=[...original.slice(0,idat),extra,...original.slice(idat)];expect(isSafeStaticIcon(encode(altered),192)).toBe(false);
    }
    const trailing=original.map((item,index)=>index===idat?{...item,data:Buffer.concat([item.data,Buffer.from('trailing')])}:item);
    expect(isSafeStaticIcon(encode(trailing),192)).toBe(false);
  });
});
