import { createHash } from "node:crypto";
import { assessGitHubResponses, readGitHubApiJson, withLocalGitHubReader } from "./github-candidate";
import { catalogLocation, catalogLocationFor, type SyntheticCatalogSources } from "./release-catalog";
import { obj, sha, text } from "./validator";

const repoPath = "/repos/" + catalogLocation.repository;
const refPath = repoPath + "/git/ref/" + catalogLocation.ref.slice("refs/".length);
const maxBytes = 1024 * 1024;

type ReadJson = (path: string, limit?: number) => Promise<unknown>;
export const gitBlobSha = (bytes: Buffer) => createHash("sha1")
  .update("blob " + bytes.byteLength + "\0").update(bytes).digest("hex");

function decodeCatalog(value: unknown, expected: string): string | null {
  if (!obj(value) || value.sha !== expected || value.encoding !== "base64" ||
    typeof value.content !== "string" || value.content.length > maxBytes * 1.4 ||
    !Number.isSafeInteger(value.size) || Number(value.size) <= 0 || Number(value.size) > maxBytes) return null;
  const encoded = value.content.replace(/\r?\n/g, "");
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length !== value.size || bytes.toString("base64") !== encoded || gitBlobSha(bytes) !== value.sha) return null;
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

async function readCatalogBlob(readJson: ReadJson, treeSha: string, catalogParts: string[]) {
  let objectSha = treeSha;
  for (const [index, part] of catalogParts.entries()) {
    const tree = await readJson(repoPath + "/git/trees/" + objectSha);
    if (!obj(tree) || tree.sha !== objectSha || tree.truncated !== false || !Array.isArray(tree.tree)) return null;
    const [entry, ...duplicates] = tree.tree.filter(value => obj(value) && value.path === part);
    const file = index === catalogParts.length - 1;
    if (duplicates.length || !obj(entry) || entry.type !== (file ? "blob" : "tree") ||
      entry.mode !== (file ? "100644" : "040000") || !text(entry.sha, sha)) return null;
    objectSha = entry.sha;
  }
  return decodeCatalog(await readJson(repoPath + "/git/blobs/" + objectSha, maxBytes * 2), objectSha);
}

/** Fixed catalog metadata ref, pinned content and a before/after ref check. */
export function createGitHubCatalogReader(readJson: ReadJson, now = Date.now): SyntheticCatalogSources["readCatalog"] {
  return async location => {
    const parts = location.path.split("/");
    const targetId = parts.at(-1)?.replace(/\.json$/, "");
    const expected = catalogLocationFor(targetId);
    if (!expected || location.repository !== expected.repository || location.ref !== expected.ref ||
      location.path !== expected.path) return null;
    const start = now();
    try {
      const repository = await readJson(repoPath), before = await readJson(refPath);
      const revision = assessGitHubResponses(repository, before, before, catalogLocation.ref);
      if (!revision) return null;
      const commit = await readJson(repoPath + "/git/commits/" + revision);
      if (!obj(commit) || commit.sha !== revision || !obj(commit.tree) || !text(commit.tree.sha, sha)) return null;
      const contents = await readCatalogBlob(readJson, commit.tree.sha, parts);
      if (contents === null) return null;
      const after = await readJson(refPath);
      const end = now();
      return assessGitHubResponses(repository, before, after, catalogLocation.ref) === revision &&
        end >= start ? { ...expected, revision, contents } : null;
    } catch { return null; }
  };
}

/** The operational dashboard invokes this read-only adapter for its fixed catalog. */
export const readLocalGitHubCatalog: SyntheticCatalogSources["readCatalog"] = async location => {
  try { return await withLocalGitHubReader(get => createGitHubCatalogReader(get)(location)); }
  catch { return null; }
};

/** An explicitly supplied credential is used only for the fixed catalog. */
export function gitHubCatalogReader(token: string): SyntheticCatalogSources["readCatalog"] {
  return createGitHubCatalogReader((path, limit) => readGitHubApiJson(path, token, limit));
}
