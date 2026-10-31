import { isUUID } from "class-validator";

// A review alert requires a known canonical requester distinct from its recipient.
export function canReceiveApprovalReviewAlert(reporterId: unknown, recipientId: string): boolean {
  return typeof reporterId === "string" && isUUID(reporterId) && isUUID(recipientId) &&
    reporterId.toLowerCase() !== recipientId.toLowerCase();
}
