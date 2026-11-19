import { z } from "zod";

export const taskJustificationIdSchema = z.uuid().transform(id => id.toLowerCase());
export const createTaskJustificationSchema = z.object({ assignmentCycleId: taskJustificationIdSchema.nullable() }).strict();
export const respondTaskJustificationSchema = z.object({ reason: z.string().trim().min(1).max(2000) }).strict();

const reviewOperation = { operationId: taskJustificationIdSchema, predecessorId: taskJustificationIdSchema.nullable() };
export const reviewTaskJustificationSchema = z.discriminatedUnion("kind", [
  z.object({ ...reviewOperation, kind: z.literal("ANALYZED") }).strict(),
  z.object({ ...reviewOperation, kind: z.literal("CLARIFICATION_REQUESTED"), message: z.string().trim().min(1).max(2000) }).strict(),
  z.object({ ...reviewOperation, kind: z.literal("CLARIFICATION_RESPONDED"), message: z.string().trim().min(1).max(2000) }).strict(),
]);
export type ReviewTaskJustificationInput = z.infer<typeof reviewTaskJustificationSchema>;
export interface TaskJustificationReviewEventDto {
  id: string;
  actorId: string;
  actorName: string;
  kind: ReviewTaskJustificationInput["kind"];
  message: string | null;
  predecessorId: string | null;
  ordinal: string;
  createdAt: string;
}

export interface TaskJustificationDto {
  id: string;
  assignmentCycleId: string;
  state: "PENDING" | "COMPLETED" | "INVALIDATED";
  createdAt: string;
  completedAt: string | null;
  reason: string | null;
  respondedByName?: string;
  canRespond: boolean;
  reviewEvents?: TaskJustificationReviewEventDto[];
  reviewHeadId?: string | null;
  canReview?: boolean;
  canClarify?: boolean;
  canRespondToClarification?: boolean;
}

export interface TaskJustificationContextDto {
  assignmentCycleId: string | null;
  canCreate: boolean;
  requests: TaskJustificationDto[];
}

export interface TaskJustificationNotificationDto {
  id: string;
  taskId: string;
  taskCode: string;
  title: string;
  justificationRequestId: string;
  assignmentCycleId: string;
  type: "JUSTIFICATION_REQUESTED" | "JUSTIFICATION_RESPONDED" | "JUSTIFICATION_ANALYZED" | "JUSTIFICATION_CLARIFICATION_REQUESTED" | "JUSTIFICATION_CLARIFICATION_RESPONDED";
  currentAssignment: boolean;
  state: TaskJustificationDto["state"];
  createdAt: string;
  read: boolean;
  reason: string | null;
}
