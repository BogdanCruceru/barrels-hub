import { describe, expect, it } from "vitest";
import { classifyDevtestWebBehavior, assessDevtestBehaviorEvidence, isDevtestCatalogAccentDelta, isPassiveCandidateCss, isPassiveCssValueDelta } from "./devtest-web-behavior";
const candidate = "a".repeat(40), api = { id: "11111111-1111-4111-8111-111111111111", sha: "b".repeat(40) };
const file = (filename = "apps/web/src/Feature.tsx", line = "return <form onSubmit={save}><button>Save</button></form>") => ({ filename, status: "modified", additions: 1, deletions: 1, patch: "@@ -1 +1 @@\n-old\n+" + line });
const diff = () => ({ candidateSha: candidate, apiSourceSha: api.sha, apiSourceDeploymentId: api.id, apiSourceParity: "MATCH", reviewedBuildInputs: "MATCH", webBehavior: classifyDevtestWebBehavior([file()]) });
describe("DevTest behavior risk policy, without an invented test producer", () => {
  it('maps only basic creation form edits to the demonstrated request profile', () => {
    const create = file('apps/web/src/CreateRequestPage.tsx', 'setTitle(event.target.value.trim())');
    expect(classifyDevtestWebBehavior([create])).toMatchObject({ requestFormScope: 'BASIC_CREATION' });
    expect(classifyDevtestWebBehavior([create, file('apps/web/src/another.tsx')])).toMatchObject({ requestFormScope: 'NOT_COVERED' });
    for (const line of ['setAssigneeId(value)', 'setPhotoStatus(value)', 'setDueAt(value)', 'navigate(path)', 'import Helper from "./Helper"', 'fetch(path)', 'setLocationId(value)', 'creationIdempotencyKey.current = key']) expect(classifyDevtestWebBehavior([file('apps/web/src/CreateRequestPage.tsx', line)]).requestFormScope).toBe('NOT_COVERED');
  });
  it('allows only unambiguous passive CSS text in complete blobs', () => {
    expect(isPassiveCandidateCss('body { color: navy; padding: 1rem; }')).toBe(true);
    for (const value of ['', '/* hidden */ body {}', 'x { background: url(x); }', '@import "x";', 'x { background: image-set("external"); }', 'x { background: paint(worklet); }', 'x { behavior: x; }', 'x { c: expression(x); }', 'x { c: u\\72l(x); }', 'x { content: "é"; }', '<script>']) expect(isPassiveCandidateCss(value)).toBe(false);
  });
  it("changes only existing literal CSS declarations while retaining complete legacy resources", () => {
    const css = '/* unchanged legacy */\n.panel {\n  background-image: url(same.png);\n  padding: 4px;\n  color: #333;\n}\n';
    const passive = css.replace('4px','6px').replace('#333','#112233');
    expect(isPassiveCssValueDelta(css, passive)).toBe(true);
    for (const candidate of [
      passive.replace('same.png','new.png'), passive.replace('.panel','[data-value]'),
      passive.replace('padding: 6px','--remote: 6px'), passive.replace('6px','expression(6)'),
      passive.replace('#112233','var(--color)'), passive.replace('  color: #112233;\n',''),
      passive + '@import "elsewhere.css";\n', passive.replace('6px','6px !important'),
    ]) expect(isPassiveCssValueDelta(css, candidate)).toBe(false);
  });
  it("allows only the bounded accent width delta in a verified legacy CSS blob", () => {
    const before = "/* legacy */\n.inbox-communications {\n  gap: 4px;\n  border-inline-start: 4px solid var(--comm-accent);\n}\n";
    const after = before.replace("4px solid", "6px solid");
    expect(isPassiveCandidateCss(after)).toBe(false);
    expect(isDevtestCatalogAccentDelta(before, after)).toBe(true);
    for (const other of [before, after.replace("gap: 4px", "gap: 5px"), after.replace("6px solid", "99px solid"),
      after + "x { background: url(unsafe); }", after.replace(".inbox-communications", ".other"), "\ufeff" + after]) {
      expect(isDevtestCatalogAccentDelta(before, other)).toBe(false);
    }
    expect(isDevtestCatalogAccentDelta(before + before, after + before)).toBe(false);
  });
  it.each(["apps/web/src/Feature.tsx", "apps/web/src/feature.css", "apps/web/src/feature.ts"])("classifies %s for compatibility testing without approving it", path => {
    expect(classifyDevtestWebBehavior([file(path)])).toMatchObject({ status: "BEHAVIOR", reason: "COMPATIBILITY_TESTS_REQUIRED", authorizedToDeploy: false });
    expect(assessDevtestBehaviorEvidence(diff(), candidate, api)).toMatchObject({ status: "BLOCKED", reason: "WEB_BEHAVIOR_TEST_EVIDENCE_MISSING", compatibilityEvidence: "AUTHENTICATED_GITHUB_ACTIONS_REQUIRED", candidateSha: candidate, apiSha: api.sha, apiDeploymentId: api.id, authorizedToDeploy: false });
  });
  it("permits ordinary API calls to reach the evidence gate, not an unconditional allowlist", () => {
    expect(classifyDevtestWebBehavior([file(undefined, "await apiPost('/requests', payload)")]).status).toBe("BEHAVIOR");
  });
  it.each(["apps/web/src/auth.tsx", "apps/web/src/api.ts", "apps/web/src/permissions.ts", "apps/web/src/LoginPage.tsx", "apps/web/src/RolesPanel.tsx", "apps/web/src/pwa.ts"])("blocks sensitive module %s", path => {
    expect(classifyDevtestWebBehavior([file(path)]).status).toBe("SENSITIVE");
  });
  it.each(["const roles = []", "document.cookie = 'synthetic-private'", "localStorage.clear()", "fetch('/auth/login')", "const x = {Authorization: value}", "const x = {dangerouslySetInnerHTML: value}", "const x = import(path)", "@import 'synthetic.css'", "background:url(https://example.invalid/a)", "const x = import.meta.env.VITE_API_URL"])("blocks a sensitive changed-line signal (case %#)", line => {
    expect(classifyDevtestWebBehavior([file(undefined, line)]).status).toBe("SENSITIVE");
  });
  it.each(["apps/api/src/app.ts", "packages/contracts/src/index.ts", "apps/web/package.json", "apps/web/src/feature.spec.ts", "apps/web/public/custom.js", "apps/web/src/config.ts", "db/migration.sql"])("blocks unsupported input %s", path => {
    expect(classifyDevtestWebBehavior([file(path)]).status).not.toBe("BEHAVIOR");
  });
  it.each([
    (f: any) => { delete f.patch; }, (f: any) => { f.additions = 2; }, (f: any) => { f.deletions = 0; },
    (f: any) => { f.filename = "apps/web/src/../secret.ts"; }, (f: any) => { f.status = "renamed"; },
  ])("never classifies incomplete or ambiguous changes as ordinary behavior", change => {
    const f = file(); change(f); expect(classifyDevtestWebBehavior([f]).status).toBe("UNKNOWN");
  });
  it("treats deleted modules as requiring specific review", () => {
    expect(classifyDevtestWebBehavior([{ ...file(), status: "removed" }]).status).toBe("UNSUPPORTED");
    expect(classifyDevtestWebBehavior([{ ...file("apps/web/src/auth.ts"), status: "removed" }]).status).toBe("SENSITIVE");
  });
  it.each([
    ["WEB_BEHAVIOR_BINDING_MISMATCH", { candidateSha: "c".repeat(40) }],
    ["WEB_BEHAVIOR_BINDING_MISMATCH", { apiSourceSha: "c".repeat(40) }],
    ["WEB_BEHAVIOR_BINDING_MISMATCH", { apiSourceDeploymentId: "22222222-2222-4222-8222-222222222222" }],
    ["WEB_BEHAVIOR_API_SOURCE_UNVERIFIED", { apiSourceParity: "DIFFERENT" }],
    ["WEB_BEHAVIOR_BUILD_INPUTS_UNVERIFIED", { reviewedBuildInputs: "UNKNOWN" }],
    ["WEB_BEHAVIOR_SENSITIVE_CHANGE", { webBehavior: classifyDevtestWebBehavior([file("apps/web/src/auth.tsx")]) }],
  ])("reports %s without accepting a caller's successful test declaration", (reason, change) => {
    expect(assessDevtestBehaviorEvidence({ ...diff(), ...change, compatibility: "PASS", tests: { status: "SUCCESS" } }, candidate, api)).toMatchObject({ status: "BLOCKED", reason, authorizedToDeploy: false });
  });
  it("never exposes patches, filenames, signals or values from classification", () => {
    expect(JSON.stringify(classifyDevtestWebBehavior([file(undefined, "const password = 'synthetic-private-value'")]))).not.toMatch(/Feature|synthetic-private|password/);
  });
});
