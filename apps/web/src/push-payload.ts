export const deadlinePushNotificationTitle = "Barrels Hub";
export const deadlinePushNotificationBody =
  "Un task atribuit ție are termenul depășit.";

export interface DeadlinePushPayload {
  eventId: string;
  taskId: string;
  type: "TASK_DEADLINE_OVERDUE";
  url: string;
  v: 1;
}

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

export function parseDeadlinePushPayload(value: unknown): DeadlinePushPayload | null {
  if (!isRecord(value)) return null;
  const keys = Object.keys(value).sort();
  if (keys.join(",") !== "eventId,taskId,type,url,v") return null;
  if (
    value.v !== 1 ||
    value.type !== "TASK_DEADLINE_OVERDUE" ||
    typeof value.eventId !== "string" ||
    typeof value.taskId !== "string" ||
    typeof value.url !== "string" ||
    !uuidPattern.test(value.eventId) ||
    !uuidPattern.test(value.taskId) ||
    value.url !== `/tasks?taskId=${value.taskId}`
  ) {
    return null;
  }
  return value as unknown as DeadlinePushPayload;
}

export function allowedTaskNotificationTarget(
  value: unknown,
  origin: string,
): string | null {
  if (typeof value !== "string") return null;
  let url: URL;
  try {
    url = new URL(value, origin);
  } catch {
    return null;
  }
  if (url.origin !== origin || url.pathname !== "/tasks" || url.hash) return null;
  const parameters = [...url.searchParams.entries()];
  if (parameters.length !== 1 || parameters[0]?.[0] !== "taskId") return null;
  const taskId = parameters[0]?.[1];
  if (!taskId || !uuidPattern.test(taskId)) return null;
  return `/tasks?taskId=${taskId}`;
}

export function deadlineNotificationOptions(payload: DeadlinePushPayload): NotificationOptions {
  return {
    body: deadlinePushNotificationBody,
    data: { url: payload.url },
    icon: "/pwa-192x192.png",
    tag: `barrels-deadline-${payload.eventId}`,
  };
}
