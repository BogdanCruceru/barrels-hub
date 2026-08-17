import { type TaskPushNotificationType, type TaskPushPayload } from "@barrels/contracts";

export const taskPushNotificationTitle = "Barrels Hub";
export const taskPushNotificationBodies: Record<TaskPushNotificationType, string> = {
  TASK_ADMIN_CLOSED: "Un task a fost închis administrativ.",
  TASK_ASSIGNED: "Ai primit un task nou.",
  TASK_BLOCKED: "Un task blocat necesită atenția ta.",
  TASK_CLOSED: "Rezolvarea unui task a fost confirmată.",
  TASK_DEADLINE_OVERDUE: "Un task atribuit ție are termenul depășit.",
  TASK_REASSIGNED: "Ți-a fost reatribuit un task.",
  TASK_REOPENED: "Un task a fost redeschis și necesită atenție.",
  TASK_RESOLVED: "Un task raportat ca rezolvat așteaptă verificarea.",
};

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function isTaskPushNotificationType(value: unknown): value is TaskPushNotificationType {
  return typeof value === "string" && Object.hasOwn(taskPushNotificationBodies, value);
}

function expectedPath(type: TaskPushNotificationType): "/inbox" | "/tasks" {
  return type === "TASK_RESOLVED" ? "/inbox" : "/tasks";
}

export function parseTaskPushPayload(value: unknown): TaskPushPayload | null {
  if (!isRecord(value)) return null;
  if (Object.keys(value).sort().join(",") !== "eventId,taskId,type,url,v") return null;
  if (
    value.v !== 1 ||
    !isTaskPushNotificationType(value.type) ||
    typeof value.eventId !== "string" ||
    typeof value.taskId !== "string" ||
    typeof value.url !== "string" ||
    !uuidPattern.test(value.eventId) ||
    !uuidPattern.test(value.taskId)
  ) {
    return null;
  }
  if (value.url !== `${expectedPath(value.type)}?taskId=${value.taskId}`) {
    return null;
  }
  return value as unknown as TaskPushPayload;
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
  if (parameters.length !== 1 || parameters[0]?.[0] !== "taskId") return null;
  const taskId = parameters[0]?.[1];
  if (!taskId || !uuidPattern.test(taskId)) return null;
  return `${url.pathname}?taskId=${taskId}`;
}

export function taskNotificationOptions(payload: TaskPushPayload): NotificationOptions {
  return {
    body: taskPushNotificationBodies[payload.type],
    data: { url: payload.url },
    icon: "/pwa-192x192.png",
    tag: `barrels-push-${payload.eventId}`,
  };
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
