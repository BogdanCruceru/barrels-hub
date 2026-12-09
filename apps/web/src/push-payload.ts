import type {
  PushPayload,
  RequestPushNotificationType,
  RequestPushPayload,
  TaskPushNotificationType,
  TaskPushPayload,
} from "@barrels/contracts";

import { brand } from "./brand";

export const taskPushNotificationTitle = brand.productName;
export const taskPushNotificationBodies: Record<TaskPushNotificationType, string> = {
  TASK_ACKNOWLEDGED: "Un task a fost preluat.",
  TASK_STARTED: "Lucrul la un task a început.",
  TASK_CONVERSATION_MESSAGE: "Ai un mesaj nou în conversația unui task.",
  TASK_JUSTIFICATION_REQUESTED: "Ți s-a solicitat justificarea nepreluării unui task.",
  TASK_UNACKNOWLEDGED_REMINDER: "Taskul atribuit așteaptă preluarea de cel puțin 5 minute.",
  TASK_ADMIN_CLOSED: "Un task a fost închis administrativ.",
  TASK_ASSIGNED: "Ai primit un task nou.",
  TASK_BLOCKED: "Un task blocat necesită atenția ta.",
  TASK_BLOCKED_CLARIFICATION: "Managerul a clarificat un blocaj; poți continua lucrul.",
  TASK_BLOCKAGE_REVIEW_SCHEDULED: "Managerul a luat act de blocaj și a programat reverificarea.",
  TASK_BLOCKAGE_REVIEW_DUE: "Un blocaj necesită reevaluare.",
  TASK_RESUMED: "Lucrul la un task a fost reluat cu un termen nou.",
  TASK_CLOSED: "Rezolvarea unui task a fost confirmată.",
  TASK_DEADLINE_UPDATED: "Termenul taskului tău a fost actualizat.",
  TASK_DEADLINE_OVERDUE: "Un task atribuit ție are termenul depășit.",
  TASK_REASSIGNED: "Ți-a fost reatribuit un task.",
  TASK_RESUME_PLAN_CONFIRMED: "Managerul a confirmat planul de reluare.",
  TASK_REOPENED: "Un task a fost redeschis și necesită atenție.",
  TASK_RESOLVED: "Un task raportat ca rezolvat așteaptă verificarea.",
};
export const requestPushNotificationTitles: Record<RequestPushNotificationType, string> = {
  APPROVAL_REQUEST_APPROVED: "Decizie pentru cererea ta",
  APPROVAL_FULFILLMENT_COMPLETED: "Acțiune finalizată",
  APPROVAL_REQUEST_REJECTED: "Decizie pentru cererea ta",
  APPROVAL_REQUEST_SUBMITTED: "Cerere nouă de aprobare",
  PROBLEM_REPORT_SUBMITTED: "Problemă nouă",
  PROBLEM_REPORT_REDIRECTED: "Problemă redirecționată",
  SUGGESTION_ACCEPTED: "Decizie pentru sugestia ta",
  SUGGESTION_REJECTED: "Decizie pentru sugestia ta",
  SUGGESTION_SUBMITTED: "Sugestie nouă",
};
export const requestPushNotificationBodies: Record<RequestPushNotificationType, string> = {
  APPROVAL_REQUEST_APPROVED: "Cererea ta de aprobare a fost aprobată.",
  APPROVAL_FULFILLMENT_COMPLETED: "Acțiunea pentru aprobarea ta a fost finalizată și verificată.",
  APPROVAL_REQUEST_REJECTED: "Cererea ta de aprobare a fost respinsă.",
  APPROVAL_REQUEST_SUBMITTED: "Ai o cerere nouă care necesită atenție.",
  PROBLEM_REPORT_SUBMITTED: "Ai o problemă nouă care necesită atenție.",
  PROBLEM_REPORT_REDIRECTED: "O problemă redirecționată necesită triaj în divizia ta.",
  SUGGESTION_ACCEPTED: "Sugestia ta a fost acceptată.",
  SUGGESTION_REJECTED: "Sugestia ta a fost respinsă.",
  SUGGESTION_SUBMITTED: "Ai o sugestie nouă care necesită atenție.",
};

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function isTaskPushNotificationType(value: unknown): value is TaskPushNotificationType {
  return typeof value === "string" && Object.hasOwn(taskPushNotificationBodies, value);
}

function isRequestPushNotificationType(value: unknown): value is RequestPushNotificationType {
  return typeof value === "string" && Object.hasOwn(requestPushNotificationBodies, value);
}

// Keep the service worker independent of the runtime validation bundle in contracts.
function taskPushNotificationUrl(type: TaskPushNotificationType, taskId: string): string {
  const path = type === "TASK_RESOLVED" ? "/inbox" : "/tasks";
  const url = `${path}?taskId=${taskId}`;
  return type === "TASK_CONVERSATION_MESSAGE" ? `${url}&conversation=1` : url;
}

export function parseTaskPushPayload(value: unknown): TaskPushPayload | null {
  if (!isRecord(value)) return null;
  const keys = Object.keys(value).sort().join(",");
  const confirmation = value.type === "TASK_RESUME_PLAN_CONFIRMED";
  const scheduledReview = value.type === "TASK_BLOCKAGE_REVIEW_SCHEDULED";
  if (
    keys !==
    (confirmation
      ? "dueAt,eventId,taskId,type,url,v"
      : scheduledReview
        ? "eventId,reviewAt,taskId,type,url,v"
        : "eventId,taskId,type,url,v")
  ) {
    return null;
  }
  if (
    value.v !== 1 ||
    !isTaskPushNotificationType(value.type) ||
    typeof value.eventId !== "string" ||
    typeof value.taskId !== "string" ||
    typeof value.url !== "string" ||
    !uuidPattern.test(value.eventId) ||
    !uuidPattern.test(value.taskId) ||
    (confirmation &&
      (typeof value.dueAt !== "string" || !Number.isFinite(Date.parse(value.dueAt)))) ||
    (scheduledReview &&
      (typeof value.reviewAt !== "string" || !Number.isFinite(Date.parse(value.reviewAt))))
  ) {
    return null;
  }
  if (value.url !== taskPushNotificationUrl(value.type, value.taskId)) {
    return null;
  }
  return value as unknown as TaskPushPayload;
}

export function parseRequestPushPayload(value: unknown): RequestPushPayload | null {
  if (!isRecord(value)) return null;
  if (Object.keys(value).sort().join(",") !== "eventId,requestId,type,url,v") return null;
  if (
    value.v !== 1 ||
    !isRequestPushNotificationType(value.type) ||
    typeof value.eventId !== "string" ||
    typeof value.requestId !== "string" ||
    typeof value.url !== "string" ||
    !uuidPattern.test(value.eventId) ||
    !uuidPattern.test(value.requestId) ||
    value.url !== `/inbox?requestId=${value.requestId}`
  ) {
    return null;
  }
  return value as unknown as RequestPushPayload;
}

export function parsePushPayload(value: unknown): PushPayload | null {
  if(isRecord(value) && Object.keys(value).sort().join(",")==="conversationId,eventId,type,url,v" && value.v===1 &&
    value.type==="COMMUNICATION_MESSAGE" && typeof value.conversationId==="string" && uuidPattern.test(value.conversationId) &&
    typeof value.eventId==="string" && uuidPattern.test(value.eventId) && value.url==="/communications/"+value.conversationId)
    return {v:1,type:value.type,conversationId:value.conversationId,eventId:value.eventId,url:value.url};
  return parseTaskPushPayload(value) ?? parseRequestPushPayload(value);
}

export function allowedTaskNotificationTarget(value: unknown, origin: string): string | null {
  if (typeof value !== "string") return null;
  let url: URL;
  try {
    url = new URL(value, origin);
  } catch {
    return null;
  }
  if (
    url.origin !== origin ||
    (url.pathname !== "/tasks" && url.pathname !== "/inbox") ||
    url.hash
  ) {
    return null;
  }
  const parameters = [...url.searchParams.entries()];
  if (parameters[0]?.[0] !== "taskId") return null;
  const taskId = parameters[0]?.[1];
  if (!taskId || !uuidPattern.test(taskId)) return null;
  if (parameters.length === 1) return `${url.pathname}?taskId=${taskId}`;
  if (url.pathname === "/tasks" && parameters.length === 2 &&
    parameters[1]?.[0] === "conversation" && parameters[1][1] === "1") {
    return taskPushNotificationUrl("TASK_CONVERSATION_MESSAGE", taskId);
  }
  return null;
}

export function allowedPushNotificationTarget(value: unknown, origin: string): string | null {
  const taskTarget = allowedTaskNotificationTarget(value, origin);
  if (taskTarget) return taskTarget;
  if (typeof value !== "string") return null;
  let url: URL;
  try {
    url = new URL(value, origin);
  } catch {
    return null;
  }
  if(url.origin===origin && !url.search && !url.hash && url.pathname.startsWith("/communications/") && uuidPattern.test(url.pathname.slice(16))) return url.pathname;
  if (url.origin !== origin || url.pathname !== "/inbox" || url.hash) return null;
  const parameters = [...url.searchParams.entries()];
  if (parameters.length !== 1 || parameters[0]?.[0] !== "requestId") return null;
  const requestId = parameters[0]?.[1];
  return requestId && uuidPattern.test(requestId) ? `/inbox?requestId=${requestId}` : null;
}

export function pushNotificationTitle(payload: PushPayload): string {
  return "requestId" in payload
    ? requestPushNotificationTitles[payload.type]
    : taskPushNotificationTitle;
}

export function pushNotificationOptions(payload: PushPayload): NotificationOptions {
  const taskBody =
    "taskId" in payload && payload.type === "TASK_RESUME_PLAN_CONFIRMED"
      ? `Managerul a confirmat planul de reluare. Termen: ${new Date(payload.dueAt).toLocaleString("ro-RO")}.`
      : "taskId" in payload && payload.type === "TASK_BLOCKAGE_REVIEW_SCHEDULED"
        ? `Managerul a luat act de blocaj. Reevaluare programată pentru ${new Date(payload.reviewAt).toLocaleString("ro-RO")}.`
      : "taskId" in payload
        ? taskPushNotificationBodies[payload.type]
        : undefined;
  return {
    body: "conversationId" in payload ? "Mesaj nou" :
      "requestId" in payload
        ? requestPushNotificationBodies[payload.type]
        : taskBody,
    data: { url: payload.url },
    icon: brand.icons.regular192,
    tag: "conversationId" in payload ? `communication-${payload.conversationId}` : `barrels-push-${payload.eventId}`,
  };
}

export function taskNotificationOptions(payload: TaskPushPayload): NotificationOptions {
  return pushNotificationOptions(payload);
}

export const deadlinePushNotificationTitle = taskPushNotificationTitle;
export const deadlinePushNotificationBody = taskPushNotificationBodies.TASK_DEADLINE_OVERDUE;
export type DeadlinePushPayload = TaskPushPayload & { type: "TASK_DEADLINE_OVERDUE" };

export function parseDeadlinePushPayload(value: unknown): DeadlinePushPayload | null {
  const parsed = parseTaskPushPayload(value);
  return parsed?.type === "TASK_DEADLINE_OVERDUE" ? (parsed as DeadlinePushPayload) : null;
}

export function deadlineNotificationOptions(payload: DeadlinePushPayload): NotificationOptions {
  return taskNotificationOptions(payload);
}
