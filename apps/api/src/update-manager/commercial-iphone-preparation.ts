/** Read-only candidate inventory. This is not a release or recovery approval. */
export const COMMERCIAL_IPHONE = Object.freeze({
  baseline: 'e24a1e8c81245eeaf079917c59baa5cb4422b29b',
  candidate: '1b91a58c6ec763222b8a13518cacca103efb5445',
  // Approval limit only. The fallback value must come from Railway targetPort.
  approvedApiTargetPort: 8080,
  selection: 'commercial-web-ios-1b91a58',
  ref: 'refs/heads/candidate/commercial-web-ios-1b91a58',
  files: Object.freeze({
    'apps/web/src/styles.css': { sha: 'bd325e418974875a4d1e2ec5a248c4cb89e35ecc', status: 'modified', additions: 25, deletions: 0 },
    'apps/web/src/ios-input-zoom.browser.spec.ts': { sha: 'b85bad922a160835d1399fe78fde697cb86515be', status: 'added', additions: 204, deletions: 0 },
  }),
});
export function matchesCommercialIphoneDiff(compare: any, base: string, candidate: string): boolean {
  return base === COMMERCIAL_IPHONE.baseline && candidate === COMMERCIAL_IPHONE.candidate
    && compare?.base_commit?.sha === base && compare?.merge_base_commit?.sha === base
    && compare.status === 'ahead' && compare.ahead_by === 1 && compare.behind_by === 0 && compare.total_commits === 1
    && Array.isArray(compare.commits) && compare.commits.length === 1 && compare.commits[0]?.sha === candidate
    && Array.isArray(compare.files) && compare.files.length === 2
    && Object.entries(COMMERCIAL_IPHONE.files).every(([path, expected]) => compare.files.filter((f: any) => f && typeof f === 'object' && !Array.isArray(f) && f.filename === path && !f.previous_filename && Object.entries(expected).every(([key, value]) => f[key] === value)).length === 1);
}
