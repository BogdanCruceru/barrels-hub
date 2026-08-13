import { z } from "zod";

export const workRequestKinds = ["PROBLEM_REPORT", "APPROVAL_REQUEST", "SUGGESTION"] as const;
export type WorkRequestKind = (typeof workRequestKinds)[number];

export const roleCodes = [
  "EXECUTIVE_MANAGER",
  "DIVISION_MANAGER",
  "LOCATION_MANAGER",
  "DEPARTMENT_MANAGER",
  "STAFF",
  "CASHIER",
  "WAREHOUSE_STAFF",
  "ACCOUNTING",
  "TECHNICAL",
  "MARKETING",
  "EXTERNAL_PARTNER",
] as const;
export type RoleCode = (typeof roleCodes)[number];

export const adminCreateUserSchema = z
  .object({
    active: z.boolean().default(true),
    displayName: z.string().trim().min(3).max(120),
    email: z.string().trim().email().max(200).optional(),
    employeeCode: z.string().trim().min(3).max(80).optional(),
    locationIds: z.array(z.string().uuid()).min(1),
    roles: z.array(z.enum(roleCodes)).min(1),
    secret: z.string().min(4).max(100),
  })
  .superRefine((value, context) => {
    if (!value.email && !value.employeeCode) {
      context.addIssue({
        code: "custom",
        message: "E-mailul sau codul de angajat este obligatoriu.",
        path: ["email"],
      });
    }
  });
export type AdminCreateUserInput = z.infer<typeof adminCreateUserSchema>;

export const adminUpdateUserSchema = z
  .object({
    active: z.boolean(),
    displayName: z.string().trim().min(3).max(120),
    email: z.string().trim().email().max(200).nullable().optional(),
    employeeCode: z.string().trim().min(3).max(80).nullable().optional(),
    locationIds: z.array(z.string().uuid()).min(1),
    roles: z.array(z.enum(roleCodes)).min(1),
    secret: z.string().min(4).max(100).optional(),
  })
  .superRefine((value, context) => {
    if (!value.email && !value.employeeCode) {
      context.addIssue({
        code: "custom",
        message: "E-mailul sau codul de angajat este obligatoriu.",
        path: ["email"],
      });
    }
  });
export type AdminUpdateUserInput = z.infer<typeof adminUpdateUserSchema>;

export interface AdminUserDto {
  active: boolean;
  createdAt: string;
  displayName: string;
  email?: string;
  employeeCode?: string;
  id: string;
  locationIds: string[];
  roles: RoleCode[];
  updatedAt: string;
}

export const scopeKinds = [
  "OWN",
  "TEAM",
  "DEPARTMENT",
  "LOCATION",
  "LOCATION_SET",
  "DIVISION",
  "ORGANIZATION",
  "EXTERNAL_ASSIGNMENT",
] as const;
export type ScopeKind = (typeof scopeKinds)[number];

export const workRequestStatuses = [
  "NEW",
  "SUBMITTED",
  "AWAITING_TRIAGE",
  "AWAITING_ASSIGNMENT_APPROVAL",
  "TRIAGE",
  "IN_REVIEW",
  "ASSIGNED",
  "IN_PROGRESS",
  "WAITING",
  "RESOLVED",
  "VERIFIED",
  "CLOSED",
  "APPROVED",
  "REJECTED",
  "ACCEPTED",
  "IMPLEMENTED",
  "REOPENED",
  "CANCELLED",
] as const;
export type WorkRequestStatus = (typeof workRequestStatuses)[number];

export const assignmentProposalStatuses = [
  "PENDING",
  "APPROVED",
  "APPROVED_WITH_CHANGE",
  "REJECTED",
] as const;
export type AssignmentProposalStatus = (typeof assignmentProposalStatuses)[number];

export const taskStatuses = [
  "ASSIGNED",
  "ACKNOWLEDGED",
  "IN_PROGRESS",
  "BLOCKED",
  "RESOLVED",
] as const;
export type TaskStatus = (typeof taskStatuses)[number];

export const taskTransitionSchema = z
  .object({
    action: z.enum(["MARK_SEEN", "ACKNOWLEDGE", "START", "BLOCK", "RESUME", "RESOLVE"]),
    note: z.string().trim().max(2000).optional(),
  })
  .superRefine((value, context) => {
    if ((value.action === "BLOCK" || value.action === "RESOLVE") && !value.note) {
      context.addIssue({
        code: "custom",
        message:
          value.action === "BLOCK"
            ? "Motivul blocajului este obligatoriu."
            : "Explicația rezolvării este obligatorie.",
        path: ["note"],
      });
    }
  });
export type TaskTransitionInput = z.infer<typeof taskTransitionSchema>;

export const taskVerificationSchema = z
  .object({
    action: z.enum(["CONFIRM_CLOSE", "REOPEN"]),
    reason: z.string().trim().max(2000).optional(),
  })
  .superRefine((value, context) => {
    if (value.action === "REOPEN" && !value.reason) {
      context.addIssue({
        code: "custom",
        message: "Motivul redeschiderii este obligatoriu.",
        path: ["reason"],
      });
    }
  });
export type TaskVerificationInput = z.infer<typeof taskVerificationSchema>;

export const createWorkRequestSchema = z
  .object({
    kind: z.enum(workRequestKinds),
    locationId: z.string().uuid(),
    title: z.string().trim().min(3).max(160),
    description: z.string().trim().min(3).max(5000),
    categoryCode: z.string().trim().min(1).max(80).optional(),
    reportedSeverity: z.enum(["CRITICAL", "HIGH", "NORMAL", "LOW"]).optional(),
    recommendedAssigneeId: z.string().uuid().optional(),
    recommendationReason: z.string().trim().max(1000).optional(),
    requestedDecision: z.string().trim().min(3).max(2000).optional(),
    expectedBenefit: z.string().trim().min(3).max(2000).optional(),
  })
  .superRefine((value, context) => {
    if (value.kind === "APPROVAL_REQUEST" && !value.requestedDecision) {
      context.addIssue({
        code: "custom",
        message: "Decizia solicitată este obligatorie.",
        path: ["requestedDecision"],
      });
    }

    if (value.kind === "SUGGESTION" && !value.expectedBenefit) {
      context.addIssue({
        code: "custom",
        message: "Beneficiul așteptat este obligatoriu.",
        path: ["expectedBenefit"],
      });
    }
  });

export type CreateWorkRequestInput = z.infer<typeof createWorkRequestSchema>;

export const directAssignmentSchema = z.object({
  assigneeId: z.string().uuid(),
});
export type DirectAssignmentInput = z.infer<typeof directAssignmentSchema>;

export const assignmentDecisionSchema = z
  .object({
    action: z.enum(["APPROVE", "CHANGE", "REJECT"]),
    assigneeId: z.string().uuid().optional(),
    reason: z.string().trim().max(1000).optional(),
  })
  .superRefine((value, context) => {
    if (value.action === "CHANGE" && !value.assigneeId) {
      context.addIssue({
        code: "custom",
        message: "Noul responsabil este obligatoriu.",
        path: ["assigneeId"],
      });
    }
    if (value.action === "REJECT" && !value.reason) {
      context.addIssue({
        code: "custom",
        message: "Motivul respingerii este obligatoriu.",
        path: ["reason"],
      });
    }
  });
export type AssignmentDecisionInput = z.infer<typeof assignmentDecisionSchema>;

export interface DirectoryUserDto {
  displayName: string;
  id: string;
  locationIds: string[];
  roles: RoleCode[];
}

export interface AssignmentProposalDto {
  decidedAt?: string;
  decidedById?: string;
  decisionReason?: string;
  finalAssigneeId?: string;
  finalAssigneeName?: string;
  id: string;
  proposedAssigneeId: string;
  proposedAssigneeName: string;
  proposedAt: string;
  proposedById: string;
  reason?: string;
  status: AssignmentProposalStatus;
}

export interface TaskDto {
  acknowledgedAt?: string;
  assigneeId: string;
  assigneeName: string;
  blockReason?: string;
  blockedAt?: string;
  code: string;
  createdAt: string;
  description: string;
  id: string;
  locationId: string;
  managerDecision?: "CLOSED" | "REOPENED";
  reopenedAt?: string;
  reopenReason?: string;
  resolutionNotes?: string;
  resolvedAt?: string;
  seenAt?: string;
  sourceRequestCode: string;
  sourceRequestId: string;
  startedAt?: string;
  status: TaskStatus;
  title: string;
  updatedAt: string;
  verificationNote?: string;
  verifiedAt?: string;
  verifiedById?: string;
}

export interface TaskSummaryDto {
  active: number;
  assigned: number;
  blocked: number;
  inProgress: number;
  unread: number;
}

export const managerNotificationTypes = ["TASK_BLOCKED", "TASK_RESOLVED"] as const;
export type ManagerNotificationType = (typeof managerNotificationTypes)[number];

export interface ManagerNotificationDto {
  assigneeName: string;
  createdAt: string;
  id: string;
  locationId: string;
  message: string;
  read: boolean;
  readAt?: string;
  requestCode: string;
  requestId: string;
  taskCode: string;
  taskId: string;
  taskManagerDecision?: "CLOSED" | "REOPENED";
  taskStatus?: TaskStatus;
  title: string;
  type: ManagerNotificationType;
}

export interface ManagerNotificationSummaryDto {
  blocked: number;
  resolved: number;
  unread: number;
}

export const pushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(2000),
  expirationTime: z.number().nullable().optional(),
  keys: z.object({
    auth: z.string().min(16).max(300),
    p256dh: z.string().min(32).max(300),
  }),
});
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;

export interface PushConfigurationDto {
  enabled: boolean;
  publicKey?: string;
}

export interface PushDeliverySummaryDto {
  failed: number;
  sent: number;
  subscriptions: number;
}

export const pushTestSchema = z.object({ endpoint: z.string().url().max(2000) });
export type PushTestInput = z.infer<typeof pushTestSchema>;

export interface WorkRequestDto extends CreateWorkRequestInput {
  assignedTaskId?: string;
  assignmentProposal?: AssignmentProposalDto;
  closedAt?: string;
  id: string;
  code: string;
  status: WorkRequestStatus;
  reporterId: string;
  reopenedAt?: string;
  reopenReason?: string;
  createdAt: string;
  updatedAt: string;
  verifiedById?: string;
}

export interface AuthPrincipal {
  userId: string;
  displayName: string;
  roles: RoleCode[];
  locationIds: string[];
}

export interface LoginInput {
  identifier: string;
  method: "EMAIL" | "PIN";
  secret: string;
}

export interface LoginResult {
  accessToken: string;
  principal: AuthPrincipal;
}

export const pilotLocations = [
  { id: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01", code: "BP", name: "Barrels Pub" },
  { id: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02", code: "RN", name: "Restaurant Nava" },
  { id: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a03", code: "CP", name: "Corner Pub" },
] as const;
