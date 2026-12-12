import type { AiHelpReply } from "@barrels/contracts";
import { availableGuides, normalizeHelpText } from "./help-guides";

const approvedGuideIds = new Set([
  "open-requests", "open-tasks", "open-inbox", "request-status", "request-clarification",
  "product-overview", "request-task-flow", "inbox-notices",
]);
const approvedGuides = new Map(availableGuides(["general"])
  .filter(guide => approvedGuideIds.has(guide.id))
  .map(guide => [guide.id, guide]));

const methods = new Map([
  ["cum prioritizez lucrarile", "Ordonează lucrările după impact și termen. Confirmă responsabilul înainte de escaladare."],
  ["cum compar doua perioade", "Compară intervale de aceeași durată și explică ce lipsește din eșantion înainte de a interpreta diferențele."],
]);

export function copyableHelpText(reply: AiHelpReply, question: string): string | undefined {
  // Select only server-authored text. Neither generated prose nor the question is a clipboard source.
  if (reply.result || !["answered", "guide", "clarify"].includes(reply.status)) return;
  const method = methods.get(normalizeHelpText(question).trim().replace(/\?$/, "").trim());
  if (method) return method;
  if (reply.status === "clarify") return;
  const guide = reply.sources.map(source => approvedGuides.get(source.id)).find(item => item !== undefined);
  if (guide) return [guide.title, ...guide.steps].join("\n");
}
