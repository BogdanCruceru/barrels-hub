import { describe, expect, it, vi } from "vitest";
import { catalogLocation } from "./release-catalog";
import { createGitHubCatalogReader, gitBlobSha } from "./release-catalog-github";

const revision = "a".repeat(40);
const repo = "/repos/" + catalogLocation.repository;
const ref = repo + "/git/ref/" + catalogLocation.ref.slice("refs/".length);
const commit = repo + "/git/commits/" + revision;
const bytes = Buffer.from('{"version":1,"offers":[]}');
const metadata = { id: 1332089315, full_name: catalogLocation.repository, private: true };
const atRef = { ref: catalogLocation.ref, object: { type: "commit", sha: revision } };
const blob = { encoding: "base64", size: bytes.length,
  content: bytes.toString("base64"), sha: gitBlobSha(bytes) };
const [root, releases, web] = ["1".repeat(40), "2".repeat(40), "3".repeat(40)] as const;
const tree = (sha: string, path: string, object: string, file = false) => ({
  sha, truncated: false, tree: [{ path, mode: file ? "100644" : "040000", type: file ? "blob" : "tree", sha: object }],
});
const rootTree = tree(root, "releases", releases);
const releasesTree = tree(releases, "web", web);
const webTree = tree(web, "development-test.json", blob.sha, true);
const source = [metadata, atRef, { sha: revision, tree: { sha: root } }, rootTree, releasesTree, webTree, blob, atRef];

const fake = (...answers: unknown[]) => vi.fn(async (_path: string, _limit?: number) => {
  if (!answers.length) throw Error("UNEXPECTED_CALL");
  return answers.shift();
});

describe("read-only GitHub catalog adapter", () => {
  it.each([true, false])("uses the fixed repository, metadata ref and immutable snapshot (private=%s)", async (visibility) => {
    const transport = fake({ ...metadata, private: visibility }, ...source.slice(1));
    const read = createGitHubCatalogReader(transport);
    expect(await read({ ...catalogLocation, path: "not-the-approved-path" } as unknown as typeof catalogLocation)).toBeNull();
    expect(transport).not.toHaveBeenCalled();
    expect(await read(catalogLocation)).toEqual({ ...catalogLocation, revision, contents: bytes.toString() });
    expect(transport.mock.calls.map(([path]) => path)).toEqual([repo, ref, commit,
      ...[root, releases, web].map(sha => repo + "/git/trees/" + sha), repo + "/git/blobs/" + blob.sha, ref]);
  });

  it.each([
    [0, { ...metadata, id: -1 }],
    [0, { ...metadata, private: "false" }],
    [1, { ...atRef, ref: "refs/heads/main" }],
    [2, { sha: "b".repeat(40) }],
    [3, { ...rootTree, truncated: true }],
    [4, { ...releasesTree, tree: [...releasesTree.tree, ...releasesTree.tree] }],
    [5, { ...webTree, tree: [{ ...webTree.tree[0], mode: "120000" }] }],
    [5, { ...webTree, tree: [{ ...webTree.tree[0], path: "other.json" }] }],
    [6, { ...blob, encoding: "none" }],
    [6, { ...blob, size: 2 * 1024 * 1024 }],
    [6, { ...blob, sha: "b".repeat(40) }],
    [6, { ...blob, content: blob.content.replace(/.$/, "!") }],
    [7, { ...atRef, object: { ...atRef.object, sha: "b".repeat(40) } }],
  ])("blocks invalid GitHub response at stage %i", async (index, bad) => {
    const replies = [...source];
    replies[index] = bad as typeof source[number];
    expect(await createGitHubCatalogReader(fake(...replies))(catalogLocation)).toBeNull();
  });

  it("accepts a slow consistent read and blocks transport failure or incomplete evidence", async () => {
    const now = vi.fn().mockReturnValueOnce(1).mockReturnValueOnce(90_001);
    expect(await createGitHubCatalogReader(fake(...source), now)(catalogLocation)).toMatchObject({ revision: atRef.object.sha });
    expect(await createGitHubCatalogReader(async () => { throw Error("TIMEOUT"); })(catalogLocation)).toBeNull();
    expect(await createGitHubCatalogReader(fake(metadata, atRef))(catalogLocation)).toBeNull();
  });
});
