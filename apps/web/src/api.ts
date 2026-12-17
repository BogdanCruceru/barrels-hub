import { attachmentUploadReceipt, pwaOperations } from "./pwa-update-safety";
import { brand } from "./brand";
import {
  aiHelpAnalyticsSchema, aiHelpCatalogSchema, aiHelpFeedbackResponseSchema, aiHelpPreferencesUpdateSchema,
  aiHelpReplySchema, aiHelpRevalidationResponseSchema,
  aiHelpSavedListSchema, aiHelpSavedOpenSchema, aiHelpSavedSummarySchema,
  type AiHelpFeedbackUpdate, type AiHelpPreferences, type AiHelpQuestion, type AiHelpRevalidation, type AiHelpScreen, type AiHelpSavedWrite,
} from "@barrels/contracts";
import type { ManagerialWorkloadItemDto, TaskAssignmentNotificationDto } from "@barrels/contracts";
import type { TaskJustificationContextDto, TaskJustificationNotificationDto, ReviewTaskJustificationInput } from "@barrels/contracts";
import { problemAssignmentOptionsSchema } from "@barrels/contracts";
import type {
  AttentionBadgeDto,
  AttentionOverviewDto,
  RequestReportExportQuery,
  RequestReportQuery,
  RequestReportPage,
  RequestReporterOption,
  AdminCreateDivisionInput,
  AdminCreateLocationDivisionInput,
  AdminCreateLocationInput,
  AdminCreateUserInput,
  AdminCreateUserManagementScopeInput,
  AdminCreateUserMembershipInput,
  AdminDivisionDto,
  AdminLocationDto,
  AdminSetTaskResponsibleDivisionInput,
  AdminTaskResponsibleDivisionOptionsDto,
  AdminTaskResponsibleDivisionResultDto,
  AdminUpdateDivisionInput,
  AdminUpdateLocationInput,
  AdminUpdateUserInput,
  AdminUserDto,
  AdminUserAccessStateDto,
  AdminOrganizationPersonDto,
  AdminUserManagementScopeDto,
  AdminUserMembershipDto,
  AssignmentDecisionInput,
  AttachmentDto,
  AuthPrincipal,
  TaskReassignmentReconciliationInput,
  TaskReassignmentReconciliationResultDto,
  CreateLinkedApprovalInput,
  LinkedApprovalDecisionInput,
  LinkedApprovalDto,
  CreateWorkRequestInput,
  CreateWorkRequestResultDto,
  DirectAssignmentInput,
  DirectoryUserDto,
  InitiateAttachmentResponseDto,
  LocationDivisionDto,
  LoginInput,
  LoginResult,
  ManagerNotificationDto,
  ManagerNotificationSummaryDto,
  ProblemAssignmentOptionsDto,
  ProblemTriageCommand,
  ProblemTriageDetailDto,
  ProblemTriageReceiptDto,
  PushConfigurationDto,
  PushSubscriptionEndpointInput,
  PushSubscriptionInput,
  PushSubscriptionResultDto,
  PushSubscriptionStatusDto,
  RequestAttachmentInitiationInput,
  ReviewDecisionInput,
  SignedDownloadResponseDto,
  TaskAdminClosureInput,
  TaskAssignmentAssigneeOptionDto,
  TaskAssignmentDivisionOptionDto,
  TaskAttachmentInitiationInput,
  TaskBlockageEpisodeDto,
  TaskBlockageReviewInput,
  TaskDto,
  TaskFilterCatalogDto,
  TaskFollowUpInput,
  TaskFollowUpOptionsDto,
  TaskFollowUpResultDto,
  TaskManagerClarificationInput,
  TaskOperationalHistoryEntryDto,
  TaskReassignmentInput,
  TaskReportAssigneeOptionDto,
  TaskReportAssigneeOptionsQuery,
  TaskReportExportQuery,
  TaskReportPreviewDto,
  TaskReportPreviewQuery,
  TaskResumePlanDecisionInput,
  TaskResumePlanDecisionResultDto,
  TaskResumePlanDto,
  TaskSummaryDto,
  TaskTransitionInput,
  TaskVerificationInput,
  ConversationCorrectionInput,
  TaskTimelineDto,
  WorkRequestDto,
} from "@barrels/contracts";

const apiUrl = import.meta.env.VITE_API_URL ?? "http://localhost:3000/api/v1";
const renewableApiUrl = "/api/v1";

export type ReleaseCompatibility = "checking" | "ready" | "maintenance" | "incompatible" | "unavailable";
let releaseCompatibility: ReleaseCompatibility = "checking";
let releaseCheck = 0;
let releaseCheckInFlight: Promise<boolean> | undefined;
let timelineProtocol: boolean | undefined;
let photoProtocol = false;
let attachmentDocuments = false;
let problemAssignmentProtocol = false;
let problemTriageProtocol = false;
let problemTriageWrites = false;
export const supportsProblemAssignment = () => problemAssignmentProtocol;
export const supportsProblemTriage = () => problemTriageProtocol;
export const canWriteProblemTriage = () => problemTriageWrites;
export const supportsAttachmentDocuments = () => attachmentDocuments;
let communicationProtocol=false;
let communicationWrites=false;
export const supportsCommunications=()=>communicationProtocol;
export const canWriteCommunications=()=>communicationProtocol && communicationWrites;
export const supportsConversationPhotos = () => photoProtocol;
export const supportsTaskTimeline = () => timelineProtocol;
const releaseListeners = new Set<() => void>();
export const getReleaseCompatibility = () => releaseCompatibility;
export function subscribeReleaseCompatibility(listener: () => void): () => void {
  releaseListeners.add(listener); return () => { releaseListeners.delete(listener); };
}
export function recoveryInstance(): string {
  const url = new URL(apiUrl, window.location.href);
  if (url.username || url.password || url.search || url.hash) throw new Error("Unsafe API context");
  return url.href.replace(/\/$/, "");
}
export function checkReleaseCompatibility({ fresh = false }: { fresh?: boolean } = {}): Promise<boolean> {
  if (!fresh && releaseCheckInFlight) return releaseCheckInFlight;
  const version = ++releaseCheck;
  const pending = Promise.resolve().then(() => runReleaseCheck(version)).finally(() => {
    if (releaseCheckInFlight === pending) releaseCheckInFlight = undefined;
  });
  releaseCheckInFlight = pending;
  return pending;
}

async function runReleaseCheck(version: number): Promise<boolean> {
  if (version !== releaseCheck) return false;
  const publish = (state: ReleaseCompatibility) => {
    if (version !== releaseCheck) return;
    if (state !== "ready") {
      timelineProtocol = undefined; photoProtocol=false; attachmentDocuments=false; communicationProtocol=false;communicationWrites=false;
      problemAssignmentProtocol=false;problemTriageProtocol=false;problemTriageWrites=false;
    }
    releaseCompatibility = state; for (const listener of releaseListeners) listener();
  };
  // Retain the last known warning while a recovery check is in progress.
  if (releaseCompatibility === "checking") publish("checking");
  const abort = new AbortController(), timer = setTimeout(() => abort.abort(), 8_000);
  try {
    const response = await fetch(`${apiUrl}/health/ready`, {cache:"no-store", signal:abort.signal});
    if (!response.ok) { publish(response.status === 503 ? "maintenance" : response.status === 404 ? "incompatible" : "unavailable"); return false; }
    const value = await response.json();
    const compatible = value?.status === "ready" && value.protocols?.reassignment === "reassign-v19-uuid-v1" && value.protocols?.reconciliation === "reassignment-terminal-v1";
    if (version===releaseCheck) {communicationProtocol=compatible && value.protocols?.communications==="communications-v23";communicationWrites=value.protocols?.communicationWrites===true;}
    if (version === releaseCheck) photoProtocol = compatible && value.protocols?.conversationPhotos === "photos-v22";
    if (version === releaseCheck) attachmentDocuments = compatible && value.protocols?.attachmentDocuments === "pdf-v24";
    if (version === releaseCheck) timelineProtocol = compatible && value.protocols?.taskTimeline === "timeline-correction-v1";
    if (version === releaseCheck) problemAssignmentProtocol = compatible && value.protocols?.problemAssignment === "scoped-report-assignment-v1";
    if (version === releaseCheck) {
      problemTriageProtocol = compatible && value.protocols?.problemTriage === "routed-problems-v1";
      problemTriageWrites = problemTriageProtocol && value.protocols?.problemTriageWrites === true;
    }
    publish(compatible ? "ready" : "incompatible");
    return version === releaseCheck && compatible;
  } catch { publish("unavailable"); return false; }
  finally { clearTimeout(timer); }
}
export function startReleaseChecks(): () => void {
  const check = () => { void checkReleaseCompatibility(); };
  const visibility = () => { if (document.visibilityState === "visible") check(); };
  check();
  const recoveryTimer = window.setInterval(() => {
    if (document.visibilityState === "visible" && releaseCompatibility !== "ready") check();
  }, 30_000);
  window.addEventListener("pageshow", check); window.addEventListener("focus", check); window.addEventListener("online", check);
  document.addEventListener("visibilitychange", visibility);
  return () => {
    window.clearInterval(recoveryTimer);
    window.removeEventListener("pageshow", check); window.removeEventListener("focus", check); window.removeEventListener("online", check);
    document.removeEventListener("visibilitychange", visibility);
  };
}

let unauthorizedHandler: ((rejectedToken: string) => void) | undefined;
let tokenRenewalHandler: ((rejectedToken: string) => Promise<string | null>) | undefined;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly stableCode?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function setUnauthorizedHandler(
  handler: ((rejectedToken: string) => void) | undefined,
): () => void {
  unauthorizedHandler = handler;
  return () => {
    if (unauthorizedHandler === handler) unauthorizedHandler = undefined;
  };
}

export function setTokenRenewalHandler(
  handler: ((rejectedToken: string) => Promise<string | null>) | undefined,
): () => void {
  tokenRenewalHandler = handler;
  return () => {
    if (tokenRenewalHandler === handler) tokenRenewalHandler = undefined;
  };
}

export interface LocationDto {
  id: string;
  code: string;
  name: string;
}

function replaceBearer(options: RequestInit, token: string): RequestInit {
  const headers = new Headers(options.headers);
  headers.set("Authorization", `Bearer ${token}`);
  return { ...options, headers };
}

async function request<T>(
  path: string,
  options: RequestInit & { pwaReceipt?: string } = {},
  baseUrl = apiUrl,
  mayRenew = true,
  decode: (response: Response) => Promise<T> = (response) => response.json() as Promise<T>,
): Promise<T> {
  const { pwaReceipt, ...http } = options;
  const trackedMethod=path==="/communications/preview" || path==="/push/subscriptions/status" ? "GET" : http.method ?? "GET";
  return pwaOperations.run(trackedMethod, () => performRequest(path, http, baseUrl, mayRenew, decode), pwaReceipt);
}

async function performRequest<T>(path: string, options: RequestInit, baseUrl: string, mayRenew: boolean,
  decode: (response: Response) => Promise<T>): Promise<T> {
  const requestUrl = `${baseUrl}${path}`;
  const response = await fetch(requestUrl, options);
  if (!response.ok) {
    // Subresource/action denials are local: approvals, writes and attachments can
    // require more permission than Task read. Only a Task-list revalidation can
    // decide which cached Tasks must disappear; never infer it from this status.
    const error: unknown = await response.json().catch(() => ({ message: "Cererea a eșuat." }));
    const payload =
      typeof error === "object" && error !== null ? (error as Record<string, unknown>) : undefined;
    const fields = payload?.fields;
    const fieldMessages =
      typeof fields === "object" && fields !== null
        ? Object.values(fields as Record<string, string[]>)
            .flat()
            .join(" ")
        : undefined;
    const rawMessage = payload?.message;
    const message =
      fieldMessages ||
      (Array.isArray(rawMessage)
        ? rawMessage.filter((item): item is string => typeof item === "string").join(" ")
        : typeof rawMessage === "string"
          ? rawMessage
          : undefined);
    const rawStableCode = payload?.error;
    const stableCode =
      typeof rawStableCode === "string" && /^[a-z][a-z0-9_]{0,79}$/.test(rawStableCode)
        ? rawStableCode
        : undefined;
    const authorization = new Headers(options.headers).get("Authorization") ?? "";
    const bearerMatch = /^Bearer\s+(.+)$/i.exec(authorization);
    const rejectedToken = bearerMatch?.[1];
    if (response.status === 401 && stableCode === "auth_invalid" && rejectedToken) {
      if (mayRenew && tokenRenewalHandler) {
        const renewedToken = await tokenRenewalHandler(rejectedToken);
        if (renewedToken) {
          return performRequest<T>(path, replaceBearer(options, renewedToken), baseUrl, false, decode);
        }
      }
      unauthorizedHandler?.(rejectedToken);
    }
    throw new ApiError(stableCode === "task_approval_gate_blocked"
      ? "Taskul nu poate fi finalizat până când aprobările obligatorii sunt soluționate."
      : message || "Cererea a eșuat.", response.status, stableCode);
  }
  if (response.status === 204) return undefined as T;
  return decode(response);
}

export function communicationApi<T>(token:string,path:string,body?:unknown,receipt?:string,signal?:AbortSignal) {
  return request<T>("/communications"+path,{...authorized(token,{method:body===undefined?"GET":"POST",body:body===undefined?undefined:JSON.stringify(body),signal}),pwaReceipt:receipt});
}

export function getAiHelpCatalog(token: string, screen: AiHelpScreen, signal: AbortSignal, personalize = false) {
  const query = `screen=${screen}&operational=1&proof=1&objectives=1&basis=1&v11=1&selections=1&saved=1&semantic=1` +
    (personalize ? "&personalization=1" : "");
  return performRequest("/help/catalog?" + query, authorized(token, { signal, cache: "no-store" }), apiUrl, true,
    async response => aiHelpCatalogSchema.parse(await response.json()));
}

export function putAiHelpPreferences(token: string, accountId: string, preferences: AiHelpPreferences | null, signal: AbortSignal) {
  return request("/help/preferences", {
    ...authorized(token, { method: "PUT", body: JSON.stringify({ preferences }), signal, cache: "no-store" }),
    pwaReceipt: "ai-help-preferences/" + accountId,
  }, apiUrl, true, async response => aiHelpPreferencesUpdateSchema.parse(await response.json()));
}

export function askAiHelp(token: string, input: AiHelpQuestion, signal: AbortSignal, v11 = false, personalize = false) {
  // AI questions have their own journal and never write operational data.
  const query = new URLSearchParams();
  if (v11) query.set("v11", "1");
  if (personalize) query.set("personalization", "1");
  return performRequest("/help/questions" + (query.size ? "?" + query.toString() : ""), authorized(token, {
    method: "POST", body: JSON.stringify(input), signal, cache: "no-store",
  }), apiUrl, true, async response => aiHelpReplySchema.parse(await response.json()));
}

export function listAiHelpSaved(token: string, signal: AbortSignal) {
  return performRequest("/help/saved", authorized(token, { signal, cache: "no-store" }), apiUrl, true,
    async response => aiHelpSavedListSchema.parse(await response.json()));
}

export function openAiHelpSaved(token: string, id: string, signal: AbortSignal) {
  return performRequest("/help/saved/" + encodeURIComponent(id), authorized(token, { signal, cache: "no-store" }), apiUrl, true,
    async response => aiHelpSavedOpenSchema.parse(await response.json()));
}

function writeAiHelpSaved<T>(token: string, id: string, search: string, options: RequestInit, decode: (response: Response) => Promise<T>) {
  const pwaReceipt = "ai-help-saved/" + id;
  const previouslyUncertain = pwaOperations.isUncertain(pwaReceipt);
  return request("/help/saved/" + encodeURIComponent(id) + search, {
    ...authorized(token, { ...options, cache: "no-store" }), pwaReceipt,
  }, apiUrl, true, decode).catch((error: unknown) => {
    if (error instanceof ApiError && error.stableCode) {
      const rowVerdict = ["ai_help_saved_revision", "ai_help_saved_expired", "ai_help_saved_missing"].includes(error.stableCode);
      const refusedBeforeWrite = ["ai_help_saved_limit", "ai_help_saved_turn_withheld", "ai_help_saved_access_changed"].includes(error.stableCode);
      if (rowVerdict || refusedBeforeWrite && !previouslyUncertain) pwaOperations.confirm(pwaReceipt);
    }
    throw error;
  });
}

export function putAiHelpSaved(token: string, id: string, input: AiHelpSavedWrite, signal: AbortSignal) {
  return writeAiHelpSaved(token, id, "", { method: "PUT", body: JSON.stringify(input), signal },
    async response => aiHelpSavedSummarySchema.parse(await response.json()));
}

export function deleteAiHelpSaved(token: string, id: string, revision: number, signal: AbortSignal) {
  return writeAiHelpSaved(token, id, "?revision=" + revision, { method: "DELETE", signal }, async () => undefined);
}

export function setAiHelpFeedback(token: string, id: string, input: AiHelpFeedbackUpdate, signal: AbortSignal) {
  return request(`/help/answers/${encodeURIComponent(id)}/feedback`, authorized(token, {
    method: "PUT", body: JSON.stringify(input), signal, cache: "no-store",
  }), apiUrl, true, async response => aiHelpFeedbackResponseSchema.parse(await response.json()));
}

export function getAiHelpAnalytics(token: string, days: 7 | 30, signal: AbortSignal) {
  return request(`/admin/ai-analytics?days=${days}`, authorized(token, { signal, cache: "no-store" }),
    apiUrl, true, async response => aiHelpAnalyticsSchema.parse(await response.json()));
}

export function revalidateAiHelp(token: string, input: AiHelpRevalidation, signal: AbortSignal) {
  return performRequest("/help/revalidate", authorized(token, {
    method: "POST", body: JSON.stringify(input), signal, cache: "no-store",
  }), apiUrl, true, async response => aiHelpRevalidationResponseSchema.parse(await response.json()));
}
function authorized(token: string, options: RequestInit = {}): RequestInit {
  return {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...options.headers,
    },
  };
}

export function login(input: LoginInput): Promise<LoginResult> {
  return request<LoginResult>("/auth/login", {
    body: JSON.stringify(input),
    headers: { "Content-Type": "application/json" },
    method: "POST",
  });
}

function renewableRequest<T>(path: string, options: RequestInit): Promise<T> {
  return request<T>(
    path,
    {
      ...options,
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        "X-Barrels-Session": "renewable-v1",
        ...options.headers,
      },
    },
    renewableApiUrl,
    false,
  );
}

export function loginRenewable(input: LoginInput): Promise<LoginResult> {
  return renewableRequest<LoginResult>("/auth/login", {
    body: JSON.stringify(input),
    method: "POST",
  });
}

export function refreshRenewable(): Promise<{ accessToken: string }> {
  return renewableRequest<{ accessToken: string }>("/auth/refresh", {
    body: "{}",
    method: "POST",
  });
}

export function logoutRenewable(): Promise<void> {
  return renewableRequest<void>("/auth/logout", {
    body: "{}",
    method: "POST",
  });
}

export function getMe(token: string): Promise<AuthPrincipal> {
  return request<AuthPrincipal>("/me", authorized(token));
}

export function listAdminUsers(token: string): Promise<AdminUserDto[]> {
  return request<AdminUserDto[]>("/admin/users", authorized(token));
}

export function getAdminUserAccessState(
  token: string,
  userId: string,
  includeAuthority = false,
): Promise<AdminUserAccessStateDto> {
  return request<AdminUserAccessStateDto>(`/admin/users/${userId}/access-state${includeAuthority ? "?includeAuthority=1" : ""}`, authorized(token));
}

export function listAdminOrganizationPeople(token: string, dimension: "location" | "division", id: string): Promise<AdminOrganizationPersonDto[]> {
  const search = new URLSearchParams({ dimension, id });
  return request(`/admin/users/organization-people?${search}`, authorized(token, { cache: "no-store" }));
}

export function createAdminUser(token: string, input: AdminCreateUserInput, includeAuthority = false, pwaReceipt?: string): Promise<AdminUserDto> {
  return request<AdminUserDto>(
    includeAuthority ? "/admin/users?includeAuthority=1" : "/admin/users",
    { ...authorized(token, { body: JSON.stringify(input), method: "POST" }), pwaReceipt },
  );
}

export function updateAdminUser(
  token: string,
  userId: string,
  input: AdminUpdateUserInput,
  includeAuthority = false,
  pwaReceipt?: string,
): Promise<AdminUserDto> {
  return request<AdminUserDto>(
    `/admin/users/${userId}${includeAuthority ? "?includeAuthority=1" : ""}`,
    { ...authorized(token, { body: JSON.stringify(input), method: "PATCH" }), pwaReceipt },
  );
}

export function listAdminUserMemberships(
  token: string,
  userId: string,
): Promise<AdminUserMembershipDto[]> {
  return request<AdminUserMembershipDto[]>(`/admin/users/${userId}/memberships`, authorized(token));
}

export function createAdminUserMembership(
  token: string,
  userId: string,
  input: AdminCreateUserMembershipInput,
): Promise<AdminUserMembershipDto> {
  return request<AdminUserMembershipDto>(
    `/admin/users/${userId}/memberships`,
    authorized(token, { body: JSON.stringify(input), method: "POST" }),
  );
}

export function activateAdminUserMembership(
  token: string,
  userId: string,
  membershipId: string,
): Promise<AdminUserMembershipDto> {
  return request<AdminUserMembershipDto>(
    `/admin/users/${userId}/memberships/${membershipId}/activate`,
    authorized(token, { method: "POST" }),
  );
}

export function deactivateAdminUserMembership(
  token: string,
  userId: string,
  membershipId: string,
): Promise<AdminUserMembershipDto> {
  return request<AdminUserMembershipDto>(
    `/admin/users/${userId}/memberships/${membershipId}/deactivate`,
    authorized(token, { method: "POST" }),
  );
}

export function listAdminLocations(token: string): Promise<AdminLocationDto[]> {
  return request<AdminLocationDto[]>("/admin/locations", authorized(token));
}

export function listAdminUserManagementScopes(
  token: string,
  userId: string,
): Promise<AdminUserManagementScopeDto[]> {
  return request<AdminUserManagementScopeDto[]>(
    `/admin/users/${userId}/management-scopes`,
    authorized(token),
  );
}

export function createAdminUserManagementScope(
  token: string,
  userId: string,
  input: AdminCreateUserManagementScopeInput,
): Promise<AdminUserManagementScopeDto> {
  return request<AdminUserManagementScopeDto>(
    `/admin/users/${userId}/management-scopes`,
    authorized(token, { body: JSON.stringify(input), method: "POST" }),
  );
}

export function activateAdminUserManagementScope(
  token: string,
  userId: string,
  scopeId: string,
): Promise<AdminUserManagementScopeDto> {
  return request<AdminUserManagementScopeDto>(
    `/admin/users/${userId}/management-scopes/${scopeId}/activate`,
    authorized(token, { method: "POST" }),
  );
}

export function deactivateAdminUserManagementScope(
  token: string,
  userId: string,
  scopeId: string,
): Promise<AdminUserManagementScopeDto> {
  return request<AdminUserManagementScopeDto>(
    `/admin/users/${userId}/management-scopes/${scopeId}/deactivate`,
    authorized(token, { method: "POST" }),
  );
}

export function createAdminLocation(
  token: string,
  input: AdminCreateLocationInput,
  pwaReceipt?: string,
): Promise<AdminLocationDto> {
  return request<AdminLocationDto>(
    "/admin/locations",
    { ...authorized(token, { body: JSON.stringify(input), method: "POST" }), pwaReceipt },
  );
}

export function updateAdminLocation(
  token: string,
  locationId: string,
  input: AdminUpdateLocationInput,
  pwaReceipt?: string,
): Promise<AdminLocationDto> {
  return request<AdminLocationDto>(
    `/admin/locations/${locationId}`,
    { ...authorized(token, { body: JSON.stringify(input), method: "PATCH" }), pwaReceipt },
  );
}

export function activateAdminLocation(
  token: string,
  locationId: string,
  pwaReceipt?: string,
): Promise<AdminLocationDto> {
  return request<AdminLocationDto>(
    `/admin/locations/${locationId}/activate`,
    { ...authorized(token, { method: "POST" }), pwaReceipt },
  );
}

export function deactivateAdminLocation(
  token: string,
  locationId: string,
  pwaReceipt?: string,
): Promise<AdminLocationDto> {
  return request<AdminLocationDto>(
    `/admin/locations/${locationId}/deactivate`,
    { ...authorized(token, { method: "POST" }), pwaReceipt },
  );
}

export function listAdminDivisions(token: string): Promise<AdminDivisionDto[]> {
  return request<AdminDivisionDto[]>("/admin/divisions", authorized(token));
}

export function createAdminDivision(
  token: string,
  input: AdminCreateDivisionInput,
  pwaReceipt?: string,
): Promise<AdminDivisionDto> {
  return request<AdminDivisionDto>(
    "/admin/divisions",
    { ...authorized(token, { body: JSON.stringify(input), method: "POST" }), pwaReceipt },
  );
}

export function updateAdminDivision(
  token: string,
  divisionId: string,
  input: AdminUpdateDivisionInput,
  pwaReceipt?: string,
): Promise<AdminDivisionDto> {
  return request<AdminDivisionDto>(
    `/admin/divisions/${divisionId}`,
    { ...authorized(token, { body: JSON.stringify(input), method: "PATCH" }), pwaReceipt },
  );
}

export function activateAdminDivision(
  token: string,
  divisionId: string,
  pwaReceipt?: string,
): Promise<AdminDivisionDto> {
  return request<AdminDivisionDto>(
    `/admin/divisions/${divisionId}/activate`,
    { ...authorized(token, { method: "POST" }), pwaReceipt },
  );
}

export function deactivateAdminDivision(
  token: string,
  divisionId: string,
  pwaReceipt?: string,
): Promise<AdminDivisionDto> {
  return request<AdminDivisionDto>(
    `/admin/divisions/${divisionId}/deactivate`,
    { ...authorized(token, { method: "POST" }), pwaReceipt },
  );
}

export function listAdminLocationDivisions(token: string): Promise<LocationDivisionDto[]> {
  return request<LocationDivisionDto[]>("/admin/location-divisions", authorized(token));
}

export function createAdminLocationDivision(
  token: string,
  input: AdminCreateLocationDivisionInput,
  pwaReceipt?: string,
): Promise<LocationDivisionDto> {
  return request<LocationDivisionDto>(
    "/admin/location-divisions",
    { ...authorized(token, { body: JSON.stringify(input), method: "POST" }), pwaReceipt },
  );
}

export function activateAdminLocationDivision(
  token: string,
  mappingId: string,
  pwaReceipt?: string,
): Promise<LocationDivisionDto> {
  return request<LocationDivisionDto>(
    `/admin/location-divisions/${mappingId}/activate`,
    { ...authorized(token, { method: "POST" }), pwaReceipt },
  );
}

export function deactivateAdminLocationDivision(
  token: string,
  mappingId: string,
  pwaReceipt?: string,
): Promise<LocationDivisionDto> {
  return request<LocationDivisionDto>(
    `/admin/location-divisions/${mappingId}/deactivate`,
    { ...authorized(token, { method: "POST" }), pwaReceipt },
  );
}

export function listLocations(token: string): Promise<LocationDto[]> {
  return request<LocationDto[]>("/locations", authorized(token));
}

export interface TaskReportExportDownload {
  blob: Blob;
  filename: string;
}

function taskReportQuery(
  query: TaskReportExportQuery | TaskReportPreviewQuery | TaskReportAssigneeOptionsQuery,
): URLSearchParams {
  const params = new URLSearchParams();
  if ("dateField" in query) params.set("dateField", query.dateField);
  if ("from" in query && query.from) params.set("from", query.from);
  if (query.locationIds?.length) params.set("locationIds", query.locationIds.join(","));
  if ("to" in query && query.to) params.set("to", query.to);
  if ("statuses" in query && query.statuses?.length) {
    params.set("statuses", query.statuses.join(","));
  }
  if ("assigneeId" in query && query.assigneeId) params.set("assigneeId", query.assigneeId);
  if ("responsibleDivisionId" in query && query.responsibleDivisionId) {
    params.set("responsibleDivisionId", query.responsibleDivisionId);
  }
  if ("overdue" in query) params.set("overdue", query.overdue);
  if ("blocked" in query) params.set("blocked", query.blocked);
  if ("codePrefix" in query && query.codePrefix) params.set("codePrefix", query.codePrefix);
  if ("page" in query) params.set("page", String(query.page));
  if ("pageSize" in query) params.set("pageSize", String(query.pageSize));
  return params;
}

// Apply only after the report-specific filename parsing and safety checks.
function selectedProfileReportFilename(safeFilename: string, fallback: string): string {
  const oppositePrefix = brand.exportPrefix === "barrel-hub" ? "report-track-" : "barrel-hub-";
  return safeFilename.toLowerCase().startsWith(oppositePrefix) ? fallback : safeFilename;
}

function taskReportFilename(contentDisposition: string | null): string {
  if (!contentDisposition) return `${brand.exportPrefix}-taskuri.xlsx`;
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(contentDisposition)?.[1];
  const quoted = /filename="([^"]+)"/i.exec(contentDisposition)?.[1];
  const plain = /filename=([^;\s]+)/i.exec(contentDisposition)?.[1];
  let candidate = encoded ?? quoted ?? plain;
  if (!candidate) return `${brand.exportPrefix}-taskuri.xlsx`;
  try {
    candidate = decodeURIComponent(candidate);
  } catch {
    return `${brand.exportPrefix}-taskuri.xlsx`;
  }
  const safe = Array.from(candidate)
    .filter((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return character !== "/" && character !== "\\" && codePoint >= 32 && codePoint !== 127;
    })
    .join("")
    .trim();
  const fallback = `${brand.exportPrefix}-taskuri.xlsx`;
  return safe.toLowerCase().endsWith(".xlsx") ? selectedProfileReportFilename(safe, fallback) : fallback;
}

export function getTaskReport(
  token: string,
  query: TaskReportPreviewQuery,
): Promise<TaskReportPreviewDto> {
  const params = taskReportQuery(query);
  return request<TaskReportPreviewDto>(`/admin/reports/tasks?${params}`, authorized(token));
}

export function getTaskReportAssignees(
  token: string,
  query: TaskReportAssigneeOptionsQuery = {},
): Promise<TaskReportAssigneeOptionDto[]> {
  const params = taskReportQuery(query);
  const suffix = params.size ? `?${params}` : "";
  return request<TaskReportAssigneeOptionDto[]>(
    `/admin/reports/tasks/assignees${suffix}`,
    authorized(token),
  );
}

export function exportTaskReport(
  token: string,
  query: TaskReportExportQuery,
): Promise<TaskReportExportDownload> {
  const params = taskReportQuery(query);
  return request<TaskReportExportDownload>(
    `/admin/reports/tasks/export?${params}`,
    authorized(token),
    apiUrl,
    true,
    async (response) => ({
      blob: await response.blob(),
      filename: taskReportFilename(response.headers.get("Content-Disposition")),
    }),
  );
}

export function listRequests(token: string): Promise<WorkRequestDto[]> {
  return request<WorkRequestDto[]>("/requests", authorized(token));
}

function requestReportQuery(
  query: RequestReportExportQuery | RequestReportQuery | { locationIds?: string[] },
): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== "" && (!Array.isArray(value) || value.length > 0)) {
      params.set(key, Array.isArray(value) ? value.join(",") : String(value));
    }
  }
  return params;
}

export function getRequestReport(
  token: string,
  query: RequestReportQuery,
): Promise<RequestReportPage> {
  return request<RequestReportPage>(
    `/admin/reports/requests?${requestReportQuery(query)}`,
    authorized(token),
  );
}

export function getRequestReporters(
  token: string,
  query: { locationIds?: string[] } = {},
): Promise<RequestReporterOption[]> {
  return request<RequestReporterOption[]>(
    `/admin/reports/requests/reporters?${requestReportQuery(query)}`,
    authorized(token),
  );
}

export function exportRequestReport(
  token: string,
  query: RequestReportExportQuery,
): Promise<TaskReportExportDownload> {
  return request<TaskReportExportDownload>(
    `/admin/reports/requests/export?${requestReportQuery(query)}`,
    authorized(token),
    apiUrl,
    true,
    async (response) => ({
      blob: await response.blob(),
      filename: selectedProfileReportFilename(
        /^attachment; filename="((?:barrel-hub|report-track)-requests-[\w-]+\.xlsx)"$/i.exec(
          response.headers.get("Content-Disposition") ?? "",
        )?.[1] ?? `${brand.exportPrefix}-requests.xlsx`,
        `${brand.exportPrefix}-requests.xlsx`,
      ),
    }),
  );
}

export function listInbox(token: string): Promise<WorkRequestDto[]> {
  const path = supportsProblemTriage() ? "/requests/inbox?problemTriage=1" : "/requests/inbox";
  return request<WorkRequestDto[]>(path, authorized(token));
}

export function markRequestDecisionRead(token: string, requestId: string, pwaReceipt?: string): Promise<WorkRequestDto> {
  return request<WorkRequestDto>(
    `/requests/${requestId}/decision-read`,
    { ...authorized(token, { method: "POST" }), pwaReceipt },
  );
}

export function listAssignableUsers(
  token: string,
  locationId: string,
): Promise<DirectoryUserDto[]> {
  const params = new URLSearchParams({ locationId });
  return request<DirectoryUserDto[]>(`/requests/assignees?${params}`, authorized(token));
}

export function listAssignmentDivisionOptions(
  token: string,
  locationId: string,
): Promise<TaskAssignmentDivisionOptionDto[]> {
  const params = new URLSearchParams({ locationId });
  return request<TaskAssignmentDivisionOptionDto[]>(
    `/requests/assignment-options/divisions?${params}`,
    authorized(token),
  );
}

export function listRequestManagementLocations(token: string): Promise<string[]> {
  return request("/requests/management-locations", authorized(token));
}

export function listProblemAssignmentOptions(token: string, locationId: string): Promise<ProblemAssignmentOptionsDto> {
  const params = new URLSearchParams({ locationId });
  return request(`/requests/problem-assignment/options?${params}`, authorized(token), apiUrl, true,
    async response => problemAssignmentOptionsSchema.parse(await response.json()));
}

export function listProblemAssignmentAssignees(
  token: string, locationId: string, responsibleDivisionId: string,
): Promise<TaskAssignmentAssigneeOptionDto[]> {
  const params = new URLSearchParams({ locationId, responsibleDivisionId });
  return request(`/requests/problem-assignment/assignees?${params}`, authorized(token));
}

export function listReportDivisions(token: string, locationId: string): Promise<TaskAssignmentDivisionOptionDto[]> {
  const params = new URLSearchParams({ locationId });
  return request(`/requests/report-divisions?${params}`, { ...authorized(token), cache: "no-store" });
}

export function problemTriageDetail(token: string, requestId: string): Promise<ProblemTriageDetailDto> {
  return request(`/requests/${encodeURIComponent(requestId)}/problem-triage`, { ...authorized(token), cache: "no-store" });
}

export function listProblemTriageAssignees(token: string, requestId: string, divisionId: string): Promise<TaskAssignmentAssigneeOptionDto[]> {
  const params = new URLSearchParams({ divisionId });
  return request(`/requests/${encodeURIComponent(requestId)}/problem-triage/assignees?${params}`,
    { ...authorized(token), cache: "no-store" });
}

export async function commandProblemTriage(token: string, requestId: string,
  command: ProblemTriageCommand): Promise<ProblemTriageReceiptDto> {
  const receipt = `problem-triage/${requestId}/${command.operationId}`;
  try {
    return await request<ProblemTriageReceiptDto>(`/requests/${encodeURIComponent(requestId)}/problem-triage`, {
      ...authorized(token, { method: "POST", body: JSON.stringify(command) }), pwaReceipt: receipt,
    }, apiUrl, true, async response => {
      const result = await response.json() as Partial<ProblemTriageReceiptDto>;
      if (result?.operationId !== command.operationId ||
          result.outcome !== (command.action === "ASSIGN" ? "ASSIGNED" : "REDIRECTED")) {
        throw new Error("Rezultatul triajului nu a putut fi confirmat.");
      }
      return result as ProblemTriageReceiptDto;
    });
  } catch (error) {
    if (error instanceof ApiError && error.stableCode && [
      "problem_triage_changed", "problem_triage_read_only", "request_management_forbidden",
      "assignee_not_eligible_for_division", "responsible_division_inactive", "responsible_division_location_inactive",
      "responsible_division_mapping_inactive", "responsible_division_not_mapped_to_location",
    ].includes(error.stableCode)) pwaOperations.confirm(receipt);
    throw error;
  }
}

export function listRequestAssignmentDivisionOptions(token: string, locationId: string, requestId?: string): Promise<TaskAssignmentDivisionOptionDto[]> {
  const params = new URLSearchParams({ locationId });
  if (requestId) params.set("requestId", requestId);
  return request(`/requests/request-assignment-options/divisions?${params}`, authorized(token));
}

export function listRequestAssignmentEligibleAssignees(token: string, locationId: string, responsibleDivisionId: string): Promise<TaskAssignmentAssigneeOptionDto[]> {
  const params = new URLSearchParams({ locationId, responsibleDivisionId });
  return request(`/requests/request-assignment-options/assignees?${params}`, authorized(token));
}

export function listAssignmentEligibleAssignees(
  token: string,
  locationId: string,
  responsibleDivisionId: string,
): Promise<TaskAssignmentAssigneeOptionDto[]> {
  const params = new URLSearchParams({ locationId, responsibleDivisionId });
  return request<TaskAssignmentAssigneeOptionDto[]>(
    `/requests/assignment-options/assignees?${params}`,
    authorized(token),
  );
}

export function listTasks(token: string, options?: Pick<RequestInit, "cache" | "signal">): Promise<TaskDto[]> {
  return request<TaskDto[]>("/requests/tasks", authorized(token, options));
}

export function getTaskFilterOptions(token: string): Promise<TaskFilterCatalogDto> {
  return request<TaskFilterCatalogDto>("/requests/task-filter-options", authorized(token));
}

export function listTaskApprovals(token: string, taskId: string): Promise<LinkedApprovalDto[]> {
  return request(`/requests/tasks/${taskId}/approvals`, authorized(token));
}

export function supersedeTaskApproval(token: string, taskId: string, approvalId: string,
  input: Pick<CreateLinkedApprovalInput, "title" | "description" | "requestedDecision">, key: string): Promise<LinkedApprovalDto> {
  return request(`/requests/tasks/${taskId}/approvals/${approvalId}/supersede`, authorized(token, {
    method: "POST", body: JSON.stringify(input), headers: { "Idempotency-Key": key },
  }));
}

export function getTaskApprovalOptions(token: string, taskId: string): Promise<TaskAssignmentDivisionOptionDto[]> {
  return request(`/requests/tasks/${taskId}/approvals/options`, authorized(token));
}

export function getTaskApprovalDecisionOptions(token: string, taskId: string, approvalId: string, divisionId?: string):
  Promise<{ divisions: TaskAssignmentDivisionOptionDto[]; assignees: TaskAssignmentAssigneeOptionDto[] }> {
  const query = divisionId ? `?divisionId=${encodeURIComponent(divisionId)}` : "";
  return request(`/requests/tasks/${taskId}/approvals/${approvalId}/decision-options${query}`, authorized(token));
}

export function createTaskApproval(token: string, taskId: string, input: CreateLinkedApprovalInput, key: string): Promise<LinkedApprovalDto> {
  return request(`/requests/tasks/${taskId}/approvals`, authorized(token, {
    method: "POST", body: JSON.stringify(input), headers: { "Idempotency-Key": key },
  }));
}

export function decideTaskApproval(token: string, taskId: string, approvalId: string, input: LinkedApprovalDecisionInput): Promise<LinkedApprovalDto> {
  return request(`/requests/tasks/${taskId}/approvals/${approvalId}/decision`, authorized(token, {
    method: "POST", body: JSON.stringify(input),
  }));
}

export function getTaskResponsibleDivisionOptions(
  token: string,
  taskId: string,
): Promise<AdminTaskResponsibleDivisionOptionsDto> {
  return request<AdminTaskResponsibleDivisionOptionsDto>(
    `/admin/tasks/${taskId}/responsible-division-options`,
    authorized(token),
  );
}

export function setTaskResponsibleDivision(
  token: string,
  taskId: string,
  input: AdminSetTaskResponsibleDivisionInput,
): Promise<AdminTaskResponsibleDivisionResultDto> {
  return request<AdminTaskResponsibleDivisionResultDto>(
    `/admin/tasks/${taskId}/responsible-division`,
    authorized(token, { body: JSON.stringify(input), method: "PATCH" }),
  );
}

export function listTaskBlockageHistory(
  token: string,
  taskId: string,
): Promise<TaskBlockageEpisodeDto[]> {
  return request<TaskBlockageEpisodeDto[]>(
    `/requests/tasks/${taskId}/blockage-history`,
    authorized(token),
  );
}

export function listRequestAttachments(token: string, requestId: string): Promise<AttachmentDto[]> {
  return request<AttachmentDto[]>(`/attachments/requests/${requestId}`, authorized(token));
}

export function initiateRequestAttachment(
  token: string,
  requestId: string,
  input: RequestAttachmentInitiationInput,
): Promise<InitiateAttachmentResponseDto> {
  return reserveAttachment(token, `/attachments/requests/${requestId}/initiate`, input);
}

export function initiateTaskAttachment(
  token: string,
  taskId: string,
  input: TaskAttachmentInitiationInput,
): Promise<InitiateAttachmentResponseDto> {
  return reserveAttachment(token, `/attachments/tasks/${taskId}/initiate`, input);
}

async function reserveAttachment(
  token: string,
  path: string,
  input: RequestAttachmentInitiationInput | TaskAttachmentInitiationInput,
): Promise<InitiateAttachmentResponseDto> {
  const receipt = attachmentUploadReceipt(input.idempotencyKey, "reserve");
  try {
    return await request<InitiateAttachmentResponseDto>(path, {
      ...authorized(token, { body: JSON.stringify(input), method: "POST" }),
      pwaReceipt: receipt,
    });
  } catch (failure) {
    if (failure instanceof ApiError && ([400, 401, 403, 404, 422].includes(failure.status) ||
        (failure.status === 409 && ["attachment_limit_reached", "attachment_idempotency_conflict"].includes(failure.stableCode ?? "")))) {
      pwaOperations.confirm(receipt);
    }
    throw failure;
  }
}

export async function finalizeAttachment(token: string, attachmentId: string): Promise<AttachmentDto> {
  const finalizeReceipt = attachmentUploadReceipt(attachmentId, "finalize");
  try {
    const attachment = await request<AttachmentDto>(
      `/attachments/${attachmentId}/finalize`,
      { ...authorized(token, { method: "POST" }), pwaReceipt: finalizeReceipt },
    );
    pwaOperations.confirm(attachmentUploadReceipt(attachmentId, "transfer"));
    return attachment;
  } catch (failure) {
    if (failure instanceof ApiError && failure.stableCode === "staging_object_missing") {
      pwaOperations.confirm(finalizeReceipt);
    }
    throw failure;
  }
}

export async function cancelAttachment(token: string, attachmentId: string): Promise<AttachmentDto> {
  const cancelReceipt = attachmentUploadReceipt(attachmentId, "cancel");
  try {
    const attachment = await request<AttachmentDto>(
      `/attachments/${attachmentId}/cancel`,
      { ...authorized(token, { method: "POST" }), pwaReceipt: cancelReceipt },
    );
    if (attachment.status === "CANCELLED") {
      pwaOperations.confirm(attachmentUploadReceipt(attachmentId, "transfer"));
      pwaOperations.confirm(attachmentUploadReceipt(attachmentId, "finalize"));
    }
    return attachment;
  } catch (failure) {
    if (failure instanceof ApiError && failure.stableCode === "attachment_transition_conflict") {
      pwaOperations.confirm(cancelReceipt);
    }
    throw failure;
  }
}

export function listTaskAttachments(token: string, taskId: string): Promise<AttachmentDto[]> {
  return request<AttachmentDto[]>(`/attachments/tasks/${taskId}${photoProtocol ? "?photos=1" : ""}`, authorized(token));
}

export function listTaskSourceReportAttachments(
  token: string,
  taskId: string,
): Promise<AttachmentDto[]> {
  return request<AttachmentDto[]>(`/attachments/tasks/${taskId}/source-report`, authorized(token));
}

export function getTaskSourceReportAttachmentDownload(
  token: string,
  taskId: string,
  attachmentId: string,
): Promise<SignedDownloadResponseDto> {
  return request<SignedDownloadResponseDto>(
    `/attachments/tasks/${taskId}/source-report/${attachmentId}/download`,
    authorized(token, { cache: "no-store" }),
  );
}

export async function getConversationPhotoReceipt(token:string,id:string,key:string):Promise<{committed:boolean}> {
  const result = await request<{committed:boolean}>(`/requests/tasks/${id}/conversation/receipt/${key}`,authorized(token,{cache:"no-store"}));
  if (result.committed === true) pwaOperations.confirm(`conversation/${id}/${key}`);
  return result;
}
export function getAttachmentThumbnail(token:string,id:string): Promise<SignedDownloadResponseDto> {
  return request(`/attachments/${id}/thumbnail`,authorized(token,{cache:"no-store"}));
}
export function listConversationDrafts(token:string,id:string): Promise<AttachmentDto[]> {
  return request(`/attachments/tasks/${id}/conversation-drafts`,authorized(token,{cache:"no-store"}));
}

export function getAttachmentDownload(
  token: string,
  attachmentId: string,
): Promise<SignedDownloadResponseDto> {
  return request<SignedDownloadResponseDto>(
    `/attachments/${attachmentId}/download`,
    authorized(token, { cache: "no-store" }),
  );
}

export function getTaskSummary(token: string): Promise<TaskSummaryDto> {
  return request<TaskSummaryDto>("/requests/task-summary", authorized(token));
}

export function transitionTask(
  token: string,
  taskId: string,
  input: TaskTransitionInput,
): Promise<TaskDto> {
  return request<TaskDto>(
    `/requests/tasks/${taskId}/transition`,
    authorized(token, { body: JSON.stringify(input), method: "POST" }),
  );
}

export function reconcileTaskReassignment(
  token: string, taskId: string, input: TaskReassignmentReconciliationInput,
): Promise<TaskReassignmentReconciliationResultDto> {
  const receipt = `reassign/${taskId}/${input.operationId}`;
  return request<TaskReassignmentReconciliationResultDto>(`/requests/tasks/${taskId}/reassignment-operations/${input.operationId}/reconcile`,
    {...authorized(token,{method:"POST",body:JSON.stringify({assigneeId:input.assigneeId,dueAt:input.dueAt})}), pwaReceipt: receipt + "/reconcile"}
  ).then(result => {
    if (result.operationId === input.operationId && (result.state === "COMPLETED" || result.state === "ABORTED")) pwaOperations.confirm(receipt);
    return result;
  });
}

export function reassignTask(
  token: string,
  taskId: string,
  input: TaskReassignmentInput & {operationId:string},
): Promise<TaskDto> {
  return request<TaskDto>(
    `/requests/tasks/${taskId}/reassign-v19`,
    {...authorized(token, { body: JSON.stringify(input), method: "POST" }), pwaReceipt: `reassign/${taskId}/${input.operationId}`},
  );
}

export function clarifyBlockedTask(
  token: string,
  taskId: string,
  input: TaskManagerClarificationInput,
): Promise<TaskDto> {
  return request<TaskDto>(
    `/requests/tasks/${taskId}/blocked-clarification`,
    authorized(token, { body: JSON.stringify(input), method: "POST" }),
  );
}

export function getTaskFollowUpOptions(token: string, taskId: string): Promise<TaskFollowUpOptionsDto> {
  return request(`/requests/tasks/${taskId}/follow-up-options`, authorized(token));
}

export async function createTaskFollowUp(token: string, taskId: string, input: TaskFollowUpInput): Promise<TaskFollowUpResultDto> {
  const receipt = `follow-up/${taskId}/${input.idempotencyKey}`;
  try {
    return await request(`/requests/tasks/${taskId}/follow-up`, {
      ...authorized(token, { body: JSON.stringify(input), method: "POST" }),
      pwaReceipt: receipt,
    });
  } catch (error) {
    // The existing endpoint returns the original result for the same key.
    // These responses are definitive rejections of the submitted command.
    if (error instanceof ApiError && [400, 409, 422].includes(error.status)) pwaOperations.confirm(receipt);
    throw error;
  }
}

export function listTaskOperationalHistory(
  token: string,
  taskId: string,
): Promise<TaskOperationalHistoryEntryDto[]> {
  return request<TaskOperationalHistoryEntryDto[]>(
    `/requests/tasks/${taskId}/operational-history`,
    authorized(token),
  );
}

export function scheduleTaskBlockageReview(
  token: string,
  taskId: string,
  input: TaskBlockageReviewInput,
): Promise<TaskDto> {
  return request<TaskDto>(
    `/requests/tasks/${taskId}/blockage-review`,
    authorized(token, { body: JSON.stringify(input), method: "POST" }),
  );
}

export function getTaskResumePlan(token: string, taskId: string): Promise<TaskResumePlanDto> {
  return request<TaskResumePlanDto>(`/requests/tasks/${taskId}/resume-plan`, authorized(token));
}

export function decideTaskResumePlan(
  token: string,
  taskId: string,
  input: TaskResumePlanDecisionInput,
): Promise<TaskResumePlanDecisionResultDto> {
  return request<TaskResumePlanDecisionResultDto>(
    `/requests/tasks/${taskId}/resume-plan/decision`,
    authorized(token, { body: JSON.stringify(input), method: "POST" }),
  );
}

export function adminCloseTask(
  token: string,
  taskId: string,
  input: TaskAdminClosureInput,
): Promise<TaskDto> {
  return request<TaskDto>(
    `/requests/tasks/${taskId}/admin-close`,
    authorized(token, { body: JSON.stringify(input), method: "POST" }),
  );
}

export function verifyTaskResolution(
  token: string,
  taskId: string,
  input: TaskVerificationInput,
): Promise<TaskDto> {
  return request<TaskDto>(
    `/requests/tasks/${taskId}/verification`,
    authorized(token, { body: JSON.stringify(input), method: "POST" }),
  );
}

export function listManagerNotifications(token: string): Promise<ManagerNotificationDto[]> {
  return request<ManagerNotificationDto[]>("/requests/notifications", authorized(token));
}

export function getManagerNotificationSummary(
  token: string,
): Promise<ManagerNotificationSummaryDto> {
  return request<ManagerNotificationSummaryDto>(
    "/requests/notification-summary",
    authorized(token),
  );
}

export function markManagerNotificationRead(
  token: string,
  notificationId: string,
  pwaReceipt?: string,
): Promise<ManagerNotificationDto> {
  return request<ManagerNotificationDto>(
    `/requests/notifications/${notificationId}/read`,
    { ...authorized(token, { method: "POST" }), pwaReceipt },
  );
}

export async function createRequest(
  token: string,
  input: CreateWorkRequestInput,
  idempotencyKey: string = crypto.randomUUID(),
): Promise<CreateWorkRequestResultDto> {
  const receipt = "request/" + idempotencyKey;
  try {
    return await request<CreateWorkRequestResultDto>(
      "/requests",
      {...authorized(token, {
        body: JSON.stringify(input),
        headers: { "Idempotency-Key": idempotencyKey },
        method: "POST",
      }), pwaReceipt: receipt},
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 409 && [
      "request_direct_assignment_required", "assignee_not_eligible_for_division",
      "problem_triage_read_only",
      "responsible_division_inactive", "responsible_division_location_inactive",
      "responsible_division_mapping_inactive", "responsible_division_not_mapped_to_location",
    ].includes(error.stableCode ?? "")) pwaOperations.confirm(receipt);
    throw error;
  }
}

export function assignRequest(
  token: string,
  requestId: string,
  input: DirectAssignmentInput,
): Promise<WorkRequestDto> {
  return request<WorkRequestDto>(
    `/requests/${requestId}/assign`,
    authorized(token, { body: JSON.stringify(input), method: "POST" }),
  );
}

export function decideAssignment(
  token: string,
  requestId: string,
  input: AssignmentDecisionInput,
): Promise<WorkRequestDto> {
  return request<WorkRequestDto>(
    `/requests/${requestId}/assignment-decision`,
    authorized(token, { body: JSON.stringify(input), method: "POST" }),
  );
}

export function takeRequestForReview(token: string, requestId: string): Promise<WorkRequestDto> {
  return request<WorkRequestDto>(
    `/requests/${requestId}/take-for-review`,
    authorized(token, { method: "POST" }),
  );
}

export function decideRequestReview(
  token: string,
  requestId: string,
  input: ReviewDecisionInput,
): Promise<WorkRequestDto> {
  return request<WorkRequestDto>(
    `/requests/${requestId}/review-decision`,
    authorized(token, { body: JSON.stringify(input), method: "POST" }),
  );
}

export function getPushConfiguration(token: string): Promise<PushConfigurationDto> {
  return request<PushConfigurationDto>("/push/configuration", authorized(token));
}

// Current Push APIs use Nest's generic Conflict code for definitive rejections.
// Match only their exact messages. Unknown responses remain unconfirmed.
export function pushRegistrationConflict(error: unknown): "limit" | "ownership" | "gone" | undefined {
  if (!(error instanceof ApiError) || error.status !== 409) return undefined;
  if (error.message === "Ai atins limita de dispozitive cu notificări active.") return "limit";
  if (error.message === "Subscripția Web Push nu mai este valabilă.") return "gone";
  if (error.message === "Subscripția este deja asociată altui cont.") return "ownership";
  return undefined;
}

export async function registerPushSubscription(
  token: string,
  input: PushSubscriptionInput,
): Promise<PushSubscriptionResultDto> {
  const receipt = `push-registration/${crypto.randomUUID()}`;
  try {
    return await request<PushSubscriptionResultDto>("/push/subscriptions", {
      ...authorized(token, { body: JSON.stringify(input), method: "POST" }),
      pwaReceipt: receipt,
    });
  } catch (error) {
    if (pushRegistrationConflict(error)) pwaOperations.confirm(receipt);
    throw error;
  }
}

export function getPushSubscriptionStatus(
  token: string,
  input: PushSubscriptionEndpointInput,
): Promise<PushSubscriptionStatusDto> {
  return request<PushSubscriptionStatusDto>(
    "/push/subscriptions/status",
    authorized(token, { body: JSON.stringify(input), method: "POST" }),
  );
}

export function removePushSubscription(
  token: string,
  input: PushSubscriptionEndpointInput,
): Promise<PushSubscriptionResultDto> {
  return request<PushSubscriptionResultDto>(
    "/push/subscriptions",
    authorized(token, { body: JSON.stringify(input), method: "DELETE" }),
  );
}

export function listTaskJustifications(token: string, taskId: string) {
  return request<TaskJustificationContextDto>(`/requests/tasks/${taskId}/unacknowledged-justifications`, authorized(token));
}

export function submitTaskJustificationReview(token: string, taskId: string, requestId: string, input: ReviewTaskJustificationInput) {
  return request<TaskJustificationContextDto>(`/requests/tasks/${taskId}/unacknowledged-justifications/${requestId}/review-events`,
    authorized(token, { method: "POST", body: JSON.stringify(input) }));
}

export function listJustificationNotifications(token: string) {
  return request<TaskJustificationNotificationDto[]>("/requests/justification-notifications", authorized(token));
}

export function markJustificationNotificationRead(token: string, id: string, pwaReceipt?: string) {
  return request<TaskJustificationNotificationDto>(`/requests/justification-notifications/${id}/read`, {
    ...authorized(token, { method: "POST" }), pwaReceipt,
  });
}

export function createTaskJustification(token: string, taskId: string, assignmentCycleId: string | null) {
  return request<TaskJustificationContextDto>(`/requests/tasks/${taskId}/unacknowledged-justifications`, authorized(token, {
    method: "POST", body: JSON.stringify({ assignmentCycleId }),
  }));
}

export function respondTaskJustification(token: string, taskId: string, requestId: string, reason: string) {
  return request<TaskJustificationContextDto>(`/requests/tasks/${taskId}/unacknowledged-justifications/${requestId}/response`, authorized(token, {
    method: "POST", body: JSON.stringify({ reason }),
  }));
}

export const listManagerialWorkload = (token:string) => request<ManagerialWorkloadItemDto[]>("/managerial-workload",authorized(token));
export const listTaskAssignmentNotifications = (token:string) => request<TaskAssignmentNotificationDto[]>("/task-assignment-notifications?includeAcknowledgements=1&includeTaskStarted=1",authorized(token));


export function readTaskTimeline(token: string, taskId: string, history: boolean,
  page: {before?:string; after?:string}, signal?: AbortSignal): Promise<TaskTimelineDto> {
  const params = new URLSearchParams(history ? {history:"1", ...page} : {});
  if (photoProtocol) params.set("photos","1");
  return request<TaskTimelineDto>(`/requests/tasks/${encodeURIComponent(taskId)}/timeline?${params}`,authorized(token,{signal,cache:"no-store"}));
}

export function correctTaskInConversation(token: string, taskId: string, input: ConversationCorrectionInput): Promise<TaskDto> {
  return request<TaskDto>(`/requests/tasks/${encodeURIComponent(taskId)}/conversation/correction`,
    {...authorized(token,{method:"POST",body:JSON.stringify(input)}), pwaReceipt: `conversation/${taskId}/${input.idempotencyKey}`});
}

export function getTaskConversation(token: string, taskId: string, history: boolean, before?: string, signal?: AbortSignal) {
  const query = new URLSearchParams(history ? { history: "1" } : {});
  if (before) query.set("before", before);
  const path = `/requests/tasks/${encodeURIComponent(taskId)}/conversation`;
  return request<import("@barrels/contracts").TaskConversationDto>(
    query.size ? `${path}?${query}` : path, authorized(token, { cache: "no-store", signal }),
  );
}

export function sendTaskConversationMessage(token: string, taskId: string, input: import("@barrels/contracts").TaskConversationMessageInput) {
  return request<import("@barrels/contracts").TaskConversationMessageDto>(
    `/requests/tasks/${encodeURIComponent(taskId)}/conversation`,
    {...authorized(token, { method: "POST", body: JSON.stringify(input) }), pwaReceipt: `conversation/${taskId}/${input.clientMessageId}`},
  );
}

export function getAttentionOverview(token: string, includeConversation?: boolean): Promise<AttentionOverviewDto>;
export function getAttentionOverview(token: string, includeConversation: true, view: "badge"): Promise<AttentionOverviewDto | AttentionBadgeDto>;
export function getAttentionOverview(token: string, includeConversation = false, view?: "badge") {
  const params = new URLSearchParams();
  if (includeConversation) {
    params.set("includeConversation", "1");
    params.set("includeAcknowledgements", "1");
    params.set("includeTaskStarted", "1");
    if (supportsCommunications()) params.set("general", "1");
  }
  if (supportsProblemTriage()) params.set("problemTriage", "1");
  if (view) params.set("view", view);
  return request<AttentionOverviewDto | AttentionBadgeDto>(
    params.size ? `/attention-overview?${params}` : "/attention-overview", authorized(token, { cache: "no-store" }),
  );
}
export const markInformationRead = (token:string, items:import("@barrels/contracts").AttentionNoticeRef[]) =>
  request<import("@barrels/contracts").MarkInformationReadResultDto>("/information-read",{...authorized(token),method:"POST",body:JSON.stringify({items})});
