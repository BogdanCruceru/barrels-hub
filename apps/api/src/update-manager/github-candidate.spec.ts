import { describe, expect, it } from "vitest";
import { assessGitHubResponses, assessDevtestWebDiff, assessDevtestReadinessMarker, assessDevtestBuildTrees, assessDevtestApiSourceDiff, combineDevtestComparePages, isTrustedDevtestWebDiff } from "./github-candidate";
const repository = { id: 1332089315, full_name: "BogdanCruceru/barrels-hub" };
const ref = (value = "a".repeat(40)) => ({ ref: "refs/heads/codex/approval-no-self-20261030", object: { type: "commit", sha: value } });
describe("GitHub response validation (untrusted fixtures)", () => {
  it.each([true, false])("requires the exact repository and stable commit ref (private=%s)", (visibility) => {
    const repo = { ...repository, private: visibility };
    expect(assessGitHubResponses(repo, ref(), ref())).toBe("a".repeat(40));
    expect(assessGitHubResponses({ ...repo, id: 1 }, ref(), ref())).toBeNull();
    expect(assessGitHubResponses({ ...repo, full_name: "other/repo" }, ref(), ref())).toBeNull();
    expect(assessGitHubResponses(repository, ref(), ref())).toBeNull();
    expect(assessGitHubResponses({ ...repo, private: "false" }, ref(), ref())).toBeNull();
    expect(assessGitHubResponses(repo, ref(), ref("b".repeat(40)))).toBeNull();
    expect(assessGitHubResponses(repo, { ...ref(), ref: "refs/heads/other" }, ref())).toBeNull();
    expect(assessGitHubResponses(repo, { ...ref(), ref: "refs/heads/feature/task-deadline" }, ref())).toBeNull();
    expect(assessGitHubResponses(repo, { ...ref(), object: { type: "tag", sha: "a".repeat(40) } }, ref())).toBeNull();
    expect(assessGitHubResponses(null, null, null)).toBeNull();
  });
});

describe("GitHub Web-only comparison validation (untrusted fixtures)", () => {
  const base = "b".repeat(40), candidate = "a".repeat(40);
  const compare = () => ({ base_commit: { sha: base }, merge_base_commit: { sha: base }, status: "ahead", total_commits: 1, ahead_by: 1, behind_by: 0, commits: [{ sha: candidate }], files: [{ filename: "apps/web/index.html", status: "modified" }] });
  it("recognizes a bounded Web-only file inventory without treating JSON as trusted", () => {
    const value = compare(); expect(assessDevtestWebDiff(value, base, candidate)).toBe("WEB_FILES_ONLY"); expect(isTrustedDevtestWebDiff(value)).toBe(false);
  });
  it("blocks API, database, migration, contract and configuration changes", () => {
    for (const filename of ["apps/api/src/main.ts", "apps/api/src/database/schema.ts", "apps/web/src/migrations/001.sql", "packages/contracts/src/index.ts", "apps/web/railway.toml", "Dockerfile.web"]) {
      const value = compare(); value.files[0]!.filename = filename; expect(assessDevtestWebDiff(value, base, candidate)).toBe("BLOCKED");
    }
  });
  it("rejects incomplete, divergent, moved and potentially truncated comparisons", () => {
    const renamed = compare(); renamed.files[0]!.status = "renamed";
    const divergent = { ...compare(), status: "diverged" };
    const wrongBase = { ...compare(), merge_base_commit: { sha: "c".repeat(40) } };
    const moved = { ...compare(), commits: [{ sha: "c".repeat(40) }] };
    const truncated = { ...compare(), files: Array.from({ length: 300 }, (_, i) => ({ filename: `apps/web/src/${i}.ts`, status: "modified" })) };
    for (const value of [renamed, divergent, wrongBase, moved, truncated]) expect(assessDevtestWebDiff(value, base, candidate)).toBe("UNKNOWN");
  });
  it("combines every ordered commit page while retaining the complete first-page file inventory", () => {
    const commits = Array.from({length: 101}, (_, i) => ({sha: i === 100 ? candidate : (i + 1).toString(16).padStart(40, "0")}));
    const first = {...compare(), total_commits: 101, ahead_by: 101, commits: commits.slice(0, 100)};
    const second = {...first, commits: commits.slice(100), files: undefined};
    const combined = combineDevtestComparePages([first, second], base, candidate);
    expect(combined).not.toBeNull();
    expect(assessDevtestWebDiff(combined, base, candidate)).toBe("WEB_FILES_ONLY");
    expect(isTrustedDevtestWebDiff(combined)).toBe(false);
    for (const pages of [[first], [first, {...second, ahead_by: 102}], [first, {...second, commits: [commits[0]]}], [{...first, files: Array.from({length: 300}, (_, i) => ({filename: `apps/web/src/${i}.ts`, status: "modified"}))}, second]]) {
      expect(combineDevtestComparePages(pages, base, candidate)).toBeNull();
    }
  });
  it("recognizes only the exact reviewed one-line readiness marker for the exact two SHAs", () => {
    const b='f2b73e6992f38c5693dbb401bc4f339f3b630551',c='b11f5ff60486771beafc87734e4f55bef94d020d';
    const value={base_commit:{sha:b},merge_base_commit:{sha:b},status:'ahead',total_commits:1,ahead_by:1,behind_by:0,commits:[{sha:c}],files:[{filename:'apps/web/index.html',status:'modified',additions:1,deletions:0,changes:1,patch:'@@ -3,2 +3,3 @@\n <head>\n+    <meta name="barrelhub-release-probe" content="web-only-candidate-20261110" />\n </head>'}]};
    expect(assessDevtestReadinessMarker(value,b,c)).toBe(true);
    for(const bad of [{...value,files:[{...value.files[0],patch:value.files[0]!.patch+'\n+<script src="x">'}]},{...value,files:[{...value.files[0],deletions:1}]},{...value,files:[{...value.files[0],patch:null}]},{...value,base_commit:{sha:'a'.repeat(40)}}]) expect(assessDevtestReadinessMarker(bad,b,c)).toBe(false);
    expect(assessDevtestReadinessMarker(value,b,'a'.repeat(40))).toBe(false);
  });
  it("binds reviewed build inputs to the exact candidate and rejects unknown configuration", () => {
    const rootSha='1'.repeat(40),appsSha='2'.repeat(40),webSha='3'.repeat(40);
    const commit={sha:candidate,tree:{sha:rootSha}};
    const root={sha:rootSha,truncated:false,tree:[{path:'Dockerfile.web',type:'blob',mode:'100644',sha:'e2da41984f56ab70af4a30a8580260886068c0c4'},{path:'Caddyfile',type:'blob',mode:'100644',sha:'880806f58fe509b159e844b4fdf3d91ae1f693ac'},{path:'apps',type:'tree',sha:appsSha}]};
    const apps={sha:appsSha,truncated:false,tree:[{path:'web',type:'tree',sha:webSha}]};
    const web={sha:webSha,truncated:false,tree:[{path:'railway.toml',type:'blob',mode:'100644',sha:'55de7d3e510a3587f5b3f92838cdcffda0153c0b'}]};
    expect(assessDevtestBuildTrees(commit,root,apps,web,candidate)).toBe('MATCH');
    for(const bad of [
      [{...commit,sha:base},root,apps,web],
      [commit,{...root,truncated:true},apps,web],
      [commit,{...root,tree:[...root.tree,{path:'railway.json',type:'blob'}]},apps,web],
      [commit,{...root,tree:[...root.tree,root.tree[0]]},apps,web],
      [commit,root,apps,{...web,tree:[{...web.tree[0],sha:'f'.repeat(40)}]}],
      [commit,root,apps,{...web,tree:[...web.tree,{path:'railway.json',type:'blob'}]}],
      [commit,{...root,tree:root.tree.map(entry=>entry.path==='Dockerfile.web'?{...entry,mode:'120000'}:entry)},apps,web]
    ]) expect(assessDevtestBuildTrees(bad[0],bad[1],bad[2],bad[3],candidate)).toBe('UNKNOWN');
  });
  it("compares API and contract source paths without asserting functional compatibility", () => {
    const api='c'.repeat(40), comparison={...compare(),base_commit:{sha:api},merge_base_commit:{sha:api}};
    expect(assessDevtestApiSourceDiff(comparison,api,candidate)).toBe('MATCH');
    expect(assessDevtestApiSourceDiff({...comparison,files:[{filename:'apps/api/src/main.ts',status:'modified'}]},api,candidate)).toBe('DIFFERENT');
    expect(assessDevtestApiSourceDiff({...comparison,files:[{filename:'apps/web/src/x.ts',previous_filename:'packages/contracts/src/x.ts',status:'renamed'}]},api,candidate)).toBe('DIFFERENT');
    for(const value of [{...comparison,status:'diverged'},{...comparison,base_commit:{sha:base}},{...comparison,files:[{filename:'apps/web/src/x.ts',status:'renamed'}]},{...comparison,files:Array.from({length:300},(_,i)=>({filename:`apps/web/src/${i}.ts`,status:'modified'}))}]) expect(assessDevtestApiSourceDiff(value,api,candidate)).toBe('UNKNOWN');
  });
});
