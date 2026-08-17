import type {
  AdminCreateUserInput,
  AdminUpdateUserInput,
  AdminUserDto,
  AssignmentDecisionInput,
  AuthPrincipal,
  CreateWorkRequestInput,
  DirectAssignmentInput,
  DirectoryUserDto,
  LoginInput,
  LoginResult,
  ManagerNotificationDto,
  ManagerNotificationSummaryDto,
  PushConfigurationDto,
  PushSubscriptionEndpointInput,
  PushSubscriptionInput,
  PushSubscriptionResultDto,
  PushSubscriptionStatusDto,
  TaskDto,
  TaskAdminClosureInput,
  TaskReassignmentInput,
  TaskSummaryDto,
  TaskTransitionInput,
  TaskVerificationInput,
  WorkRequestDto,
} from "@barrels/contracts";

const apiUrl = import.meta.env.VITE_API_URL ?? "http://localhost:3000/api/v1";

let unauthorizedHandler: (() => void) | undefined;
let lastRejectedAuthorization: string | undefined;

export function setUnauthorizedHandler(handler: (() => void) | undefined): () => void {
  unauthorizedHandler = handler;
  lastRejectedAuthorization = undefined;
  return () => {
    if (unauthorizedHandler === handler) unauthorizedHandler = undefined;
  };
}

export interface LocationDto {
  id: string;
  code: string;
  name: string;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${apiUrl}${path}`, options);
  if (!response.ok) {
    const authorization = new Headers(options.headers).get("Authorization") ?? undefined;
    if (
      response.status === 401 &&
      authorization &&
      authorization !== lastRejectedAuthorization
    ) {
      lastRejectedAuthorization = authorization;
      unauthorizedHandler?.();
    }
    const error = await response.json().catch(() => ({ message: "Cererea a eșuat." }));
    const fieldMessages = error.fields
      ? Object.values(error.fields as Record<string, string[]>)
          .flat()
          .join(" ")
      : undefined;
    const message =
      fieldMessages || (Array.isArray(error.message) ? error.message.join(" ") : error.message);
    throw new Error(message ?? "Cererea a eșuat.");
  }
  return response.json() as Promise<T>;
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

export function getMe(token: string): Promise<AuthPrincipal> {
  return request<AuthPrincipal>("/me", authorized(token));
}

export function listAdminUsers(token: string): Promise<AdminUserDto[]> {
  return request<AdminUserDto[]>("/admin/users", authorized(token));
}

export function createAdminUser(token: string, input: AdminCreateUserInput): Promise<AdminUserDto> {
  return request<AdminUserDto>(
    "/admin/users",
    authorized(token, { body: JSON.stringify(input), method: "POST" }),
  );
}

export function updateAdminUser(
  token: string,
  userId: string,
  input: AdminUpdateUserInput,
): Promise<AdminUserDto> {
  return request<AdminUserDto>(
    `/admin/users/${userId}`,
    authorized(token, { body: JSON.stringify(input), method: "PATCH" }),
  );
}

export function listLocations(token: string): Promise<LocationDto[]> {
  return request<LocationDto[]>("/locations", authorized(token));
}

export function listRequests(token: string): Promise<WorkRequestDto[]> {
  return request<WorkRequestDto[]>("/requests", authorized(token));
}

export function listInbox(token: string): Promise<WorkRequestDto[]> {
  return request<WorkRequestDto[]>("/requests/inbox", authorized(token));
}

export function listAssignableUsers(
  token: string,
  locationId: string,
): Promise<DirectoryUserDto[]> {
  const params = new URLSearchParams({ locationId });
  return request<DirectoryUserDto[]>(`/requests/assignees?${params}`, authorized(token));
}

export function listTasks(token: string): Promise<TaskDto[]> {
  return request<TaskDto[]>("/requests/tasks", authorized(token));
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

export function reassignTask(
  token: string,
  taskId: string,
  input: TaskReassignmentInput,
): Promise<TaskDto> {
  return request<TaskDto>(
    `/requests/tasks/${taskId}/reassign`,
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
): Promise<ManagerNotificationDto> {
  return request<ManagerNotificationDto>(
    `/requests/notifications/${notificationId}/read`,
    authorized(token, { method: "POST" }),
  );
}

export function createRequest(
  token: string,
  input: CreateWorkRequestInput,
): Promise<WorkRequestDto> {
  return request<WorkRequestDto>(
    "/requests",
    authorized(token, {
      body: JSON.stringify(input),
      headers: { "Idempotency-Key": crypto.randomUUID() },
      method: "POST",
    }),
  );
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

export function getPushConfiguration(token: string): Promise<PushConfigurationDto> {
  return request<PushConfigurationDto>("/push/configuration", authorized(token));
}

export function registerPushSubscription(
  token: string,
  input: PushSubscriptionInput,
): Promise<PushSubscriptionResultDto> {
  return request<PushSubscriptionResultDto>(
    "/push/subscriptions",
    authorized(token, { body: JSON.stringify(input), method: "POST" }),
  );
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
