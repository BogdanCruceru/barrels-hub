import { z } from "zod";
export * from "./communications";
export * from "./ai-help";

export const workRequestKinds = ["PROBLEM_REPORT", "APPROVAL_REQUEST", "SUGGESTION"] as const;
export type WorkRequestKind = (typeof workRequestKinds)[number];

import {roleCodes,type RoleCode} from "./roles";
export {roleCodes,type RoleCode};

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(50)
  .regex(
    /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/,
    "Numele de utilizator poate conține doar litere mici, cifre și separatorii . _ -.",
  );

export const pinSchema = z.string().regex(/^\d{4}$/, "PIN-ul trebuie să conțină exact 4 cifre.");

const accessMembershipSchema = z.object({
  locationId: z.uuid().transform((id) => id.toLowerCase()),
  divisionId: z.uuid().transform((id) => id.toLowerCase()),
}).strict();
const accessManagementScopeSchema = z.object({
  locationId: z.uuid().transform((id) => id.toLowerCase()),
  divisionId: z.uuid().transform((id) => id.toLowerCase()).nullable(),
}).strict();

// Explicit desired ACTIVE state for both complete relationship collections.
// Omission preserves all relationships; two empty arrays deactivate all active rows.
export const adminAccessConfigurationSchema = z.object({
  memberships: z.array(accessMembershipSchema).max(500),
  managementScopes: z.array(accessManagementScopeSchema).max(500),
}).strict().superRefine((value, context) => {
  for (const collection of ["memberships", "managementScopes"] as const) {
    const seen = new Set<string>();
    value[collection].forEach((pair, index) => {
      const key = `${pair.locationId}:${pair.divisionId ?? "*"}`;
      if (seen.has(key)) context.addIssue({
        code: "custom", path: [collection, index], message: "Relația este duplicată.",
      });
      seen.add(key);
    });
  }
});
export type AdminAccessConfigurationInput = z.infer<typeof adminAccessConfigurationSchema>;

export const adminCreateUserSchema = z
  .object({
    accessConfiguration: adminAccessConfigurationSchema.optional(),
    active: z.boolean().default(true),
    displayName: z.string().trim().min(3).max(120),
    email: z.string().trim().email().max(200).optional(),
    employeeCode: usernameSchema,
    locationIds: z.array(z.string().uuid()).min(1),
    roles: z.array(z.enum(roleCodes)).min(1),
    secret: pinSchema,
  });
export type AdminCreateUserInput = z.infer<typeof adminCreateUserSchema>;

export const adminAccessStateTokenSchema = z.string().regex(/^v1:[a-f0-9]{64}$/);

export const adminUpdateUserSchema = z
  .object({
    accessConfiguration: adminAccessConfigurationSchema.optional(),
    expectedAccessStateToken: adminAccessStateTokenSchema.optional(),
    active: z.boolean(),
    displayName: z.string().trim().min(3).max(120),
    email: z.string().trim().email().max(200).nullable().optional(),
    employeeCode: usernameSchema.nullable().optional(),
    locationIds: z.array(z.string().uuid()),
    roles: z.array(z.enum(roleCodes)).min(1),
    secret: pinSchema.optional(),
  })
  .superRefine((value, context) => {
    if (!value.locationIds.length && !value.expectedAccessStateToken) {
      context.addIssue({ code: "custom", message: "Selectează cel puțin o locație.", path: ["locationIds"] });
    }
    if (value.accessConfiguration !== undefined && value.expectedAccessStateToken === undefined) {
      context.addIssue({
        code: "custom",
        message: "Reîncarcă starea accesului înainte de salvare.",
        path: ["expectedAccessStateToken"],
      });
    }
    if (value.accessConfiguration === undefined && value.expectedAccessStateToken !== undefined) {
      context.addIssue({
        code: "custom",
        message: "Tokenul de acces necesită configurația agregată a accesului.",
        path: ["expectedAccessStateToken"],
      });
    }
    if (value.active && !value.employeeCode) {
      context.addIssue({
        code: "custom",
        message: "Numele de utilizator este obligatoriu pentru un cont activ.",
        path: ["employeeCode"],
      });
    }
  });
export type AdminUpdateUserInput = z.infer<typeof adminUpdateUserSchema>;

export interface AdminUserDto {
  // Server-issued precondition for aggregate edits; never construct this in the client.
  accessStateToken?: string;
  // Returned by aggregate reads/mutations, including inactive history.
  accessConfiguration?: {
    memberships: AdminUserMembershipDto[];
    managementScopes: AdminUserManagementScopeDto[];
  };
  // Requested for an individual saved configuration; omitted by legacy API clients.
  authority?: AdminUserAuthorityDto;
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

export interface AdminUserAccessStateDto extends AdminUserDto {
  accessStateToken: string;
  accessConfiguration: NonNullable<AdminUserDto["accessConfiguration"]>;
}

export type AdminRelationshipIssue =
  | "relationship_inactive"
  | "account_inactive"
  | "location_inactive"
  | "location_access_missing"
  | "division_inactive"
  | "association_inactive"
  | "role_incompatible"
  | "assignee_ineligible";

export interface AdminOrganizationPersonDto {
  userId: string;
  displayName: string;
  locationId: string;
  divisionId: string | null;
  kind: "membership" | "management_scope" | "executive";
  issue: AdminRelationshipIssue | null;
}

export interface AdminOperationalScopeDto {
  locationId: string;
  divisionId: string | null;
  readsManagedTasks: boolean;
  seesProblemQueue: boolean;
  assignsProblemsDirectly: boolean;
}

export interface AdminUserAuthorityDto {
  accessibleLocationIds: string[];
  relationships: AdminOrganizationPersonDto[];
  operationalScopes: AdminOperationalScopeDto[];
}

// Phase 1 configuration only: these records do not grant operational authority.
export const adminCreateUserManagementScopeSchema = z
  .object({
    locationId: z.uuid(),
    divisionId: z.uuid().nullable(),
  })
  .strict();

export type AdminCreateUserManagementScopeInput = z.infer<
  typeof adminCreateUserManagementScopeSchema
>;

export interface AdminUserManagementScopeDto {
  id: string;
  userId: string;
  locationId: string;
  locationCode: string;
  locationName: string;
  divisionId: string | null;
  divisionCode: string | null;
  divisionName: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export const adminCreateUserMembershipSchema = z
  .object({
    divisionId: z.string().uuid(),
    locationId: z.string().uuid(),
  })
  .strict();
export type AdminCreateUserMembershipInput = z.infer<
  typeof adminCreateUserMembershipSchema
>;

export interface AdminUserMembershipDto {
  active: boolean;
  createdAt: string;
  divisionId: string;
  id: string;
  locationId: string;
  updatedAt: string;
  userId: string;
}

const adminOrganizationCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z][A-Z0-9_]{0,63}$/);

const adminOrganizationNameSchema = z.string().trim().min(1).max(160);

export const adminCreateLocationSchema = z
  .object({
    code: adminOrganizationCodeSchema,
    name: adminOrganizationNameSchema,
  })
  .strict();
export type AdminCreateLocationInput = z.infer<typeof adminCreateLocationSchema>;

export const adminUpdateLocationSchema = z
  .object({
    name: adminOrganizationNameSchema,
  })
  .strict();
export type AdminUpdateLocationInput = z.infer<typeof adminUpdateLocationSchema>;

export interface AdminLocationDto {
  active: boolean;
  code: string;
  createdAt: string;
  id: string;
  name: string;
  updatedAt: string;
}

export const adminCreateDivisionSchema = z
  .object({
    code: adminOrganizationCodeSchema,
    name: adminOrganizationNameSchema,
  })
  .strict();
export type AdminCreateDivisionInput = z.infer<typeof adminCreateDivisionSchema>;

export const adminUpdateDivisionSchema = z
  .object({
    name: adminOrganizationNameSchema,
  })
  .strict();
export type AdminUpdateDivisionInput = z.infer<typeof adminUpdateDivisionSchema>;

export interface AdminDivisionDto {
  active: boolean;
  code: string;
  createdAt: string;
  id: string;
  name: string;
  updatedAt: string;
}

export const adminCreateLocationDivisionSchema = z
  .object({
    divisionId: z.string().uuid(),
    locationId: z.string().uuid(),
  })
  .strict();
export type AdminCreateLocationDivisionInput = z.infer<typeof adminCreateLocationDivisionSchema>;

export interface LocationDivisionDto {
  active: boolean;
  createdAt: string;
  divisionId: string;
  id: string;
  locationId: string;
  updatedAt: string;
}

export const adminSetTaskResponsibleDivisionSchema = z
  .object({
    responsibleDivisionId: z.string().uuid(),
  })
  .strict();
export type AdminSetTaskResponsibleDivisionInput = z.infer<
  typeof adminSetTaskResponsibleDivisionSchema
>;

export interface AdminTaskResponsibleDivisionCurrentDto {
  active: boolean;
  code: string;
  id: string;
  name: string;
}

export interface AdminTaskResponsibleDivisionOptionDto {
  code: string;
  divisionId: string;
  name: string;
}

export interface TaskAssignmentDivisionOptionDto {
  code: string;
  divisionId: string;
  name: string;
  preferred?: true;
}

export interface TaskAssignmentAssigneeOptionDto {
  displayName: string;
  userId: string;
}

export const problemAssignmentOptionsSchema = z.object({
  mode: z.enum(["REPORT_ONLY", "DIRECT_OPTIONAL", "DIRECT_REQUIRED", "NO_ELIGIBLE_ASSIGNEES"]),
  divisions: z.array(z.object({ code: z.string(), divisionId: z.string().uuid(), name: z.string() })),
}).refine(({ mode, divisions }) =>
  (mode === "DIRECT_OPTIONAL" || mode === "DIRECT_REQUIRED") === (divisions.length > 0));
export type ProblemAssignmentOptionsDto = z.infer<typeof problemAssignmentOptionsSchema>;

const triageCommandFields = {
  operationId: z.string().uuid(),
  expectedUpdatedAt: z.string().datetime({ offset: true }),
};

export const problemTriageCommandSchema = z.discriminatedUnion("action", [
  z.object({
    ...triageCommandFields,
    action: z.literal("ASSIGN"),
    assigneeId: z.string().uuid(),
    responsibleDivisionId: z.string().uuid(),
    dueAt: z.string().datetime({ offset: true }),
    reason: z.string().trim().min(1).max(1000).optional(),
  }).strict(),
  z.object({
    ...triageCommandFields,
    action: z.literal("REDIRECT"),
    destinationDivisionId: z.string().uuid(),
    reason: z.string().trim().min(1).max(1000).optional(),
  }).strict(),
]);
export type ProblemTriageCommand = z.infer<typeof problemTriageCommandSchema>;

export interface ProblemTriageReceiptDto {
  operationId: string;
  outcome: "ASSIGNED" | "REDIRECTED";
}

export interface ProblemRedirectionDto {
  id: string;
  actorId: string;
  actorName: string;
  occurredAt: string;
  fromDivisionId: string;
  fromDivisionName: string;
  toDivisionId: string;
  toDivisionName: string;
  reason?: string;
}

export interface ProblemTriageDetailDto {
  canAssign: boolean;
  assignmentDivisions: TaskAssignmentDivisionOptionDto[];
  redirectionDivisions: TaskAssignmentDivisionOptionDto[];
  history: ProblemRedirectionDto[];
  canRejectRecommendation: boolean;
}

export interface AdminTaskResponsibleDivisionOptionsDto {
  currentResponsibleDivision: AdminTaskResponsibleDivisionCurrentDto | null;
  locationId: string;
  options: AdminTaskResponsibleDivisionOptionDto[];
  taskId: string;
}

export interface AdminTaskResponsibleDivisionResultDto {
  responsibleDivisionCode: string;
  responsibleDivisionId: string;
  responsibleDivisionName: string;
  taskId: string;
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
  "ADMIN_CLOSED",
] as const;
export type TaskStatus = (typeof taskStatuses)[number];

export const taskReportDateFields = [
  "createdAt",
  "dueAt",
  "resolvedAt",
  "verifiedAt",
  "adminClosedAt",
  "reopenedAt",
] as const;
export type TaskReportDateField = (typeof taskReportDateFields)[number];

export const taskReportOverdueFilters = ["ALL", "OVERDUE", "NOT_OVERDUE"] as const;
export type TaskReportOverdueFilter = (typeof taskReportOverdueFilters)[number];

export const taskReportBlockedFilters = ["ALL", "BLOCKED", "NOT_BLOCKED"] as const;
export type TaskReportBlockedFilter = (typeof taskReportBlockedFilters)[number];

function isValidCalendarDate(value: string): boolean {
  const [year, month, day] = value.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

const taskReportDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(isValidCalendarDate, "Data calendaristică nu este validă.");

const commaSeparatedTaskStatusesSchema = z
  .string()
  .min(1)
  .transform((value) => [...new Set(value.split(",").map((entry) => entry.trim()))])
  .pipe(z.array(z.enum(taskStatuses)).min(1));

const commaSeparatedLocationIdsSchema = z
  .string()
  .min(1)
  .transform((value) => [...new Set(value.split(",").map((entry) => entry.trim()))])
  .pipe(z.array(z.string().uuid()).min(1));

const positiveIntegerQuerySchema = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number)
  .pipe(z.number().int().safe().min(1));

const taskReportFilterFields = {
  assigneeId: z.string().uuid().optional(),
  blocked: z.enum(taskReportBlockedFilters).default("ALL"),
  codePrefix: z.string().trim().min(1).max(80).optional(),
  dateField: z.enum(taskReportDateFields).default("createdAt"),
  from: taskReportDateSchema.optional(),
  locationIds: commaSeparatedLocationIdsSchema.optional(),
  overdue: z.enum(taskReportOverdueFilters).default("ALL"),
  responsibleDivisionId: z.union([z.string().uuid(), z.literal("UNASSIGNED")]).optional(),
  statuses: commaSeparatedTaskStatusesSchema.optional(),
  to: taskReportDateSchema.optional(),
};

function validateTaskReportDateRange(
  value: { from?: string; to?: string },
  context: z.RefinementCtx,
): void {
  if (value.from && value.to && value.from > value.to) {
    context.addIssue({
      code: "custom",
      message: "Data de început nu poate fi după data de sfârșit.",
      path: ["from"],
    });
  }
}

export const taskReportPreviewQuerySchema = z
  .object({
    ...taskReportFilterFields,
    page: positiveIntegerQuerySchema.default(1),
    pageSize: positiveIntegerQuerySchema.pipe(z.number().max(200)).default(50),
  })
  .strict()
  .superRefine(validateTaskReportDateRange);
export type TaskReportPreviewQuery = z.infer<typeof taskReportPreviewQuerySchema>;

export const taskReportExportQuerySchema = z
  .object(taskReportFilterFields)
  .strict()
  .superRefine(validateTaskReportDateRange);
export type TaskReportExportQuery = z.infer<typeof taskReportExportQuerySchema>;

export const taskReportAssigneeOptionsQuerySchema = z
  .object({ locationIds: commaSeparatedLocationIdsSchema.optional() })
  .strict();
export type TaskReportAssigneeOptionsQuery = z.infer<typeof taskReportAssigneeOptionsQuerySchema>;

export const requestReportTypes = [
  "ALL",
  "PROBLEM_REPORT",
  "APPROVAL_REQUEST",
  "SUGGESTION",
] as const;
export const requestReportLinkages = ["ALL", "INDEPENDENT", "LINKED"] as const;
export const requestReportFulfillmentStates = [
  "NONE",
  "NOT_CREATED",
  "IN_PROGRESS",
  "AWAITING_VERIFICATION",
  "VERIFIED_COMPLETE",
  "ADMIN_CLOSED",
] as const;
export type RequestReportFulfillmentState = (typeof requestReportFulfillmentStates)[number];
const requestReportFields = {
  createdFrom: taskReportDateSchema.optional(),
  createdTo: taskReportDateSchema.optional(),
  locationIds: commaSeparatedLocationIdsSchema.optional(),
  requestType: z.enum(requestReportTypes).default("ALL"),
  requestStatus: z.enum(["ALL", ...workRequestStatuses]).default("ALL"),
  reporterId: z.string().uuid().optional(),
  approvalLinkage: z.enum(requestReportLinkages).default("ALL"),
  sourceTaskCode: z.string().trim().min(1).max(80).optional(),
  approvalAuthorityType: z.enum(["ALL", "EXECUTIVE", "DIVISION"]).default("ALL"),
  approvalDivisionId: z.string().uuid().optional(),
  fulfillmentDivisionId: z.string().uuid().optional(),
  fulfillmentState: z.enum(["ALL", ...requestReportFulfillmentStates]).default("ALL"),
};
type RequestReportFilterShape = z.infer<z.ZodObject<typeof requestReportFields>>;
function validateRequestReportFilters(
  value: RequestReportFilterShape,
  context: z.RefinementCtx,
): void {
  if (value.createdFrom && value.createdTo && value.createdFrom > value.createdTo) {
    context.addIssue({
      code: "custom",
      path: ["createdFrom"],
      message: "Intervalul de creare nu este valid.",
    });
  }
  if (value.approvalLinkage !== "ALL" && value.requestType !== "APPROVAL_REQUEST") {
    context.addIssue({
      code: "custom",
      path: ["approvalLinkage"],
      message: "Selectează tipul Aprobări.",
    });
  }
  const linkedFilters =
    value.sourceTaskCode ||
    value.approvalAuthorityType !== "ALL" ||
    value.approvalDivisionId ||
    value.fulfillmentDivisionId ||
    value.fulfillmentState !== "ALL";
  if (
    linkedFilters &&
    (value.requestType !== "APPROVAL_REQUEST" || value.approvalLinkage !== "LINKED")
  ) {
    context.addIssue({
      code: "custom",
      path: ["approvalLinkage"],
      message: "Filtrele avansate necesită Aprobări legate de Task.",
    });
  }
  if (value.approvalAuthorityType === "EXECUTIVE" && value.approvalDivisionId) {
    context.addIssue({
      code: "custom",
      path: ["approvalDivisionId"],
      message: "Autoritatea Executive nu are divizie de aprobare.",
    });
  }
  if (value.fulfillmentState === "NONE" && value.fulfillmentDivisionId) {
    context.addIssue({
      code: "custom",
      path: ["fulfillmentDivisionId"],
      message: "Fără fulfillment nu poate selecta o divizie de fulfillment.",
    });
  }
}
export const requestReportExportQuerySchema = z
  .object(requestReportFields)
  .strict()
  .superRefine(validateRequestReportFilters);
export const requestReportQuerySchema = z
  .object({
    ...requestReportFields,
    page: positiveIntegerQuerySchema.default(1),
    pageSize: positiveIntegerQuerySchema.pipe(z.number().max(200)).default(50),
  })
  .strict()
  .superRefine(validateRequestReportFilters);
export const requestReporterOptionsQuerySchema = z
  .object({ locationIds: commaSeparatedLocationIdsSchema.optional() })
  .strict();
export type RequestReportQuery = z.infer<typeof requestReportQuerySchema>;
export type RequestReportExportQuery = z.infer<typeof requestReportExportQuerySchema>;
export type RequestReporterOptionsQuery = z.infer<typeof requestReporterOptionsQuerySchema>;
export type RequestReportNormalizedFilters = {
  [Key in keyof RequestReportExportQuery]-?:
    | Exclude<RequestReportExportQuery[Key], undefined>
    | (undefined extends RequestReportExportQuery[Key] ? null : never);
};
export interface RequestReporterOption {
  id: string;
  displayName: string;
}
export interface RequestReportRow {
  id: string;
  code: string;
  type: WorkRequestKind;
  status: WorkRequestStatus;
  title: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  reporterId: string;
  reporterName: string | null;
  locationId: string;
  locationCode: string | null;
  locationName: string | null;
  assignedTaskId: string | null;
  assignedTaskCode: string | null;
  assignedTaskResponsibleDivisionId: string | null;
  assignedTaskResponsibleDivisionCode: string | null;
  assignedTaskResponsibleDivisionName: string | null;
  assignedTaskStatus: TaskStatus | null;
  assignedTaskAssigneeId: string | null;
  assignedTaskAssigneeName: string | null;
  assignedTaskCreatedAt: string | null;
  assignmentProposalStatus: AssignmentProposalStatus | null;
  linked: boolean;
  sourceTaskId: string | null;
  sourceTaskCode: string | null;
  sourceTaskResponsibleDivisionId: string | null;
  sourceTaskResponsibleDivisionCode: string | null;
  sourceTaskResponsibleDivisionName: string | null;
  approvalAuthorityType: "EXECUTIVE" | "DIVISION" | null;
  approvalDivisionId: string | null;
  approvalDivisionCode: string | null;
  approvalDivisionName: string | null;
  requestedDecision: string | null;
  blocksCompletion: boolean | null;
  decision: "APPROVED" | "REJECTED" | "ACCEPTED" | null;
  decisionActorId: string | null;
  decisionActorName: string | null;
  decisionAt: string | null;
  decisionReason: string | null;
  fulfillmentDivisionId: string | null;
  fulfillmentDivisionCode: string | null;
  fulfillmentDivisionName: string | null;
  fulfillmentTaskId: string | null;
  fulfillmentTaskCode: string | null;
  fulfillmentTaskStatus: TaskStatus | null;
  fulfillmentTaskManagerDecision: "CLOSED" | "REOPENED" | null;
  fulfillmentState: RequestReportFulfillmentState | null;
  supersedesApprovalId: string | null;
  supersedesApprovalCode: string | null;
  supersededByApprovalId: string | null;
  supersededByApprovalCode: string | null;
  isSuperseded: boolean;
  expectedBenefit: string | null;
}
export interface RequestReportPage {
  items: RequestReportRow[];
  total: number;
  page: number;
  pageSize: number;
  generatedAt: string;
  timezone: "Europe/Bucharest";
  normalizedFilters: RequestReportNormalizedFilters;
}

export const attachmentRoles = ["REPORT", "PROGRESS", "RESOLUTION", "CONVERSATION"] as const;
export type AttachmentRole = (typeof attachmentRoles)[number];

export const attachmentPurposes = ["BLOCKAGE_EVIDENCE"] as const;
export type AttachmentPurpose = (typeof attachmentPurposes)[number];

export const attachmentStatuses = [
  "INITIATED",
  "UPLOADED",
  "PROCESSING",
  "AVAILABLE",
  "REJECTED",
  "FAILED",
  "CANCELLED",
] as const;
export type AttachmentStatus = (typeof attachmentStatuses)[number];

export interface AttachmentDto {
  conversationMessageId?: string;
  uploaderName?: string;
  availableAt?: string;
  cancelledAt?: string;
  caption?: string;
  createdAt: string;
  declaredMimeType: string;
  declaredSizeBytes: number;
  detectedMimeType?: string;
  failureCode?: string;
  height?: number;
  id: string;
  normalizedMimeType?: string;
  normalizedSizeBytes?: number;
  pdfFilename?: string;
  processingStartedAt?: string;
  purpose?: AttachmentPurpose;
  rejectedAt?: string;
  role: AttachmentRole;
  sizeBytes?: number;
  status: AttachmentStatus;
  taskId?: string;
  updatedAt: string;
  uploadedAt?: string;
  uploadedByUserId: string;
  width?: number;
  workRequestId?: string;
}

const attachmentInitiationFields = {
  caption: z.string().trim().max(2000).optional(),
  declaredMimeType: z.string().trim().max(255).optional(),
  declaredSizeBytes: z.number().int().min(1).max(10_485_760),
  idempotencyKey: z.string().trim().min(1).max(200),
  pdfFilename: z.string().trim().min(1).max(255).optional(),
} as const;

export const requestAttachmentInitiationSchema = z.object(attachmentInitiationFields).strict();
export type RequestAttachmentInitiationInput = z.infer<typeof requestAttachmentInitiationSchema>;

export const taskAttachmentInitiationSchema = z
  .object({
    ...attachmentInitiationFields,
    purpose: z.enum(attachmentPurposes).optional(),
    role: z.enum(["PROGRESS", "RESOLUTION", "CONVERSATION"]),
  })
  .superRefine((value, context) => {
    if (value.purpose && value.role !== "PROGRESS") {
      context.addIssue({
        code: "custom",
        message: "Scopul fotografiei nu este valid pentru acest rol.",
        path: ["purpose"],
      });
    }
  })
  .strict();
export type TaskAttachmentInitiationInput = z.infer<typeof taskAttachmentInitiationSchema>;

export interface SignedUploadInstructionDto {
  expiresInSeconds: 600;
  method: "PUT";
  url: string;
}

export interface InitiateAttachmentResponseDto {
  attachment: AttachmentDto;
  upload?: SignedUploadInstructionDto;
}

export interface SignedDownloadResponseDto {
  expiresInSeconds: 60;
  url: string;
}

export const taskTransitionSchema = z
  .object({
    action: z.enum(["MARK_SEEN", "ACKNOWLEDGE", "START", "BLOCK", "RESUME", "RESOLVE"]),
    dueAt: z.string().datetime({ offset: true }).optional(),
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
    if (value.action === "RESUME" && !value.dueAt) {
      context.addIssue({
        code: "custom",
        message: "Noul termen este obligatoriu la reluarea lucrului.",
        path: ["dueAt"],
      });
    }
    if (value.action !== "RESUME" && value.dueAt) {
      context.addIssue({
        code: "custom",
        message: "Noul termen poate fi trimis numai la reluarea lucrului.",
        path: ["dueAt"],
      });
    }
  });
export type TaskTransitionInput = z.infer<typeof taskTransitionSchema>;

export const taskReassignmentSchema = z.object({
  operationId: z.string().uuid().optional(),
  assigneeId: z.string().uuid(),
  dueAt: z.string().datetime({ offset: true }),
});
export type TaskReassignmentInput = z.infer<typeof taskReassignmentSchema>;

export const taskReassignmentReconciliationSchema = taskReassignmentSchema.required({ operationId: true });
export type TaskReassignmentReconciliationInput = z.infer<typeof taskReassignmentReconciliationSchema>;
export interface TaskReassignmentReconciliationResultDto {
  operationId: string;
  state: "COMPLETED" | "ABORTED";
}

export const taskManagerClarificationSchema = z
  .object({
    action: z.enum(["CONTINUE", "REASSIGN"]),
    assigneeId: z.string().uuid().optional(),
    clarification: z.string().trim().min(1).max(2000),
    dueAt: z.string().datetime({ offset: true }).optional(),
    expectedTaskUpdatedAt: z.string().datetime({ offset: true }),
    idempotencyKey: z.string().trim().min(1).max(200),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.action === "REASSIGN" && !value.assigneeId) {
      context.addIssue({ code: "custom", message: "Executantul nou este obligatoriu.", path: ["assigneeId"] });
    }
    if (value.action === "REASSIGN" && !value.dueAt) {
      context.addIssue({ code: "custom", message: "Termenul este obligatoriu la reatribuire.", path: ["dueAt"] });
    }
    if (value.action === "CONTINUE" && value.assigneeId) {
      context.addIssue({
        code: "custom",
        message: "Continuarea păstrează executantul curent.",
        path: ["assigneeId"],
      });
    }
  });
export type TaskManagerClarificationInput = z.infer<typeof taskManagerClarificationSchema>;

export const taskFollowUpSchema = z.object({
  instruction: z.string().trim().min(1).max(5000),
  assigneeId: z.string().uuid(),
  responsibleDivisionId: z.string().uuid(),
  dueAt: z.string().datetime({ offset: true }),
  expectedTaskUpdatedAt: z.string().datetime({ offset: true }),
  idempotencyKey: z.string().trim().min(1).max(200),
}).strict();
export type TaskFollowUpInput = z.infer<typeof taskFollowUpSchema>;
export interface TaskFollowUpResultDto {
  predecessor: TaskDto;
  task: TaskDto;
}
export interface TaskFollowUpOptionsDto {
  canCreateFollowUp: boolean;
  responsibleDivisions: TaskAssignmentDivisionOptionDto[];
}

export const taskResumePlanDecisionSchema = z
  .object({
    assigneeId: z.string().uuid(),
    dueAt: z.string().datetime({ offset: true }),
    expectedTaskUpdatedAt: z.string().datetime({ offset: true }),
    resumeNotificationId: z.string().uuid(),
  })
  .strict();
export type TaskResumePlanDecisionInput = z.infer<typeof taskResumePlanDecisionSchema>;

export const taskAdminClosureSchema = z.object({
  closureReason: z.string().trim().min(1).max(2000),
});
export type TaskAdminClosureInput = z.infer<typeof taskAdminClosureSchema>;

export const taskBlockageReviewSchema = z
  .object({
    expectedBlockedAt: z.string().datetime({ offset: true }),
    expectedBlockedReviewAt: z.string().datetime({ offset: true }).nullable(),
    expectedTaskUpdatedAt: z.string().datetime({ offset: true }),
    note: z.string().trim().min(1).max(2000).optional(),
    reviewAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type TaskBlockageReviewInput = z.infer<typeof taskBlockageReviewSchema>;

export const taskVerificationSchema = z
  .object({
    action: z.enum(["CONFIRM_CLOSE", "REOPEN"]),
    reason: z.string().trim().max(2000).optional(),
    expectedTaskUpdatedAt: z.string().datetime({ offset: true }).optional(),
    idempotencyKey: z.string().trim().min(1).max(200).optional(),
  })
  .superRefine((value, context) => {
    if (Boolean(value.idempotencyKey) !== Boolean(value.expectedTaskUpdatedAt)) {
      context.addIssue({ code: "custom", message: "Cheia de reîncercare necesită versiunea taskului.", path: ["idempotencyKey"] });
    }
    if (value.action !== "REOPEN" && value.idempotencyKey) {
      context.addIssue({ code: "custom", message: "Cheia este disponibilă numai pentru corectare.", path: ["idempotencyKey"] });
    }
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
    assigneeId: z.string().uuid().optional(),
    dueAt: z.string().datetime({ offset: true }).optional(),
    responsibleDivisionId: z.string().uuid().optional(),
    submissionMode: z.enum(["REPORT", "ASSIGN_DIRECTLY"]).optional(),
    triageDivisionId: z.string().uuid().optional(),
    requestedDecision: z.string().trim().min(3).max(2000).optional(),
    expectedBenefit: z.string().trim().min(3).max(2000).optional(),
  })
  .superRefine((value, context) => {
    if (value.triageDivisionId && (value.kind !== "PROBLEM_REPORT" || value.submissionMode === "ASSIGN_DIRECTLY")) {
      context.addIssue({ code: "custom", path: ["triageDivisionId"],
        message: "Divizia de triaj se poate alege la raportarea obișnuită a unei probleme." });
    }

    if (value.submissionMode && value.kind !== "PROBLEM_REPORT") {
      context.addIssue({
        code: "custom",
        message: "Modul de trimitere este disponibil numai pentru raportarea unei probleme.",
        path: ["submissionMode"],
      });
    }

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

export const createLinkedApprovalSchema = z.object({
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().min(3).max(5000),
  requestedDecision: z.string().trim().min(3).max(2000),
  approvalAuthorityType: z.enum(["EXECUTIVE", "DIVISION"]).default("EXECUTIVE"),
  approvalDivisionId: z.string().uuid().nullable().optional().transform(value => value ?? null),
  fulfillmentDivisionId: z.string().uuid().nullable().optional().transform(value => value ?? null),
  blocksCompletion: z.boolean(),
}).strict().superRefine((value, context) => {
  if ((value.approvalAuthorityType === "DIVISION") !== (value.approvalDivisionId !== null)) {
    context.addIssue({ code: "custom", path: ["approvalDivisionId"], message: "Divizia este obligatorie numai pentru autoritatea DIVISION." });
  }
});
export type CreateLinkedApprovalInput = z.infer<typeof createLinkedApprovalSchema>;

export const supersedeLinkedApprovalSchema = z.object({
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().min(3).max(5000),
  requestedDecision: z.string().trim().min(3).max(2000),
}).strict();
export type SupersedeLinkedApprovalInput = z.infer<typeof supersedeLinkedApprovalSchema>;
export const linkedApprovalDecisionSchema = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
  decisionReason: z.string().trim().min(1).max(2000).optional(),
  decisionComment: z.string().trim().min(1).max(2000).optional(),
  fulfillmentAssigneeId: z.string().uuid().optional(),
  fulfillmentDueAt: z.string().datetime({ offset: true }).optional(),
  fulfillmentDivisionId: z.string().uuid().nullable().optional(),
}).strict().superRefine((value, context) => {
  if (value.decision === "REJECT") {
    if (!value.decisionReason) context.addIssue({ code: "custom", path: ["decisionReason"], message: "Motivul respingerii este obligatoriu." });
    if (value.fulfillmentAssigneeId !== undefined || value.fulfillmentDueAt !== undefined || value.fulfillmentDivisionId !== undefined) {
      context.addIssue({ code: "custom", path: ["fulfillmentAssigneeId"], message: "Respingerea nu creează un task de executare." });
    }
  }
});
export type LinkedApprovalDecisionInput = z.infer<typeof linkedApprovalDecisionSchema>;
export interface LinkedApprovalDto {
  // Absent on historical lineages; persisted in existing request JSON, never backfilled.
  linkedApprovalWorkflow?: "EXECUTIVE_FIRST";
  id: string;
  code: string;
  sourceTaskId: string;
  locationId: string;
  title: string;
  description: string;
  requestedDecision: string;
  status: WorkRequestStatus;
  blocksCompletion: boolean;
  approvalAuthorityType: "EXECUTIVE" | "DIVISION";
  approvalDivision: { id: string; code: string; name: string } | null;
  fulfillmentDivision: { id: string; code: string; name: string } | null;
  createdAt: string;
  reporter: { id: string; displayName: string };
  decidedById: string | null;
  decidedAt: string | null;
  decisionReason: string | null;
  decisionComment?: string;
  supersedesApprovalId: string | null;
  supersededByApprovalId?: string | null;
  fulfillmentTask: { id: string; code: string; status: TaskStatus; managerDecision: string | null } | null;
}

export const directAssignmentSchema = z.object({
  assigneeId: z.string().uuid(),
  dueAt: z.string().datetime({ offset: true }),
  responsibleDivisionId: z.string().uuid().optional(),
});
export type DirectAssignmentInput = z.infer<typeof directAssignmentSchema>;

export const assignmentDecisionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("APPROVE"),
    dueAt: z.string().datetime({ offset: true }),
    reason: z.string().trim().max(1000).optional(),
    responsibleDivisionId: z.string().uuid().optional(),
  }),
  z
    .object({
      action: z.literal("CHANGE"),
      assigneeId: z.string().uuid(),
      dueAt: z.string().datetime({ offset: true }),
      reason: z.string().trim().max(1000).optional(),
      responsibleDivisionId: z.string().uuid().optional(),
    }),
  z
    .object({
      action: z.literal("REJECT"),
      reason: z.string().trim().min(1).max(1000),
      responsibleDivisionId: z.never().optional(),
    }),
]);
export type AssignmentDecisionInput = z.infer<typeof assignmentDecisionSchema>;

export const reviewDecisionSchema = z.object({
  action: z.enum(["ACCEPT", "APPROVE", "REJECT"]),
  decisionComment: z.string().trim().min(1).max(2000).optional(),
});
export type ReviewDecisionInput = z.infer<typeof reviewDecisionSchema>;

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

/** Active, actor-authorized organization choices for Task filters; no user directory. */
export interface TaskFilterCatalogDto {
  locations: Array<{ id: string; name: string }>;
  divisions: Array<{ id: string; name: string }>;
}

export interface TaskDto {
  /** Response-only identity from the canonical approval fulfillment relation. */
  readonly fulfillmentApprovalId?: string;
  /** Response-only identity from the canonical linear follow-up relation. */
  readonly predecessorTaskId?: string | null;
  acknowledgedAt?: string;
  assigneeId: string;
  assigneeName: string;
  blockReason?: string;
  blockedAt?: string;
  blockedReviewAt: string | null;
  closedAt?: string;
  closedById?: string;
  closureReason?: string;
  code: string;
  createdAt: string;
  description: string;
  dueAt?: string;
  id: string;
  locationId: string;
  /** Current catalog labels: response-only, never persisted in the Task payload. */
  readonly locationCode?: string | null;
  readonly locationName?: string | null;
  managerDecision?: "CLOSED" | "REOPENED";
  reopenedAt?: string;
  reopenReason?: string;
  responsibleDivisionId?: string | null;
  readonly responsibleDivisionCode?: string | null;
  readonly responsibleDivisionName?: string | null;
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

export interface TaskReportNormalizedFilters {
  assigneeId: string | null;
  blocked: TaskReportBlockedFilter;
  codePrefix: string | null;
  dateField: TaskReportDateField;
  from: string | null;
  locationIds: string[];
  overdue: TaskReportOverdueFilter;
  /** UUID, UNASSIGNED, or null for all Divisions (including unassigned Tasks). */
  responsibleDivisionId: string | null;
  statuses: TaskStatus[];
  to: string | null;
}

export interface TaskReportRowDto {
  acknowledgedAt: string | null;
  adminClosedAt: string | null;
  assigneeId: string;
  assigneeName: string;
  blockReason: string | null;
  blocked: boolean;
  blockedAt: string | null;
  blockedReviewAt: string | null;
  closureReason: string | null;
  createdAt: string;
  description: string;
  dueAt: string | null;
  locationCode: string | null;
  locationId: string;
  locationName: string | null;
  managerDecision: "CLOSED" | "REOPENED" | null;
  overdue: boolean;
  reopenedAt: string | null;
  reopenReason: string | null;
  resolutionNotes: string | null;
  resolvedAt: string | null;
  readonly responsibleDivisionId: string | null;
  readonly responsibleDivisionCode: string | null;
  readonly responsibleDivisionName: string | null;
  seenAt: string | null;
  sourceRequestCode: string;
  sourceRequestId: string;
  startedAt: string | null;
  status: TaskStatus;
  taskCode: string;
  taskId: string;
  title: string;
  verifiedAt: string | null;
  verifiedById: string | null;
}

export interface TaskReportPreviewDto {
  generatedAt: string;
  items: TaskReportRowDto[];
  normalizedFilters: TaskReportNormalizedFilters;
  page: number;
  pageSize: number;
  timezone: "Europe/Bucharest";
  total: number;
}

export interface TaskReportAssigneeOptionDto {
  active: boolean | null;
  id: string;
  name: string;
}

export interface TaskBlockageEpisodeDto {
  attachments: AttachmentDto[];
  blockedAt: string;
  id: string;
  reason: string;
}

export interface TaskOperationalHistoryEntryDto {
  action: "CONTINUE" | "REASSIGN" | "RESOLUTION_CORRECTION";
  actorName: string;
  createdAt: string;
  instructionText: string;
  reassignedToName?: string;
}

export interface TaskSummaryDto {
  singleActiveTaskId?: string | null;
  active: number;
  assigned: number;
  blocked: number;
  blockedActive: number;
  blockedNeedsDecision: number;
  inProgress: number;
  overdue: number;
  unread: number;
}

export const taskResumePlanStates = [
  "AWAITING",
  "CONFIRMED",
  "MODIFIED",
  "SUPERSEDED",
  "NONE",
] as const;
export type TaskResumePlanState = (typeof taskResumePlanStates)[number];

export interface TaskResumePlanSnapshotDto {
  assigneeId: string;
  assigneeName: string;
  dueAt: string;
  resumedAt: string;
  taskUpdatedAt: string;
}

export interface TaskResumePlanDecisionDto {
  decidedAt: string;
  decidedById: string;
  decidedByName: string;
  resultingAssigneeId: string;
  resultingAssigneeName: string;
  resultingDueAt: string;
  resultingTaskUpdatedAt: string;
  status: "CONFIRMED" | "MODIFIED";
}

export interface TaskResumePlanDto {
  canDecide: boolean;
  decision?: TaskResumePlanDecisionDto;
  resumeNotificationId?: string;
  snapshot?: TaskResumePlanSnapshotDto;
  state: TaskResumePlanState;
}

export interface TaskResumePlanDecisionResultDto {
  resumePlan: TaskResumePlanDto;
  task: TaskDto;
}

export const managerNotificationTypes = [
  "TASK_BLOCKED",
  "TASK_BLOCKAGE_REVIEW_SCHEDULED",
  "TASK_BLOCKAGE_REVIEW_DUE",
  "TASK_RESUMED",
  "TASK_RESOLVED",
  "TASK_ADMIN_CLOSED",
] as const;
export type ManagerNotificationType = (typeof managerNotificationTypes)[number];

export interface ManagerNotificationDto {
  taskUpdatedAt?: string;
  assigneeId?: string;
  assigneeName: string;
  blockedReviewAt?: string | null;
  createdAt: string;
  dueAt?: string;
  id: string;
  locationId: string;
  message: string;
  read: boolean;
  readAt?: string;
  requestCode: string;
  requestId: string;
  resumePlanDecision?: TaskResumePlanDecisionDto;
  resumePlanSnapshot?: Pick<TaskResumePlanSnapshotDto, "assigneeId" | "taskUpdatedAt">;
  resumePlanState?: TaskResumePlanState;
  taskCode: string;
  taskId: string;
  taskManagerDecision?: "CLOSED" | "REOPENED";
  taskStatus?: TaskStatus;
  title: string;
  type: ManagerNotificationType;
  resumedById?: string;
  resumedByName?: string;
}

export interface ManagerNotificationSummaryDto {
  adminClosed: number;
  blocked: number;
  resumed: number;
  resolved: number;
  unread: number;
}

export interface WorkRequestDto extends Omit<CreateWorkRequestInput, "assigneeId" | "dueAt" | "submissionMode"> {
  decisionComment?: string;
  decisionCommentAuthorId?: string;
  decisionCommentAt?: string;
  linkedApprovalWorkflow?: "EXECUTIVE_FIRST";
  /** Server-computed UI hint, never an authorization grant or accepted input. */
  canManageIndependent?: boolean;
  /** Current triage route revision. Replaced only by a committed redirection. */
  triageRevision?: string;
  triageDivisionName?: string;
  canAssignTriage?: boolean;
  canRedirectTriage?: boolean;
  /** Server projection of the v16 relation; never accepted by create input. */
  sourceTaskId?: string;
  administrativeClosureReason?: string;
  administrativelyClosedById?: string;
  assignedTaskId?: string;
  assignmentProposal?: AssignmentProposalDto;
  closedAt?: string;
  id: string;
  code: string;
  decisionReadAt?: string;
  fulfillmentCompletedAt?: string;
  /** Canonical projection provided only by the linked-approval Inbox policy. */
  linkedApproval?: LinkedApprovalDto;
  status: WorkRequestStatus;
  reporterId: string;
  reopenedAt?: string;
  reopenReason?: string;
  createdAt: string;
  updatedAt: string;
  verifiedById?: string;
}

export interface CreateWorkRequestResultDto extends WorkRequestDto {
  /** Original Task confirmed by the explicit create-and-assign command, including replays. */
  initialAssignedTaskId?: string;
}

export interface AuthPrincipal {
  userId: string;
  displayName: string;
  roles: RoleCode[];
  locationIds: string[];
}

export const loginSchema = z
  .object({
    pin: pinSchema,
    username: usernameSchema,
  })
  .strict();
export type LoginInput = z.infer<typeof loginSchema>;

export interface LoginResult {
  accessToken: string;
  principal: AuthPrincipal;
}

const pushKeySchema = z
  .string()
  .min(1)
  .max(512)
  .regex(/^[A-Za-z0-9_-]+$/, "Cheia Web Push trebuie să fie base64url validă.");

/** Maximum active, unexpired Push subscriptions per account. */
export const maxActivePushSubscriptionsPerUser = 20;

export const pushSubscriptionSchema = z
  .object({
    endpoint: z.string().trim().url().max(2048),
    expirationTime: z
      .number()
      .int()
      .nonnegative()
      .max(8_640_000_000_000_000)
      .nullable()
      .optional(),
    keys: z
      .object({
        auth: pushKeySchema,
        p256dh: pushKeySchema,
      })
      .strict(),
  })
  .strict();
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;

export const pushSubscriptionEndpointSchema = z
  .object({
    endpoint: z.string().trim().url().max(2048),
  })
  .strict();
export type PushSubscriptionEndpointInput = z.infer<
  typeof pushSubscriptionEndpointSchema
>;

export interface PushConfigurationDto {
  enabled: boolean;
  vapidPublicKey: string | null;
}

export const taskPushNotificationTypes = [
  "TASK_ACKNOWLEDGED",
  "TASK_STARTED",
  "TASK_CONVERSATION_MESSAGE",
  "TASK_JUSTIFICATION_REQUESTED",
  "TASK_UNACKNOWLEDGED_REMINDER",
  "TASK_ASSIGNED",
  "TASK_REASSIGNED",
  "TASK_BLOCKED_CLARIFICATION",
  "TASK_RESUME_PLAN_CONFIRMED",
  "TASK_DEADLINE_UPDATED",
  "TASK_DEADLINE_OVERDUE",
  "TASK_BLOCKED",
  "TASK_BLOCKAGE_REVIEW_SCHEDULED",
  "TASK_BLOCKAGE_REVIEW_DUE",
  "TASK_RESUMED",
  "TASK_RESOLVED",
  "TASK_REOPENED",
  "TASK_CLOSED",
  "TASK_ADMIN_CLOSED",
] as const;
export type TaskPushNotificationType = (typeof taskPushNotificationTypes)[number];

interface TaskPushPayloadBase {
  eventId: string;
  taskId: string;
  url: string;
  v: 1;
}

export interface TaskResumePlanConfirmedPushPayload extends TaskPushPayloadBase {
  dueAt: string;
  type: "TASK_RESUME_PLAN_CONFIRMED";
}

export interface TaskBlockageReviewScheduledPushPayload extends TaskPushPayloadBase {
  reviewAt: string;
  type: "TASK_BLOCKAGE_REVIEW_SCHEDULED";
}

export interface TaskLifecyclePushPayload extends TaskPushPayloadBase {
  type: Exclude<
    TaskPushNotificationType,
    "TASK_RESUME_PLAN_CONFIRMED" | "TASK_BLOCKAGE_REVIEW_SCHEDULED"
  >;
}

export type TaskPushPayload =
  | TaskBlockageReviewScheduledPushPayload
  | TaskLifecyclePushPayload
  | TaskResumePlanConfirmedPushPayload;

export const requestPushNotificationTypes = [
  "APPROVAL_REQUEST_SUBMITTED",
  "APPROVAL_REQUEST_APPROVED",
  "APPROVAL_FULFILLMENT_COMPLETED",
  "APPROVAL_REQUEST_REJECTED",
  "PROBLEM_REPORT_SUBMITTED",
  "PROBLEM_REPORT_REDIRECTED",
  "SUGGESTION_ACCEPTED",
  "SUGGESTION_REJECTED",
  "SUGGESTION_SUBMITTED",
] as const;
export type RequestPushNotificationType = (typeof requestPushNotificationTypes)[number];

export interface RequestPushPayload {
  eventId: string;
  requestId: string;
  type: RequestPushNotificationType;
  url: string;
  v: 1;
}

export interface CommunicationPushPayload {v:1; type:"COMMUNICATION_MESSAGE"; eventId:string; conversationId:string; url:string}
export type PushPayload = RequestPushPayload | TaskPushPayload | CommunicationPushPayload;

export interface PushSubscriptionResultDto {
  active: boolean;
}

export interface PushSubscriptionStatusDto {
  active: boolean;
}

export const pilotLocations = [
  { id: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01", code: "BP", name: "Barrels Pub" },
  { id: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02", code: "RN", name: "Restaurant Nava" },
  { id: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a03", code: "CP", name: "Corner Pub" },
] as const;
export * from "./task-justification";

export interface TaskAssignmentNotificationDto {
  id: string;
  type: "TASK_ASSIGNED" | "TASK_UNACKNOWLEDGED_REMINDER" | "TASK_ACKNOWLEDGED" | "TASK_STARTED";
  createdAt: string;
  task: TaskDto;
}
export interface ManagerialWorkloadItemDto {
  task: TaskDto;
  reasons: Array<"unacknowledged" | "manual" | "blocked" | "overdue" | "review" | "verification" | "clarification" | "resume">;
}


const conversationAttachmentIds = z.array(z.string().uuid().toLowerCase()).min(1).max(10)
  .refine(ids => new Set(ids).size === ids.length).transform(ids => ids.sort());

export const taskConversationMessageSchema = z.object({
  clientMessageId: z.string().uuid(),
  text: z.string().trim().min(1).max(2000).refine(text => !text.includes("\u0000")),
}).strict();

export const conversationPhotoMessageSchema = z.object({
  clientMessageId: z.string().uuid(),
  text: taskConversationMessageSchema.shape.text.optional(),
  attachmentIds: conversationAttachmentIds,
}).strict();
export type TaskConversationMessageInput = z.input<typeof taskConversationMessageSchema> | z.input<typeof conversationPhotoMessageSchema>;

export interface TaskConversationMessageDto {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  sentAt: string;
  unreadNoticeId?: string;
}

export const conversationCorrectionSchema = z.object({
  idempotencyKey: z.string().uuid(),
  expectedTaskUpdatedAt: z.string().datetime({ offset: true }),
  resolvedAt: z.string().datetime({ offset: true }),
  assigneeId: z.string().uuid(),
  instruction: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("new"), text: taskConversationMessageSchema.shape.text, attachmentIds: conversationAttachmentIds.optional() }).strict(),
    z.object({ mode: z.literal("reuse"), messageId: z.string().uuid() }).strict(),
  ]),
}).strict();
export type ConversationCorrectionInput = z.infer<typeof conversationCorrectionSchema>;

export type TaskTimelineAction = TaskOperationalHistoryEntryDto["action"] | "FOLLOW_UP_CREATED";
export interface TaskTimelineEntryDto {
  id: string;
  kind: "MESSAGE" | TaskTimelineAction;
  photos?: AttachmentDto[];
  photoCount?: number;
  at: string;
  authorName: string;
  text: string;
  ownMessage?: boolean;
  reassignedToName?: string;
  followUpTaskId?: string;
  relatedMessageId?: string;
  unreadNoticeId?: string;
}
export interface TaskTimelineDto {
  access: "conversation" | "history";
  entries: TaskTimelineEntryDto[];
  canRequestCorrection: boolean;
  photoUploadEnabled?: boolean;
  unreadCount?: number;
  oldest: string | null;
  newest: string | null;
  hasMore: boolean;
}

export interface TaskConversationDto {
  messages: TaskConversationMessageDto[];
  nextBefore: string | null;
  unreadCount: number;
}

export type AttentionNoticeKind = "manager" | "justification" | "assignment" | "decision" | "conversation" | "redirection";
export interface AttentionNoticeRef { kind: AttentionNoticeKind; id: string }
export interface TaskAttentionStateDto {
  task: TaskDto;
  priority: 1 | 2 | 3 | 4 | 5;
  reasons: string[];
  actions: string[];
  managerial: boolean;
  workloadReasons: ManagerialWorkloadItemDto["reasons"];
  justificationActions: string[];
}
export interface InboxAttentionEntryDto extends AttentionNoticeRef {
  taskId?: string;
  requestId?: string;
  divisionName?: string;
  assignmentType?: TaskAssignmentNotificationDto["type"];
  title?: string;
  createdAt?: string;
  action: boolean;
  read: boolean;
}
export interface AttentionBadgeDto {
  communicationUnread?:number;
  communicationHiddenUnread?:boolean;
  communicationSignal?: import("./communications").CommunicationSignal | null;
  communicationCheckedAt?: string;
  signalCount: number;
}

export interface AttentionOverviewDto {
  communicationUnread?:number;
  communicationHiddenUnread?:boolean;
  communicationSignal?: import("./communications").CommunicationSignal | null;
  communicationCheckedAt?: string;
  tasks: TaskAttentionStateDto[];
  // Canonical actionable Tasks not already represented by an actionable notice/request.
  taskActions: TaskAttentionStateDto[];
  entries: InboxAttentionEntryDto[];
  actionCount: number;
  unreadInformationCount: number;
}
export interface MarkInformationReadResultDto {
  results: (AttentionNoticeRef & { status: "read" | "skipped" | "failed" })[];
}

export const informationReadSelectionSchema = z.object({items:z.array(z.object({
  id:z.string().uuid(),kind:z.enum(["manager","justification","assignment","decision","conversation","redirection"])
}).strict()).min(1).max(100)}).strict();
