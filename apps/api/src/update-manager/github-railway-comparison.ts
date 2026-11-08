/** Offline, untrusted comparisons. No serialized field can establish provider authenticity. */
export type ComparisonStatus = "BLOCKED" | "UNKNOWN";
export type ObservationSource = "DECLARATION" | "GITHUB_INPUT" | "RAILWAY_INPUT";
export type ComparisonCheck = { id: string; status: ComparisonStatus; source: ObservationSource; reason: string };
export type ComparisonReport = { status: ComparisonStatus; checks: ComparisonCheck[]; authorizedToDeploy: false };
export interface FutureProviderReader<T> { collect(): Promise<T>; }
// An interface does not attest origin. Later adapters need a separately reviewed trust boundary;
// this function accepts no authenticated flag and never returns authenticated evidence.
type O = Record<string, unknown>;
const isObject = (v: unknown): v is O => v !== null && typeof v === "object" && !Array.isArray(v);
const exact = (v: unknown, keys: readonly string[]): v is O => isObject(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const sha = /^[a-f0-9]{40}$/;
/** Shared syntax check only; a matching SHA does not prove origin or authentication. */
export const isFullGitSha = (value: unknown): value is string => typeof value === "string" && sha.test(value);
const repo = /^[1-9][0-9]{0,19}$/;
const instanceId = /^[a-z][a-z0-9_-]{1,63}$/;
const branch = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/;
const isBranch = (v: unknown): boolean => typeof v === "string" && branch.test(v) && !v.endsWith(".") && !v.endsWith("/") && !v.includes("..") && !v.includes("//") && v.split("/").every(x => !x.startsWith(".") && !x.endsWith(".lock"));
const nullable = (v: unknown, test: (v: unknown) => boolean): boolean => v === null || test(v);
const match = (v: unknown, re: RegExp): boolean => typeof v === "string" && re.test(v);
const str = (v: unknown, re: RegExp): boolean => nullable(v, x => match(x, re));
const isBool = (v: unknown) => typeof v === "boolean";
const states = ["SUCCESS", "FAILED", "IN_PROGRESS"];
const serviceKeys = ["serviceId", "repositoryId", "branch", "deployedSha", "deploymentId", "deploymentState"] as const;
const declaredServiceKeys = ["serviceId", "repositoryId", "branch", "expectedDeployedSha"] as const;
const githubServiceKeys = ["repositoryId", "branch", "headSha"] as const;
const record = (v: unknown, keys: readonly string[], kind: "declared" | "github" | "railway"): boolean => {
  if (v === null) return true;
  if (!exact(v, keys)) return false;
  if (!str(v.repositoryId, repo) || !nullable(v.branch, isBranch)) return false;
  if (kind === "declared") return str(v.serviceId, uuid) && str(v.expectedDeployedSha, sha);
  if (kind === "github") return str(v.headSha, sha);
  return str(v.serviceId, uuid) && str(v.deployedSha, sha) && str(v.deploymentId, uuid) && nullable(v.deploymentState, x => typeof x === "string" && states.includes(x));
};
const blocked = (reason: string): ComparisonReport => ({ status: "BLOCKED", checks: [{id:"input",status:"BLOCKED",source:"DECLARATION",reason}], authorizedToDeploy:false });
export function compareGitHubRailway(input: unknown): ComparisonReport {
  if (!exact(input,["declaration","github","railway"])) return blocked("invalid_envelope");
  const {declaration:d,github:g,railway:r} = input;
  if (!exact(d,["instanceId","projectId","environmentId","api","web"]) || !str(d.instanceId,instanceId) || !str(d.projectId,uuid) || !str(d.environmentId,uuid) || !record(d.api,declaredServiceKeys,"declared") || !record(d.web,declaredServiceKeys,"declared")) return blocked("invalid_declaration");
  if (g !== null && (!exact(g,["api","web"]) || !record(g.api,githubServiceKeys,"github") || !record(g.web,githubServiceKeys,"github"))) return blocked("invalid_github_input");
  if (r !== null && (!exact(r,["projectId","environmentId","api","web","stagedChanges"]) || !str(r.projectId,uuid) || !str(r.environmentId,uuid) || !record(r.api,serviceKeys,"railway") || !record(r.web,serviceKeys,"railway") || !nullable(r.stagedChanges,isBool))) return blocked("invalid_railway_input");
  const checks: ComparisonCheck[]=[];
  const add=(id:string,status:ComparisonStatus,source:ObservationSource,reason:string)=>checks.push({id,status,source,reason});
  const equal=(id:string,a:unknown,b:unknown,source:ObservationSource,caseInsensitive=false)=>{
    if (a === null || a === undefined || b === null || b === undefined) {add(id,"UNKNOWN",source,"missing_input");return;}
    const same=caseInsensitive ? String(a).toLowerCase()===String(b).toLowerCase() : a===b;
    add(id,same?"UNKNOWN":"BLOCKED",source,same?"matching_unverified_declarations":"mismatch");
  };
  const rd=isObject(r)?r:undefined, gd=isObject(g)?g:undefined;
  add("instance", "UNKNOWN", "DECLARATION", d.instanceId ? "present_unverified" : "missing_input");
  equal("railway.project",d.projectId,rd?.projectId,"RAILWAY_INPUT",true);
  equal("railway.environment",d.environmentId,rd?.environmentId,"RAILWAY_INPUT",true);
  add("railway.staged",rd?.stagedChanges===true?"BLOCKED":"UNKNOWN","RAILWAY_INPUT",rd?.stagedChanges===true?"staged_changes":"missing_or_unverified");
  for(const role of ["api","web"] as const){
    const expected=isObject(d[role])?d[role]:undefined;
    const deployment=isObject(rd?.[role])?rd[role]:undefined;
    const git=isObject(gd?.[role])?gd[role]:undefined;
    equal(role+".service",expected?.serviceId,deployment?.serviceId,"RAILWAY_INPUT",true);
    equal(role+".railway-repository",expected?.repositoryId,deployment?.repositoryId,"RAILWAY_INPUT");
    equal(role+".github-repository",expected?.repositoryId,git?.repositoryId,"GITHUB_INPUT");
    equal(role+".railway-branch",expected?.branch,deployment?.branch,"RAILWAY_INPUT");
    equal(role+".github-branch",expected?.branch,git?.branch,"GITHUB_INPUT");
    equal(role+".providers-repository",git?.repositoryId,deployment?.repositoryId,"GITHUB_INPUT");
    equal(role+".providers-branch",git?.branch,deployment?.branch,"GITHUB_INPUT");
    equal(role+".deployed-sha",expected?.expectedDeployedSha,deployment?.deployedSha,"RAILWAY_INPUT");
    add(role+".deployment-id","UNKNOWN","RAILWAY_INPUT",deployment?.deploymentId?"present_unverified":"missing_input");
    add(role+".deployment-state",deployment?.deploymentState && deployment.deploymentState!=="SUCCESS"?"BLOCKED":"UNKNOWN","RAILWAY_INPUT",deployment?.deploymentState==="FAILED"?"failed":deployment?.deploymentState==="IN_PROGRESS"?"in_progress":"missing_or_unverified");
    add(role+".head-vs-deployed","UNKNOWN","GITHUB_INPUT",!git?.headSha || !deployment?.deployedSha?"missing_input":git.headSha===deployment.deployedSha?"equal_unverified":"different_not_a_failure_by_itself");
  }
  const api=isObject(rd?.api)?rd.api:undefined, web=isObject(rd?.web)?rd.web:undefined;
  const declaredApi=isObject(d.api)?d.api:undefined, declaredWeb=isObject(d.web)?d.web:undefined;
  for (const [id,first,second] of [["declared-service-collision",declaredApi?.serviceId,declaredWeb?.serviceId],["observed-service-collision",api?.serviceId,web?.serviceId]] as const) {
    add(id,first && second && String(first).toLowerCase()===String(second).toLowerCase()?"BLOCKED":"UNKNOWN", id === "observed-service-collision" ? "RAILWAY_INPUT" : "DECLARATION",first && second && String(first).toLowerCase()===String(second).toLowerCase()?"duplicate_service":"missing_or_unverified");
  }
  add("deployment-id-collision", api?.deploymentId && web?.deploymentId && String(api.deploymentId).toLowerCase() === String(web.deploymentId).toLowerCase() ? "BLOCKED" : "UNKNOWN", "RAILWAY_INPUT", api?.deploymentId && web?.deploymentId && String(api.deploymentId).toLowerCase() === String(web.deploymentId).toLowerCase() ? "duplicate_deployment" : "missing_or_unverified");
  add("api-vs-web","UNKNOWN","RAILWAY_INPUT",!api?.deployedSha || !web?.deployedSha?"missing_input":api.deployedSha===web.deployedSha?"equal_unverified":"different_not_a_failure_by_itself");
  add("provenance","UNKNOWN","DECLARATION","all_inputs_untrusted_no_provider_attestation");
  return {status:checks.some(c=>c.status==="BLOCKED")?"BLOCKED":"UNKNOWN",checks,authorizedToDeploy:false};
}
