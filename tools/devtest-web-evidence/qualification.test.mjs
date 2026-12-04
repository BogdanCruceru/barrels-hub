import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { test } from "node:test";

const git = (...args) => execFileSync("git", args);
const read = (commit, path) => git("show", `${commit}:${path}`);
const tree = (commit, path) => git("rev-parse", `${commit}:${path}`).toString().trim();
const hash = data => createHash("sha256").update(data).digest("hex");
const desktop = "2bf1e7a67f382da6f754e1b6915de724edc51dfe";
const workflow = "bed2d47279c788ef1892dd69a011760861e559ec";
const workflowPath = ".github/workflows/devtest-web-compatibility.yml";
const policy = "13e76a176c63729e83900a95ee38ddaf4acc3ad9";
const priorPolicy = "1e6d9fa64a949a008950ccf2e65ae6ca7fd10e45";
const catalogs = "ed645f738754af7e2868e01f1d68a86c481fb700";
const priorCatalogs = "89dfc24437c76d4179bf84c2678d6b98f65fccc2";

test("the public review subject is exact and the operational job remains confined to its ref", () => {
  assert.equal(process.env.REVIEW_SUBJECT ?? desktop, desktop);
  assert.equal(git("cat-file", "-t", desktop).toString().trim(), "commit");
  const source = read(workflow, workflowPath).toString();
  assert.match(source, /github\.ref == 'refs\/heads\/codex\/devtest-web-compatibility-ci'/);
  assert.match(source, /inputs\.catalog_offer != '' && vars\.DEVTEST_CATALOG_VERIFIER_SHA/);
  assert.match(source, /inputs\.css_pilot && vars\.DEVTEST_VERIFIER_SHA/);
});

test("both historic producers and all three dynamic producer profiles match their exact trees", () => {
  const path = "devtest-web-evidence/policy.json";
  const earlier = JSON.parse(read(priorPolicy, path));
  const qualified = JSON.parse(read(policy, path));
  assert.deepEqual(qualified.profiles.slice(0, earlier.profiles.length), earlier.profiles);
  assert.deepEqual(qualified.revokedRuns, earlier.revokedRuns);
  assert.equal(tree(policy, "devtest-web-evidence/archive"), tree(priorPolicy, "devtest-web-evidence/archive"));
  const profiles = qualified.profiles.filter(item => item.workflowSha256 === hash(read(workflow, workflowPath)));
  assert.deepEqual(profiles.map(item => item.candidateRef), [
    "refs/heads/codex/approval-no-self-20261030", "refs/heads/codex/devtest-css-pilot",
    "refs/heads/candidate/web/development-test/*", "refs/heads/candidate/web/commercial/*",
    "refs/heads/candidate/web/client-production/*",
  ]);
  for (const profile of profiles) {
    const verifier = profile.candidateRef.startsWith("refs/heads/candidate/") ? workflow :
      profile.candidateRef.endsWith("css-pilot") ? "ec2234c943e78e99a138ecc190f597836f509dce" :
        "66a294c327efb1a9d039bd29e1296ab04313214f";
    for (const [file, pin] of Object.entries(profile.files)) assert.equal(hash(read(verifier, file)), pin, file);
    for (const [path, pin] of Object.entries(profile.trees)) assert.equal(tree(verifier, path), pin, path);
  }
});

test("Commercial and Client catalogs are present and empty, with the archived pilot unchanged", () => {
  for (const target of ["commercial", "client-production"])
    assert.deepEqual(JSON.parse(read(catalogs, `releases/web/${target}.json`)), { version: 1, offers: [] });
  assert.deepEqual(read(catalogs, "releases/web/development-test.json"), read(priorCatalogs, "releases/web/development-test.json"));
});
