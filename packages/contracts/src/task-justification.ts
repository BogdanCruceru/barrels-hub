import { z } from "zod";

export const taskJustificationIdSchema = z.uuid().transform(id => id.toLowerCase());
export const createTaskJustificationSchema = z.object({ assignmentCycleId: taskJustificationIdSchema.nullable() }).strict();
export const respondTaskJustificationSchema = z.object({ reason: z.string().trim().min(1).max(2000) }).strict();

export interface TaskJustificationDto {
  id: string;
  assignmentCycleId: string;
  state: "PENDING" | "COMPLETED" | "INVALIDATED";
  createdAt: string;
  completedAt: string | null;
  reason: string | null;
  canRespond: boolean;
}

export interface TaskJustificationContextDto {
  assignmentCycleId: string | null;
  canCreate: boolean;
  requests: TaskJustificationDto[];
}
