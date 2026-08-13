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
  PushDeliverySummaryDto,
  PushSubscriptionInput,
  PushTestInput,
  TaskDto,
  TaskSummaryDto,
  TaskTransitionInput,
  TaskVerificationInput,
  WorkRequestDto,
} from "@barrels/contracts";

const apiUrl = import.meta.env.VITE_API_URL ?? "http://localhost:3000/api/v1";
export const unauthorizedEvent = "barrels:unauthorized";

export interface LocationDto {
  id: string;
  code: string;
  name: string;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${apiUrl}${path}`, options);
  if (!response.ok) {
    if (response.status === 401) {
      window.dispatchEvent(new Event(unauthorizedEvent));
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
  const body = await response.text();
  if (!body.trim()) return undefined as T;
  return JSON.parse(body) as T;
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

export function getPushConfiguration(token: string): Promise<PushConfigurationDto> {
  return request<PushConfigurationDto>("/push/configuration", authorized(token));
}

export function savePushSubscription(token: string, input: PushSubscriptionInput): Promise<void> {
  return request<void>(
    "/push/subscriptions",
    authorized(token, { body: JSON.stringify(input), method: "POST" }),
  );
}

export function testPushNotification(
  token: string,
  input: PushTestInput,
): Promise<PushDeliverySummaryDto> {
  return request<PushDeliverySummaryDto>(
    "/push/test",
    authorized(token, { body: JSON.stringify(input), method: "POST" }),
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
