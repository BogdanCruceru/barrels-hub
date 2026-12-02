import { beforeAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  DEVTEST_EVIDENCE_TREES, DEVTEST_V23_CSS_EVIDENCE_FILES, DEVTEST_V23_CSS_EVIDENCE_TREES, DEVTEST_V23_LEGACY_EVIDENCE_FILES,
} from './github-evidence-pins';
import { devtestCssCatalogRef } from './approved-read-only-targets';

const root = resolve('../..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8').replace(/\r\n/g, '\n');
const policy = JSON.parse(read('tools/devtest-web-evidence/policy.json'));
let assertSourceBinding: (p: any, r: any, e: any) => void;
let approvedCandidateRef: (p: any, e: any) => string;
let isolatedFailurePhase: (error: unknown) => string;
beforeAll(async () => {
  ({ assertSourceBinding, approvedCandidateRef, isolatedFailurePhase } =
    await import(pathToFileURL(resolve(root, 'tools/devtest-web-evidence/run.mjs')).href));
});
const fixture = () => {
  const revisions = { webSha: 'a'.repeat(40), apiSha: 'b'.repeat(40), verifierSha: 'c'.repeat(40), workflowSha: 'd'.repeat(40), candidateRefSha: 'a'.repeat(40) };
  const env = { EXPECTED_WEB_SHA: revisions.webSha, EXPECTED_API_SHA: revisions.apiSha, EXPECTED_VERIFIER_SHA: revisions.verifierSha, GITHUB_SHA: revisions.workflowSha, GITHUB_WORKFLOW_SHA: revisions.workflowSha, GITHUB_REPOSITORY: policy.repository, GITHUB_REPOSITORY_ID: String(policy.repositoryId), GITHUB_REF: `refs/heads/${policy.ciBranch}`, GITHUB_WORKFLOW_REF: `${policy.repository}/${policy.workflow}@refs/heads/${policy.ciBranch}`, GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_RUN_ID: '123', GITHUB_RUN_ATTEMPT: '1' };
  return { revisions, env };
};
describe('dedicated CI source and candidate identity before isolated execution', () => {
  it('accepts distinct exact CI, verifier, Web and API commits without executing containers on import', () => {
    const f = fixture(); expect(() => assertSourceBinding(policy, f.revisions, f.env)).not.toThrow();
  });
  it.each([
    (f: any) => { f.env.GITHUB_REF = policy.candidateRef; },
    (f: any) => { f.env.GITHUB_EVENT_NAME = 'push'; },
    (f: any) => { f.env.GITHUB_REPOSITORY_ID = '1'; },
    (f: any) => { f.env.GITHUB_REPOSITORY = 'foreign/repo'; },
    (f: any) => { f.env.GITHUB_WORKFLOW_REF = `${policy.repository}/${policy.workflow}@${policy.candidateRef}`; },
    (f: any) => { f.env.GITHUB_WORKFLOW_SHA = f.revisions.webSha; },
    (f: any) => { f.env.GITHUB_SHA = f.revisions.webSha; },
    (f: any) => { f.revisions.candidateRefSha = f.revisions.apiSha; },
    (f: any) => { f.env.EXPECTED_WEB_SHA = f.revisions.workflowSha; },
    (f: any) => { f.env.EXPECTED_API_SHA = f.revisions.webSha; },
    (f: any) => { f.env.EXPECTED_VERIFIER_SHA = f.revisions.webSha; },
    (f: any) => { f.env.EXPECTED_WEB_SHA = 'main'; },
    (f: any) => { f.env.EXPECTED_WEB_SHA = 'a'.repeat(40) + ';echo unsafe'; },
    (f: any) => { f.env.GITHUB_RUN_ID = '0'; },
    (f: any) => { f.env.GITHUB_RUN_ATTEMPT = '9007199254740993'; },
  ])('rejects a wrong ref, substituted revision, unsafe input or invalid context (%#)', change => {
    const f = fixture(); change(f); expect(() => assertSourceBinding(policy, f.revisions, f.env)).toThrow('UNAPPROVED_SOURCE');
  });
  it('keeps workflow pins, producer pins and the reader approval synchronized', () => {
    const workflow = read(policy.workflow);
    const files = JSON.parse(workflow.match(/const files = (\{[^\n]+\});/)![1]!);
    const overrides = JSON.parse(workflow.match(/const v23Files = (\{[\s\S]+?\});/)![1]!);
    const withoutWorkflow = (pins: Readonly<Record<string, string>>) =>
      Object.fromEntries(Object.entries(pins).filter(([p]) => p !== policy.workflow));
    expect(files).toEqual(withoutWorkflow(DEVTEST_V23_LEGACY_EVIDENCE_FILES));
    expect({ ...files, ...overrides }).toEqual(withoutWorkflow(DEVTEST_V23_CSS_EVIDENCE_FILES));
    for (const [path, expected] of Object.entries(DEVTEST_V23_CSS_EVIDENCE_FILES)) {
      expect(createHash('sha256').update(read(path)).digest('hex'), path).toBe(expected);
    }
    for (const [path, tree] of Object.entries(DEVTEST_V23_CSS_EVIDENCE_TREES)) {
      expect(workflow).toContain(`'${path}':'${tree}'`);
    }
    for (const [path, tree] of Object.entries(DEVTEST_EVIDENCE_TREES)) {
      expect(workflow).toContain(`'${path}':'${tree}'`);
    }
    expect(workflow).toContain("(!inputs.css_pilot && '66a294c327efb1a9d039bd29e1296ab04313214f')");
    expect(workflow.match(/env\.APPROVED_VERIFIER_SHA/g)).toHaveLength(3);
    expect(workflow).toContain(`github.ref == 'refs/heads/${policy.ciBranch}'`);
    expect(workflow.match(/refs\/heads\/codex\/devtest-css-pilot/g)).toHaveLength(2);
    expect(workflow.match(/refs\/heads\/codex\/approval-no-self-20261030/g)).toHaveLength(2);
    expect(approvedCandidateRef(policy, {})).toBe(policy.candidateRef);
    expect(approvedCandidateRef(policy, { EXPECTED_CANDIDATE_REF: devtestCssCatalogRef })).toBe(devtestCssCatalogRef);
    expect(() => approvedCandidateRef(policy, { EXPECTED_CANDIDATE_REF: 'refs/heads/main' })).toThrow('UNAPPROVED_SOURCE');
    expect(workflow).toContain("run-name: 'DevTest Web compatibility: ${{ inputs.candidate_sha }}'");
    expect(workflow).not.toMatch(/^\s+(push|pull_request|pull_request_target|schedule):/m);
    expect(workflow).not.toContain('${{ secrets.');
    expect(workflow).toContain('contents: read');
    expect(workflow.match(/persist-credentials: false/g)).toHaveLength(4);
    expect(workflow).toContain('EXPECTED_WEB_SHA: ${{ inputs.candidate_sha }}');
    expect(read('tools/devtest-web-evidence/run.mjs')).toContain('readFileSync(join(workflow, policy.workflow))');
  });
  it('only reports an allowlisted failure stage even when error details contain private text', () => {
    expect(isolatedFailurePhase(Error('ISOLATED_CHECK_FAILED:web-vitest-build:synthetic private detail\nother output'))).toBe('web-vitest-build');
    expect(isolatedFailurePhase(Error('ISOLATED_CHECK_FAILED:foreign-stage:synthetic private detail'))).toBe('unclassified');
    expect(isolatedFailurePhase(Error('synthetic private detail'))).toBe('unclassified');
  });
});
