import { describe, expect, it } from "vitest";
import {
  allowedPushNotificationTarget,
  allowedTaskNotificationTarget,
  deadlineNotificationOptions,
  parseDeadlinePushPayload,
  parseRequestPushPayload,
  parsePushPayload,
  parseTaskPushPayload,
  pushNotificationOptions,
  pushNotificationTitle,
  requestPushNotificationBodies,
  requestPushNotificationTitles,
  taskNotificationOptions,
  taskPushNotificationBodies,
  taskPushNotificationTitle,
} from "./push-payload";

const eventId = "cb0a820a-1f83-4ef2-9749-fb1f6088e9ec";
const taskId = "67838862-429b-4c0c-a4c2-f6767fc57b82";
const requestId = "84f652d3-12c0-4e31-8373-1a4785fb58ef";
const cases = [
  ["TASK_ACKNOWLEDGED", "Un task a fost preluat.", "/tasks"],
  ["TASK_STARTED", "Lucrul la un task a început.", "/tasks"],
  ["TASK_CONVERSATION_MESSAGE", "Ai un mesaj nou în conversația unui task.", "/tasks"],
  ["TASK_JUSTIFICATION_REQUESTED", "Ți s-a solicitat justificarea nepreluării unui task.", "/tasks"],
  ["TASK_ASSIGNED", "Ai primit un task nou.", "/tasks"],
  ["TASK_REASSIGNED", "Ți-a fost reatribuit un task.", "/tasks"],
  ["TASK_DEADLINE_UPDATED", "Termenul taskului tău a fost actualizat.", "/tasks"],
  ["TASK_DEADLINE_OVERDUE", "Un task atribuit ție are termenul depășit.", "/tasks"],
  ["TASK_BLOCKED", "Un task blocat necesită atenția ta.", "/tasks"],
  ["TASK_BLOCKED_CLARIFICATION", "Managerul a clarificat un blocaj; poți continua lucrul.", "/tasks"],
  ["TASK_BLOCKAGE_REVIEW_DUE", "Un blocaj necesită reevaluare.", "/tasks"],
  ["TASK_RESUMED", "Lucrul la un task a fost reluat cu un termen nou.", "/tasks"],
  ["TASK_RESOLVED", "Un task raportat ca rezolvat așteaptă verificarea.", "/inbox"],
  ["TASK_REOPENED", "Un task a fost redeschis și necesită atenție.", "/tasks"],
  ["TASK_CLOSED", "Rezolvarea unui task a fost confirmată.", "/tasks"],
  ["TASK_ADMIN_CLOSED", "Un task a fost închis administrativ.", "/tasks"],
] as const;

function payload(type: (typeof cases)[number][0], path: string) {
  return {
    eventId,
    taskId,
    type,
    url: `${path}?taskId=${taskId}${type === "TASK_CONVERSATION_MESSAGE" ? "&conversation=1" : ""}`,
    v: 1,
  } as const;
}

describe("generic task push payload", () => {
  it.each(cases)("accepts %s with its generic text and strict route", (type, body, path) => {
    const candidate = payload(type, path);
    const parsed = parseTaskPushPayload(candidate);

    expect(parsed).toEqual(candidate);
    if (!parsed) throw new Error(`Payload ${type} was not parsed.`);
    expect(taskPushNotificationBodies[type]).toBe(body);
    expect(taskNotificationOptions(parsed)).toMatchObject({
      body,
      data: { url: candidate.url },
      tag: `barrels-push-${eventId}`,
    });
  });

  it("keeps the deadline compatibility helper strict", () => {
    const deadline = payload("TASK_DEADLINE_OVERDUE", "/tasks");
    const parsed = parseDeadlinePushPayload(deadline);
    expect(parsed).toEqual(deadline);
    if (!parsed) throw new Error("Deadline payload was not parsed.");
    expect(deadlineNotificationOptions(parsed)).toEqual(taskNotificationOptions(parsed));
    expect(parseDeadlinePushPayload(payload("TASK_ASSIGNED", "/tasks"))).toBeNull();
  });

  it("renders the confirmed resume-plan deadline without reassignment wording", () => {
    const dueAt = "2030-08-23T10:07:00.000Z";
    const candidate = {
      dueAt,
      eventId,
      taskId,
      type: "TASK_RESUME_PLAN_CONFIRMED",
      url: `/tasks?taskId=${taskId}`,
      v: 1,
    } as const;
    const parsed = parseTaskPushPayload(candidate);

    expect(parsed).toEqual(candidate);
    if (!parsed) throw new Error("Confirmation payload was not parsed.");
    const options = taskNotificationOptions(parsed);
    expect(options.body).toBe(
      `Managerul a confirmat planul de reluare. Termen: ${new Date(dueAt).toLocaleString("ro-RO")}.`,
    );
    expect(options.body).not.toMatch(/reatribuit/i);
  });

  it("renders the scheduled blockage review timestamp without exposing internal state", () => {
    const reviewAt = "2030-08-23T10:07:00.000Z";
    const candidate = {
      eventId,
      reviewAt,
      taskId,
      type: "TASK_BLOCKAGE_REVIEW_SCHEDULED",
      url: `/tasks?taskId=${taskId}`,
      v: 1,
    } as const;
    const parsed = parseTaskPushPayload(candidate);
    expect(parsed).toEqual(candidate);
    if (!parsed) throw new Error("Scheduled review payload was not parsed.");
    expect(taskNotificationOptions(parsed).body).toBe(
      `Managerul a luat act de blocaj. Reevaluare programată pentru ${new Date(reviewAt).toLocaleString("ro-RO")}.`,
    );
    expect(parseTaskPushPayload({ ...candidate, reviewAt: "invalid" })).toBeNull();
    expect(parseTaskPushPayload({ ...candidate, blockedAt: reviewAt })).toBeNull();
  });

  it("ignores malformed, external-route and extended payloads safely", () => {
    const assigned = payload("TASK_ASSIGNED", "/tasks");
    expect(parseTaskPushPayload(undefined)).toBeNull();
    expect(parseTaskPushPayload({ ...assigned, eventId: "not-a-uuid" })).toBeNull();
    expect(parseTaskPushPayload({ ...assigned, v: 2 })).toBeNull();
    expect(parseTaskPushPayload({ ...assigned, type: "TASK_UNKNOWN" })).toBeNull();
    expect(parseTaskPushPayload({ ...assigned, secret: "unexpected" })).toBeNull();
    expect(
      parseTaskPushPayload({
        eventId,
        taskId,
        type: "TASK_RESUME_PLAN_CONFIRMED",
        url: `/tasks?taskId=${taskId}`,
        v: 1,
      }),
    ).toBeNull();
    expect(parseTaskPushPayload({ ...assigned, url: `/inbox?taskId=${taskId}` })).toBeNull();
    expect(
      parseTaskPushPayload({
        ...payload("TASK_RESOLVED", "/inbox"),
        url: `/tasks?taskId=${taskId}`,
      }),
    ).toBeNull();
  });

  it("keeps new conversation events generic, distinct and eligible for system sound", () => {
    const message = payload("TASK_CONVERSATION_MESSAGE", "/tasks");
    expect(parseTaskPushPayload({ ...message, text: "Private content" })).toBeNull();
    expect(parseTaskPushPayload({ ...message, authorName: "Private name" })).toBeNull();
    expect(parseTaskPushPayload({ ...message, url: `/tasks?taskId=${taskId}` })).toBeNull();
    expect(parseTaskPushPayload({ ...payload("TASK_STARTED", "/tasks"), url: message.url })).toBeNull();
    const first = taskNotificationOptions(message);
    const second = taskNotificationOptions({ ...message, eventId: requestId });
    expect(first.tag).not.toBe(second.tag);
    expect(first.silent).toBeUndefined();
    expect(first).not.toHaveProperty("renotify");
    expect(first.data).toEqual({ url: message.url });
  });

  it("builds privacy-safe notifications with a stable event tag", () => {
    const options = taskNotificationOptions(payload("TASK_ASSIGNED", "/tasks"));
    expect(taskPushNotificationTitle).toBe("Barrels Hub");
    expect(JSON.stringify(options)).not.toMatch(
      /username|pin|jwt|location|description|recipientUserId|expected/i,
    );
  });
});

describe("request review push payload", () => {
  it.each([
    ["APPROVAL_FULFILLMENT_COMPLETED", "Acțiune finalizată", "Acțiunea pentru aprobarea ta a fost finalizată și verificată."],
    [
      "APPROVAL_REQUEST_APPROVED",
      "Decizie pentru cererea ta",
      "Cererea ta de aprobare a fost aprobată.",
    ],
    [
      "APPROVAL_REQUEST_REJECTED",
      "Decizie pentru cererea ta",
      "Cererea ta de aprobare a fost respinsă.",
    ],
    [
      "APPROVAL_REQUEST_SUBMITTED",
      "Cerere nouă de aprobare",
      "Ai o cerere nouă care necesită atenție.",
    ],
    ["PROBLEM_REPORT_SUBMITTED", "Problemă nouă", "Ai o problemă nouă care necesită atenție."],
    ["SUGGESTION_ACCEPTED", "Decizie pentru sugestia ta", "Sugestia ta a fost acceptată."],
    ["SUGGESTION_REJECTED", "Decizie pentru sugestia ta", "Sugestia ta a fost respinsă."],
    ["SUGGESTION_SUBMITTED", "Sugestie nouă", "Ai o sugestie nouă care necesită atenție."],
  ] as const)("accepts %s with exact safe copy", (type, title, body) => {
    const candidate = {
      eventId,
      requestId,
      type,
      url: `/inbox?requestId=${requestId}`,
      v: 1,
    } as const;
    const parsed = parseRequestPushPayload(candidate);

    expect(parsed).toEqual(candidate);
    if (!parsed) throw new Error(`Payload ${type} was not parsed.`);
    expect(requestPushNotificationTitles[type]).toBe(title);
    expect(requestPushNotificationBodies[type]).toBe(body);
    expect(pushNotificationTitle(parsed)).toBe(title);
    expect(pushNotificationOptions(parsed)).toMatchObject({
      body,
      data: { url: candidate.url },
      tag: `barrels-push-${eventId}`,
    });
    expect(JSON.stringify(pushNotificationOptions(parsed))).not.toMatch(
      /description|expectedBenefit|requestedDecision|reporterId|recipientUserId/i,
    );
  });

  it("rejects malformed request payloads and unsafe routes", () => {
    const candidate = {
      eventId,
      requestId,
      type: "SUGGESTION_SUBMITTED",
      url: `/inbox?requestId=${requestId}`,
      v: 1,
    } as const;
    expect(parseRequestPushPayload({ ...candidate, requestId: "invalid" })).toBeNull();
    expect(
      parseRequestPushPayload({ ...candidate, url: `/requests?requestId=${requestId}` }),
    ).toBeNull();
    expect(parseRequestPushPayload({ ...candidate, secret: "unexpected" })).toBeNull();
  });
});

describe("notification click target", () => {
  const origin = "https://hub.barrels.example";

  it("accepts only the same-origin task and inbox routes with one UUID taskId", () => {
    expect(allowedTaskNotificationTarget(`/tasks?taskId=${taskId}`, origin)).toBe(
      `/tasks?taskId=${taskId}`,
    );
    expect(allowedTaskNotificationTarget(`/inbox?taskId=${taskId}`, origin)).toBe(
      `/inbox?taskId=${taskId}`,
    );
  });

  it("opens the conversation on the same Task and rejects noncanonical qualifiers", () => {
    const conversation = `/tasks?taskId=${taskId}&conversation=1`;
    expect(allowedPushNotificationTarget(conversation, origin)).toBe(conversation);
    for (const url of [
      `/tasks?taskId=${taskId}&conversation=0`,
      `/tasks?taskId=${taskId}&conversation=1&next=/admin`,
      `/tasks?taskId=${taskId}&conversation=1&conversation=1`,
      `/inbox?taskId=${taskId}&conversation=1`,
      `https://other.example${conversation}`,
    ]) expect(allowedPushNotificationTarget(url, origin)).toBeNull();
  });

  it("accepts the exact same-origin Inbox request target", () => {
    expect(allowedPushNotificationTarget(`/inbox?requestId=${requestId}`, origin)).toBe(
      `/inbox?requestId=${requestId}`,
    );
    expect(
      allowedPushNotificationTarget(`https://evil.example/inbox?requestId=${requestId}`, origin),
    ).toBeNull();
    expect(
      allowedPushNotificationTarget(`/inbox?requestId=${requestId}&next=/admin`, origin),
    ).toBeNull();
  });

  it("refuses external, protocol-relative, malformed and extra-parameter URLs", () => {
    expect(
      allowedTaskNotificationTarget(`https://evil.example/tasks?taskId=${taskId}`, origin),
    ).toBeNull();
    expect(
      allowedTaskNotificationTarget(`//evil.example/tasks?taskId=${taskId}`, origin),
    ).toBeNull();
    expect(allowedTaskNotificationTarget("not a url", origin)).toBeNull();
    expect(allowedTaskNotificationTarget(`/tasks?taskId=${taskId}&next=/admin`, origin)).toBeNull();
    expect(allowedTaskNotificationTarget(`/admin?taskId=${taskId}`, origin)).toBeNull();
    expect(allowedTaskNotificationTarget(`/tasks?taskId=${taskId}#secret`, origin)).toBeNull();
  });
});

it("limits general notifications to generic content and the exact same-origin thread",()=>{
  const payload={v:1 as const,type:"COMMUNICATION_MESSAGE" as const,eventId,conversationId:taskId,url:"/communications/"+taskId};
  expect(parsePushPayload(payload)).toEqual(payload);
  expect(parsePushPayload({...payload,subject:"privat"})).toBeNull();
  expect(parsePushPayload({...payload,url:"/communications/"+requestId})).toBeNull();
  expect(pushNotificationOptions(payload).body).toBe("Mesaj nou");
  expect(pushNotificationTitle(payload)).toBe(taskPushNotificationTitle);
  const origin="https://example.invalid";expect(allowedPushNotificationTarget(payload.url,origin)).toBe(payload.url);
  for(const path of ["https://other.invalid"+payload.url,payload.url+"?media=x",payload.url+"#x"])expect(allowedPushNotificationTarget(path,origin)).toBeNull();
});
