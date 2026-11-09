import { describe, expect, it } from "vitest";
import { assessGitHubResponses } from "./github-candidate";
const repo = { id: 1332089315, full_name: "BogdanCruceru/barrels-hub", private: true };
const ref = (value = "a".repeat(40)) => ({ ref: "refs/heads/codex/approval-no-self-20261030", object: { type: "commit", sha: value } });
describe("GitHub response validation (untrusted fixtures)", () => {
  it("requires exact private repository and stable commit ref", () => {
    expect(assessGitHubResponses(repo, ref(), ref())).toBe("a".repeat(40));
    expect(assessGitHubResponses({ ...repo, id: 1 }, ref(), ref())).toBeNull();
    expect(assessGitHubResponses({ ...repo, full_name: "other/repo" }, ref(), ref())).toBeNull();
    expect(assessGitHubResponses({ ...repo, private: false }, ref(), ref())).toBeNull();
    expect(assessGitHubResponses(repo, ref(), ref("b".repeat(40)))).toBeNull();
    expect(assessGitHubResponses(repo, { ...ref(), ref: "refs/heads/other" }, ref())).toBeNull();
    expect(assessGitHubResponses(repo, { ...ref(), ref: "refs/heads/feature/task-deadline" }, ref())).toBeNull();
    expect(assessGitHubResponses(repo, { ...ref(), object: { type: "tag", sha: "a".repeat(40) } }, ref())).toBeNull();
    expect(assessGitHubResponses(null, null, null)).toBeNull();
  });
});
