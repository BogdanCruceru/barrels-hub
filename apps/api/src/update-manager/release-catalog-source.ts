import { approvedWebOnlyTarget } from "./approved-read-only-targets";
import { isReleaseManifest, repository, type ReleaseManifest } from "./release-manifest";
import { id, sha, shape, text } from "./validator";

export type CatalogLocation = Readonly<{ repository: string; ref: string; path: string }>;
export const catalogLocation: CatalogLocation = Object.freeze({
  repository, ref: "refs/heads/codex/update-manager-web-catalog", path: "releases/web/development-test.json",
});
export function catalogLocationFor(targetId: unknown) {
  const target = approvedWebOnlyTarget(targetId);
  return target ? { ...catalogLocation, path: `releases/web/${target.id}.json` } : null;
}

export type CatalogBlob = { repository: string; ref: string; path: string; revision: string; contents: string };
export const validOfferId = (value: unknown): value is string => text(value, id);

export function parseCatalog(blob: CatalogBlob | null, location = catalogLocation) {
  if (!blob || blob.repository !== location.repository || blob.ref !== location.ref || blob.path !== location.path || !text(blob.revision, sha) ||
    typeof blob.contents !== "string" || Buffer.byteLength(blob.contents, "utf8") > 1024 * 1024) return null;
  let input: unknown;
  try { input = JSON.parse(blob.contents); } catch { return null; }
  if (!shape(input, ["version", "offers"]) || input.version !== 1 || !Array.isArray(input.offers) || input.offers.length > 32) return null;
  const entries = new Map<string, ReleaseManifest | null>();
  for (const entry of input.offers) {
    if (!shape(entry, ["id", "manifest"]) || !validOfferId(entry.id) || entries.has(entry.id)) return null;
    const manifest = isReleaseManifest(entry.manifest) && entry.manifest.releaseId === entry.id ? entry.manifest : null;
    entries.set(entry.id, manifest);
  }
  return { revision: blob.revision, entries };
}
