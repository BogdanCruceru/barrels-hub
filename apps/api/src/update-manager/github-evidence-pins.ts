// Reviewed verifier inputs, independent of future release-candidate SHAs.
// Regenerated only when the trusted test definition/toolchain changes.
export const DEVTEST_EVIDENCE_TREES = Object.freeze({
  'apps/web': 'bb296bfe1dfa378cc159c477e62e9c2c25b7f607',
  'packages/contracts': 'e17b1f3fd2605566119122c0a3aed7a1260973b5',
});
export const DEVTEST_EVIDENCE_FILES: Readonly<Record<string, string>> = Object.freeze({
  ".github/workflows/devtest-web-compatibility.yml": "830caa1e046453718aaffa2dbd9242e2499fb6bf08113a5a26261e79dff40500",
  "tools/devtest-web-evidence/check-vitest.mjs": "792809780223dd1dd8c9728cdd27281e7eba1b5a6a029f016f2aef6eb0897c47",
  "tools/devtest-web-evidence/container-runner.mjs": "d3c8c7097e37cf6242fda28afe7ab5ae22fd06ab2358ddb1d06c6cb46db85ca7",
  "tools/devtest-web-evidence/Dockerfile": "b74be1e66e1fa39b2c42bde381b24ff15e2993f7e84100d6b28084eb392b22c1",
  "tools/devtest-web-evidence/local-run.mjs": "eedf4d26eceb9020f99e54c6b59d38706f741567ea47dbc596af6c1e591ff80f",
  "tools/devtest-web-evidence/policy.json": "17ea3c643052718aedf90a246c491b24a785cc1b587d6c00c3d5a4470d347088",
  "tools/devtest-web-evidence/probe.mjs": "59bf1c893cc893965b6b00dc72ed6b4b8b418e5dbc4646e635598efbbb6feeba",
  "tools/devtest-web-evidence/run.mjs": "515383fad6017a2313250361561eadccc3d0195d6bb72f55872f48164674d07a",
  "tools/devtest-web-evidence/sandbox.sh": "7165b096ab4cb42799e77e34793de31d36044eda58bf4b8d335c0b4172921af7",
  "tools/devtest-web-evidence/server.spec.ts": "79fcaaa98852a76f00d4bf3ad0fa914a8970ccfb6309925e3146d9c2aef22773",
  "package.json": "081e9ebd9f56c5c39207dad8f6a351a590391408c69f8808cf35e1dad3c95dac",
  "pnpm-lock.yaml": "a131ef78404dec89a8b7b6d15039bb4da4b5c0d5e2afd08f2bf46e6e35558e42",
  "pnpm-workspace.yaml": "0d124dbd609864cf7cb3b1338204430a38aa5148d7a6242d1e6231808fb34dfe",
  "tsconfig.base.json": "3b5146e1d274286bf73985426e41886257d25ee04d7d811ecd3dea3a11d1aa0c",
  "apps/api/package.json": "bdbca898f5ed8f8926c87175160f7e4460b0bbf6c7830fbd9fca7d87b457e47b"
});

export const DEVTEST_CSS_PILOT_EVIDENCE_FILES: Readonly<Record<string, string>> = Object.freeze({
  ...DEVTEST_EVIDENCE_FILES,
  ".github/workflows/devtest-web-compatibility.yml": "33d789f25bf97799836693654f3eb3a8cf8465eb03a107e2b408e5130f69ecd2",
  "tools/devtest-web-evidence/run.mjs": "f92d1d3c8c105b215594a3a351992a4348aecea145e75e39a71f9feda2bfc607",
});

export const DEVTEST_CSS_FIXTURE_EVIDENCE_FILES: Readonly<Record<string, string>> = Object.freeze({
  ...DEVTEST_CSS_PILOT_EVIDENCE_FILES,
  ".github/workflows/devtest-web-compatibility.yml": "521650d8cbd63766c00eefdfff1cc9cfff3e926a07d4bdc1f527199ad8cf923b",
});

export const DEVTEST_CSS_FIXTURE_EVIDENCE_TREES = Object.freeze({
  ...DEVTEST_EVIDENCE_TREES,
  'apps/web': '524183ad7817ee2e815eec3933a496b32573c4f3',
});

export const DEVTEST_V23_LEGACY_EVIDENCE_FILES: Readonly<Record<string, string>> = Object.freeze({
  ...DEVTEST_CSS_PILOT_EVIDENCE_FILES,
  ".github/workflows/devtest-web-compatibility.yml": "89deb640670daff9d92c15ed414d4c9bfc6b41326aa5d9479c8e0d3ddfbf38a9",
});

export const DEVTEST_V23_CSS_EVIDENCE_FILES: Readonly<Record<string, string>> = Object.freeze({
  ...DEVTEST_V23_LEGACY_EVIDENCE_FILES,
  "Caddyfile": "b5dea5b0bd46284c6fd5eff3015eb78c67004012b088eaf0c4df2f663a9d10f0",
  "Dockerfile.web": "d87c64d95f553557bd3a654281d4471d4c8f742e992ac83072c010249d0f7068",
  "tools/devtest-web-evidence/first-administrator.integration.spec.ts": "3a4f1fb81aeb1243d6df24e85b2e13492416b00d815bd0fc10a258287f1b00bc",
  "tools/devtest-web-evidence/run.mjs": "3392cf7bf85f12a56951b230b880b020ac9008448cd46b36ff966cb7fcbd307b",
  "tools/devtest-web-evidence/sandbox.sh": "ba0becaa85bbe20019b55ac2a05e8ba2e33fcbe43c55f6cb726f0b8a58b6cbd8",
});

export const DEVTEST_V23_CSS_EVIDENCE_TREES = Object.freeze({
  'apps/web': 'd254197437cdd7aa1b5b18c63e25edb6e278f9d5',
  'packages/contracts': 'b06c90545a68c2286a0927a478636867ab0e3bcc',
});
