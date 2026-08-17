import { describe, expect, it } from "vitest";
import {
  allowedTaskNotificationTarget,
  deadlineNotificationOptions,
  deadlinePushNotificationBody,
  deadlinePushNotificationTitle,
  parseDeadlinePushPayload,
} from "./push-payload";

const eventId = "cb0a820a-1f83-4ef2-9749-fb1f6088e9ec";
const taskId = "67838862-429b-4c0c-a4c2-f6767fc57b82";
const payload = {
  eventId,
  taskId,
  type: "TASK_DEADLINE_OVERDUE",
  url: `/tasks?taskId=${taskId}`,
  v: 1,
} as const;

describe("deadline push payload", () => {
  it("accepts only the strict versioned deadline payload", () => {
    expect(parseDeadlinePushPayload(payload)).toEqual(payload);
    expect(parseDeadlinePushPayload({ ...payload, secret: "unexpected" })).toBeNull();
  });

  it("ignores malformed payloads safely", () => {
    expect(parseDeadlinePushPayload(undefined)).toBeNull();
    expect(parseDeadlinePushPayload({ ...payload, eventId: "not-a-uuid" })).toBeNull();
    expect(parseDeadlinePushPayload({ ...payload, v: 2 })).toBeNull();
    expect(parseDeadlinePushPayload({ ...payload, url: "/tasks" })).toBeNull();
  });

  it("builds a generic privacy-safe notification with a stable event tag", () => {
    const parsed = parseDeadlinePushPayload(payload);
    expect(parsed).not.toBeNull();
    const options = deadlineNotificationOptions(parsed!);
    expect(deadlinePushNotificationTitle).toBe("Barrels Hub");
    expect(deadlinePushNotificationBody).toBe(
      "Un task atribuit ție are termenul depășit.",
    );
    expect(options).toMatchObject({
      body: deadlinePushNotificationBody,
      data: { url: payload.url },
      tag: `barrels-deadline-${eventId}`,
    });
    expect(JSON.stringify(options)).not.toMatch(/username|pin|jwt|location|description/i);
  });
});

describe("notification click target", () => {
  const origin = "https://hub.barrels.example";

  it("accepts the same-origin task route with one UUID taskId", () => {
    expect(allowedTaskNotificationTarget(payload.url, origin)).toBe(payload.url);
  });

  it("refuses external and protocol-relative URLs", () => {
    expect(allowedTaskNotificationTarget(`https://evil.example/tasks?taskId=${taskId}`, origin)).toBeNull();
    expect(allowedTaskNotificationTarget(`//evil.example/tasks?taskId=${taskId}`, origin)).toBeNull();
  });

  it("refuses malformed, extra-parameter and non-task routes", () => {
    expect(allowedTaskNotificationTarget("not a url", origin)).toBeNull();
    expect(allowedTaskNotificationTarget(`/tasks?taskId=${taskId}&next=/admin`, origin)).toBeNull();
    expect(allowedTaskNotificationTarget(`/admin?taskId=${taskId}`, origin)).toBeNull();
  });
});
