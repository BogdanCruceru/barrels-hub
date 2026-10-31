import { randomUUID } from "node:crypto";
import { createLinkedApprovalSchema, linkedApprovalDecisionSchema, supersedeLinkedApprovalSchema } from "@barrels/contracts";
import { describe, expect, it } from "vitest";

describe("Executive-first compatible contracts", () => {
  const fields = { title: "Approval title", description: "Approval description", requestedDecision: "Requested decision", blocksCompletion: true };
  it("validates an optional separate comment and preserves mandatory rejection reason", () => {
    expect(linkedApprovalDecisionSchema.parse({ decision: "APPROVE", decisionComment: "  Test  " }).decisionComment).toBe("Test");
    expect(linkedApprovalDecisionSchema.safeParse({ decision: "APPROVE" }).success).toBe(true);
    expect(linkedApprovalDecisionSchema.safeParse({ decision: "REJECT", decisionComment: "Test" }).success).toBe(false);
    expect(linkedApprovalDecisionSchema.safeParse({ decision: "APPROVE", decisionComment: "x".repeat(2001) }).success).toBe(false);
  });
  it("resolves omitted creation routing to the fixed compatibility values", () => {
    expect(createLinkedApprovalSchema.parse(fields)).toEqual({ ...fields,
      approvalAuthorityType: "EXECUTIVE", approvalDivisionId: null, fulfillmentDivisionId: null });
  });
  it("still represents historical Division authority without granting new creation policy", () => {
    expect(createLinkedApprovalSchema.safeParse({ ...fields, approvalAuthorityType: "DIVISION", approvalDivisionId: randomUUID() }).success).toBe(true);
  });
  it("accepts old decision shape and extends it with explicit no-follow-up or Division", () => {
    for (const input of [{ decision: "APPROVE" }, { decision: "APPROVE", fulfillmentDivisionId: null },
      { decision: "APPROVE", fulfillmentDivisionId: randomUUID(), fulfillmentAssigneeId: randomUUID(), fulfillmentDueAt: "2099-01-01T10:00:00+03:00" }]) {
      expect(linkedApprovalDecisionSchema.safeParse(input).success).toBe(true);
    }
  });
  it.each([null, "not-an-id", randomUUID()])("rejects any follow-up choice on REJECT: %s", fulfillmentDivisionId => {
    expect(linkedApprovalDecisionSchema.safeParse({ decision: "REJECT", decisionReason: "No", fulfillmentDivisionId }).success).toBe(false);
  });
  it.each(["approvalAuthorityType", "approvalDivisionId", "fulfillmentDivisionId", "linkedApprovalWorkflow"])("revision rejects requester-owned %s", field => {
    const { blocksCompletion: _ignored, ...revision } = fields;
    expect(supersedeLinkedApprovalSchema.safeParse({ ...revision, [field]: randomUUID() }).success).toBe(false);
  });
});
