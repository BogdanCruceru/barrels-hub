// Source classification is a risk signal, never a compatibility attestation.
import { isTrustedGitHubCompatibility } from './github-compatibility-evidence';
const object = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);
const sha = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{40}$/.test(v);
const uuid = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
type Category = "CSS" | "REACT_UI" | "WEB_LOGIC";
type Classification = Readonly<{ status: "BEHAVIOR" | "SENSITIVE" | "UNSUPPORTED" | "UNKNOWN"; reason: "COMPATIBILITY_TESTS_REQUIRED" | "SENSITIVE_SOURCE_CHANGE" | "UNSUPPORTED_SOURCE_CHANGE" | "INCOMPLETE_DIFF"; categories: readonly Category[]; requestFormScope: 'BASIC_CREATION' | 'NOT_COVERED'; authorizedToDeploy: false }>;
const result = (status: Classification["status"], reason: Classification["reason"], categories: Category[] = [], form = false): Classification => Object.freeze({ status, reason, categories: Object.freeze([...new Set(categories)].sort()), requestFormScope: form ? 'BASIC_CREATION' : 'NOT_COVERED', authorizedToDeploy: false });

/** Receives the complete authenticated comparison's files; emits no source or paths. */
export function classifyDevtestWebBehavior(files: unknown): Classification {
  if (!Array.isArray(files) || !files.length || files.length >= 300) return result("UNKNOWN", "INCOMPLETE_DIFF");
  const seen = new Set<string>(), categories: Category[] = [];
  let sensitive = false, unsupported = false, form = false, formCovered = true;
  for (const f of files) {
    if (!object(f) || typeof f.filename !== "string" || f.filename.length > 1024 || /[\\\x00-\x1f\x7f]/.test(f.filename) || f.filename.split("/").some((p: string) => !p || p === "." || p === "..") || seen.has(f.filename) || !["added", "modified", "removed"].includes(f.status)) return result("UNKNOWN", "INCOMPLETE_DIFF");
    seen.add(f.filename);
    const path = f.filename;
    if (/(?:^|\/)(?:api(?:[.\/_-]|$)|auth|login|logout|sign[-_]?in|session|renewable|permissions?|roles?|access|config|management[-_.]?scope|service[-_.]?worker|sw(?:[.\/_-]|$)|pwa|credentials?|password)/i.test(path)) sensitive = true;
    if (!path.startsWith("apps/web/src/") || !/\.(?:css|tsx|ts)$/.test(path) || /(?:^|\/)(?:test|__tests__)(?:\/|$)|\.(?:test|spec)\./.test(path) || f.status === "removed") { unsupported = true; continue; }
    categories.push(path.endsWith(".css") ? "CSS" : path.endsWith(".tsx") ? "REACT_UI" : "WEB_LOGIC");
    // Auth/session/client transport, authorization and persistent offline state
    // require a specific policy even if some tests are eventually available.
    if (typeof f.patch !== "string" || f.patch.length > 256000 || !Number.isSafeInteger(f.additions) || f.additions < 0 || !Number.isSafeInteger(f.deletions) || f.deletions < 0) return result("UNKNOWN", "INCOMPLETE_DIFF");
    const lines = f.patch.split("\n"), added = lines.filter((l: string) => l.startsWith("+")), deleted = lines.filter((l: string) => l.startsWith("-"));
    if (added.length !== f.additions || deleted.length !== f.deletions || added.length + deleted.length === 0) return result("UNKNOWN", "INCOMPLETE_DIFF");
    const changed = [...added, ...deleted].join("\n");
    if (!path.endsWith('.css')) {
      if (path === 'apps/web/src/CreateRequestPage.tsx') {
        form = true;
        // Only basic unassigned creation is covered, not the other subflows.
        if (/photo|attachment|assignee|division|dueAt|deadline|recommend|management|executive|auth|token|location|kind|idempotency|crypto|fetch|XMLHttpRequest|WebSocket|navigator|window|document|import|export|navigate/i.test(changed)) formCovered = false;
      } else formCovered = false;
    }
    // Conservative signals only. Absence never proves safety or data neutrality.
    if (/\b(?:authorization|permissions?|roles?|managementScope|locationIds|isAdmin|access_token|refresh_token|password|supabase|localStorage|sessionStorage|indexedDB|eval)\b|document\s*\.\s*cookie|navigator\s*\.\s*serviceWorker|dangerouslySetInnerHTML|\.innerHTML|new\s+Function|import\s*\(|\bVITE_[A-Z_]+|\/(?:auth|login|logout|session|refresh)(?:[/'"?]|$)|@import|url\s*\(|https?:\/\//i.test(changed)) sensitive = true;
  }
  if (sensitive) return result("SENSITIVE", "SENSITIVE_SOURCE_CHANGE", categories);
  if (unsupported) return result("UNSUPPORTED", "UNSUPPORTED_SOURCE_CHANGE", categories);
  return result("BEHAVIOR", "COMPATIBILITY_TESTS_REQUIRED", categories, form && formCovered);
}

/** Binding diagnostics only: successful local tests or caller assertions cannot
 * turn this result into a release capability. Only the fixed Actions collector can supply test evidence. */
export function assessDevtestBehaviorEvidence(diff: Record<string, any>, candidate: string, api: { id: string; sha: string }, now = Date.now()) {
  const classification = diff.webBehavior as Classification | undefined;
  let reason = "WEB_BEHAVIOR_TEST_EVIDENCE_MISSING";
  if (!sha(candidate) || !sha(api.sha) || !uuid(api.id) || diff.candidateSha !== candidate || diff.apiSourceSha !== api.sha || diff.apiSourceDeploymentId !== api.id) reason = "WEB_BEHAVIOR_BINDING_MISMATCH";
  else if (diff.apiSourceParity !== "MATCH") reason = "WEB_BEHAVIOR_API_SOURCE_UNVERIFIED";
  else if (diff.reviewedBuildInputs !== "MATCH") reason = "WEB_BEHAVIOR_BUILD_INPUTS_UNVERIFIED";
  else if (classification?.status === "SENSITIVE") reason = "WEB_BEHAVIOR_SENSITIVE_CHANGE";
  else if (classification?.status === "UNSUPPORTED") reason = "WEB_BEHAVIOR_UNSUPPORTED_CHANGE";
  else if (classification?.status !== "BEHAVIOR") reason = "WEB_BEHAVIOR_DIFF_UNVERIFIED";
  const proof = diff.compatibility;
  let verified = false, formVerified = false;
  if (reason === 'WEB_BEHAVIOR_TEST_EVIDENCE_MISSING' && proof) {
    if (!isTrustedGitHubCompatibility(proof)) reason = 'WEB_BEHAVIOR_EVIDENCE_UNTRUSTED';
    else if (proof.candidateSha !== candidate || proof.apiSha !== api.sha) reason = 'WEB_BEHAVIOR_BINDING_MISMATCH';
    else if (Date.parse(proof.observedAt) > now) reason = 'WEB_BEHAVIOR_EVIDENCE_TIME_INVALID';
    else if (proof.status !== 'VERIFIED') reason = 'WEB_BEHAVIOR_TEST_EVIDENCE_MISSING';
    else if (classification?.requestFormScope === 'BASIC_CREATION' && proof.coverage.includes('REQUEST_CREATION_BASIC_V1') && (!classification.categories.includes('CSS') || diff.passiveCss === 'VERIFIED')) { verified = true; formVerified = true; reason = 'WEB_BEHAVIOR_REQUEST_FORM_VERIFIED'; }
    else if (classification?.categories.length === 1 && classification.categories[0] === 'CSS' && proof.coverage.includes('CSS_ONLY')) {
      if (diff.passiveCss !== 'VERIFIED') reason = 'WEB_BEHAVIOR_CSS_CONTENT_UNVERIFIED';
      else { verified = true; reason = 'WEB_BEHAVIOR_CSS_COMPATIBILITY_VERIFIED'; }
    } else reason = 'WEB_BEHAVIOR_TEST_COVERAGE_MISSING';
  }
  return Object.freeze({ policyVersion: "DEVTEST_WEB_BEHAVIOR_V1", status: verified ? "VERIFIED" as const : "BLOCKED" as const, reason, evidenceReason: proof?.source === 'GITHUB_ACTIONS' && typeof proof.reason === 'string' && /^[A-Z0-9_]+$/.test(proof.reason) ? proof.reason : null, categories: object(classification) && ["BEHAVIOR", "SENSITIVE", "UNSUPPORTED", "UNKNOWN"].includes(classification.status) && Array.isArray(classification.categories) ? Object.freeze(classification.categories.filter(c => ["CSS", "REACT_UI", "WEB_LOGIC"].includes(c))) : Object.freeze([]), candidateSha: sha(candidate) ? candidate : null, apiSha: sha(api.sha) ? api.sha : null, apiDeploymentId: uuid(api.id) ? api.id : null, compatibilityEvidence: verified ? "AUTHENTICATED_GITHUB_ACTIONS" as const : "AUTHENTICATED_GITHUB_ACTIONS_REQUIRED" as const, reportDigest: verified ? proof.reportDigest : null, recovery: verified ? formVerified ? "REQUEST_FORM_EXISTING_API_WEB_ROLLBACK" as const : "CSS_ONLY_WEB_ROLLBACK_POLICY" as const : "WEB_ROLLBACK_PENDING_COMPATIBILITY_AND_DATA_EFFECT_EVIDENCE" as const, authorizedToDeploy: false as const });
}

/** One bounded passive declaration in an existing legacy stylesheet. */
export function isDevtestCatalogAccentDelta(baseline: string, candidate: string): boolean {
  const block = /^\.inbox-communications \{\r?\n(?: {2}[^\r\n{}]+\r?\n)*? {2}border-inline-start: [1-8]px solid var\(--comm-accent\);\r?\n(?: {2}[^\r\n{}]+\r?\n)*?\}$/gm;
  const declaration = /^ {2}border-inline-start: [1-8]px solid var\(--comm-accent\);$/m;
  const [before, ...earlierDuplicates] = baseline.matchAll(block);
  const [after, ...laterDuplicates] = candidate.matchAll(block);
  if (!before || !after || earlierDuplicates.length || laterDuplicates.length) return false;
  const original = before[0].match(declaration)?.[0], replacement = after[0].match(declaration)?.[0];
  return !!original && !!replacement && original !== replacement && isPassiveCandidateCss(replacement) &&
    before[0].replace(original, replacement) === after[0] && baseline.replace(before[0], after[0]) === candidate;
}

/** A passive update can replace literal values on existing declarations.
 * The rest of both complete files must match, including any legacy resource loads. */
export function isPassiveCssValueDelta(before: string, after: string) {
  const oldLines = before.split("\n"), newLines = after.split("\n");
  if (oldLines.length !== newLines.length || before === after) return false;
  const declaration = /^(\s*(?:(?:padding|margin|gap|border-width|border-(?:top|right|bottom|left|inline-start|inline-end)-width|border-radius|font-size|line-height|letter-spacing)|(?:color|background-color|border-color))\s*:\s*)([^;]+)(;\s*)$/;
  const dimension = /^(?:0|[0-9]{1,3}(?:\.[0-9]{1,3})?(?:px|rem|em|%)?)(?: +(?:0|[0-9]{1,3}(?:\.[0-9]{1,3})?(?:px|rem|em|%)?)){0,3}$/;
  const color = /^#[a-fA-F0-9]{3}(?:[a-fA-F0-9]{3})?$/;
  return oldLines.every((line, index) => {
    const next = newLines[index]!;
    if (line === next) return true;
    const old = declaration.exec(line), replacement = declaration.exec(next);
    if (!old || !replacement || old[1] !== replacement[1] || old[3] !== replacement[3]) return false;
    const allowed = /color\s*:\s*$/.test(old[1]!) ? color : dimension;
    return allowed.test(old[2]!.trim()) && allowed.test(replacement[2]!.trim());
  });
}

/** Complete candidate CSS blobs, not patches. Reject ambiguous encodings,
 * resource loads, executable legacy CSS and all escapes/comments (which can
 * disguise tokens). This class cannot add JavaScript or API/data writes. */
export function isPassiveCandidateCss(text: unknown): boolean {
  if (typeof text !== 'string' || text.length === 0 || text.length > 256000 || /[^\x09\x0a\x0d\x20-\x7e]|\\|\/\*|\*\/|\burl\s*\(|@import|\bexpression\s*\(|\bbehavior\s*:|-moz-binding|<|>/i.test(text)) return false;
  const passive = new Set(['var', 'calc', 'min', 'max', 'clamp', 'rgb', 'rgba', 'hsl', 'hsla', 'linear-gradient', 'radial-gradient', 'conic-gradient', 'repeating-linear-gradient', 'repeating-radial-gradient', 'repeat', 'minmax', 'fit-content', 'translate', 'translatex', 'translatey', 'translate3d', 'scale', 'scalex', 'scaley', 'rotate', 'rotatex', 'rotatey', 'matrix', 'matrix3d', 'cubic-bezier', 'steps', 'not', 'is', 'where', 'has', 'nth-child', 'nth-of-type']);
  return [...text.matchAll(/([a-z_-][a-z0-9_-]*)\s*\(/gi)].every(match => passive.has(match[1]!.toLowerCase()));
}
