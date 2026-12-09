import type {
  AuthPrincipal,
  CreateWorkRequestResultDto,
  DirectoryUserDto,
  ManagerNotificationDto,
  ManagerNotificationSummaryDto,
  ProblemAssignmentOptionsDto,
  ProblemTriageDetailDto,
  ProblemTriageReceiptDto,
  TaskAssignmentAssigneeOptionDto,
  TaskAssignmentDivisionOptionDto,
  TaskDto,
  TaskConversationDto,
  TaskConversationMessageDto,
  TaskReassignmentReconciliationResultDto,
  TaskFilterCatalogDto,
  TaskFollowUpResultDto,
  TaskFollowUpOptionsDto,
  TaskOperationalHistoryEntryDto,
  TaskResumePlanDecisionResultDto,
  TaskResumePlanDto,
  TaskSummaryDto,
  WorkRequestDto,
} from "@barrels/contracts";
import { taskReassignmentSchema } from "@barrels/contracts";
import { BadRequestException, Body, Controller, Get, Header, Headers, NotFoundException, Optional, Param, Post, Query, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/auth.guard";
import { CurrentPrincipal } from "../auth/current-principal.decorator";
import { WorkRequestsService } from "./work-requests.service";
import { TaskConversationService } from "./task-conversation.service";
import { TaskTimelineService } from "./task-timeline.service";

@Controller("requests")
@UseGuards(JwtAuthGuard)
export class WorkRequestsController {
  constructor(
    private readonly requests: WorkRequestsService,
    @Optional() private readonly conversation?: TaskConversationService,
    @Optional() private readonly timeline?: TaskTimelineService,
  ) {}

  @Post()
  create(
    @Body() input: unknown,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<CreateWorkRequestResultDto> {
    return this.requests.create(input, idempotencyKey, principal);
  }

  @Get()
  list(@CurrentPrincipal() principal: AuthPrincipal): Promise<WorkRequestDto[]> {
    return this.requests.list(principal);
  }

  @Get("inbox")
  inbox(@CurrentPrincipal() principal: AuthPrincipal, @Query("problemTriage") problemTriage?: string): Promise<WorkRequestDto[]> {
    return this.requests.listInbox(principal, problemTriage === "1");
  }

  @Get("assignees")
  assignees(
    @Query("locationId") locationId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<DirectoryUserDto[]> {
    return this.requests.listAssignableUsers(locationId, principal);
  }

  @Get("management-locations")
  managementLocations(@CurrentPrincipal() principal: AuthPrincipal): Promise<string[]> {
    return this.requests.managementLocations(principal);
  }

  @Get("problem-assignment/options")
  problemAssignmentOptions(
    @Query("locationId") locationId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<ProblemAssignmentOptionsDto> {
    return this.requests.problemAssignmentOptions(locationId, principal);
  }

  @Get("problem-assignment/assignees")
  problemAssignmentAssignees(
    @Query("locationId") locationId: string,
    @Query("responsibleDivisionId") divisionId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<TaskAssignmentAssigneeOptionDto[]> {
    return this.requests.problemAssignmentAssignees(locationId, divisionId, principal);
  }

  @Get("report-divisions")
  @Header("Cache-Control", "no-store")
  reportDivisions(@Query("locationId") locationId: string, @CurrentPrincipal() principal: AuthPrincipal) {
    return this.requests.listReportDivisions(locationId, principal);
  }

  @Get("assignment-options/divisions")
  assignmentDivisionOptions(
    @Query("locationId") locationId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<TaskAssignmentDivisionOptionDto[]> {
    return this.requests.listAssignmentDivisionOptions(locationId, principal);
  }

  @Get("assignment-options/assignees")
  assignmentAssigneeOptions(
    @Query("locationId") locationId: string,
    @Query("responsibleDivisionId") responsibleDivisionId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<TaskAssignmentAssigneeOptionDto[]> {
    return this.requests.listAssignmentAssigneeOptions(
      locationId,
      responsibleDivisionId,
      principal,
    );
  }

  @Get("tasks")
  // Task option routes above retain their Phase 3A/linked fulfillment semantics.
  tasks(@CurrentPrincipal() principal: AuthPrincipal): Promise<TaskDto[]> {
    return this.requests.listTasks(principal);
  }

  @Get("task-filter-options")
  taskFilterOptions(@CurrentPrincipal() principal: AuthPrincipal): Promise<TaskFilterCatalogDto> {
    return this.requests.getTaskFilterOptions(principal);
  }

  @Get("request-assignment-options/divisions")
  requestDivisions(
    @Query("locationId") locationId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Query("requestId") requestId?: string,
  ): Promise<TaskAssignmentDivisionOptionDto[]> {
    return this.requests.listAssignmentDivisionOptions(locationId, principal, true, requestId);
  }

  @Get("request-assignment-options/assignees")
  requestAssignees(@Query("locationId") locationId: string,
    @Query("responsibleDivisionId") divisionId: string, @CurrentPrincipal() principal: AuthPrincipal) {
    return this.requests.listAssignmentAssigneeOptions(locationId, divisionId, principal, true);
  }

  @Get("task-summary")
  taskSummary(@CurrentPrincipal() principal: AuthPrincipal): Promise<TaskSummaryDto> {
    return this.requests.getTaskSummary(principal);
  }

  @Get("tasks/:taskId/timeline")
  @Header("Cache-Control", "no-store")
  taskTimeline(@Param("taskId") id: string, @Query("history") history: string | undefined,
    @Query("before") before: string | undefined, @Query("after") after: string | undefined, @CurrentPrincipal() actor: AuthPrincipal, @Query("photos") photos?: string) {
    if (!this.timeline) throw new NotFoundException();
    return this.timeline.read(id,actor,history === "1",before,after,photos === "1");
  }

  @Get("tasks/:taskId/conversation/receipt/:key")
  @Header("Cache-Control","no-store")
  photoReceipt(@Param("taskId") id:string,@Param("key") key:string,@CurrentPrincipal() actor:AuthPrincipal) {
    if (!this.conversation) throw new NotFoundException();
    return this.conversation.photoReceipt(id,actor,key);
  }

  @Post("tasks/:taskId/conversation/correction")
  @Header("Cache-Control", "no-store")
  correctInConversation(@Param("taskId") id: string,@Body() input: unknown,@CurrentPrincipal() actor: AuthPrincipal) {
    return this.requests.correctInConversation(id,input,actor);
  }

  @Get("tasks/:taskId/conversation")
  @Header("Cache-Control", "no-store")
  readConversation(
    @Param("taskId") taskId: string,
    @Query("history") history: string | undefined,
    @Query("before") before: string | undefined,
    @CurrentPrincipal() actor: AuthPrincipal,
  ): Promise<TaskConversationDto> {
    if (!this.conversation) throw new NotFoundException();
    return this.conversation.read(taskId, actor, history === "1", before);
  }

  @Post("tasks/:taskId/conversation")
  @Header("Cache-Control", "no-store")
  sendConversationMessage(
    @Param("taskId") taskId: string,
    @Body() input: unknown,
    @CurrentPrincipal() actor: AuthPrincipal,
  ): Promise<TaskConversationMessageDto> {
    if (!this.conversation) throw new NotFoundException();
    return this.conversation.send(taskId, actor, input);
  }

  @Get("tasks/:taskId/resume-plan")
  taskResumePlan(
    @Param("taskId") taskId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<TaskResumePlanDto> {
    return this.requests.getTaskResumePlan(taskId, principal);
  }

  @Post("tasks/:taskId/resume-plan/decision")
  decideTaskResumePlan(
    @Param("taskId") taskId: string,
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<TaskResumePlanDecisionResultDto> {
    return this.requests.decideTaskResumePlan(taskId, input, principal);
  }

  @Post("tasks/:taskId/transition")
  transitionTask(
    @Param("taskId") taskId: string,
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<TaskDto> {
    return this.requests.transitionTask(taskId, input, principal);
  }

  @Post("tasks/:taskId/reassignment-operations/:operationId/reconcile")
  reconcileTaskReassignment(
    @Param("taskId") taskId: string,
    @Param("operationId") operationId: string,
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<TaskReassignmentReconciliationResultDto> {
    return this.requests.reconcileTaskReassignment(taskId,operationId,input,principal);
  }

  @Post("tasks/:taskId/reassign")
  reassignTask(
    @Param("taskId") taskId: string,
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<TaskDto> {
    return this.requests.reassignTask(taskId, input, principal);
  }

  // This literal route is absent from v18. Never alias a new Web call back to
  // /reassign: that old handler strips unknown operation IDs before execution.
  @Post("tasks/:taskId/reassign-v19")
  reassignTaskV19(
    @Param("taskId") taskId: string,
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<TaskDto> {
    const parsed = taskReassignmentSchema.required({ operationId: true }).safeParse(input);
    if (!parsed.success) throw new BadRequestException({
      error: "validation_failed", fields: parsed.error.flatten().fieldErrors,
    });
    return this.requests.reassignTask(taskId, parsed.data, principal);
  }

  @Post("tasks/:taskId/blocked-clarification")
  clarifyBlockedTask(
    @Param("taskId") taskId: string,
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<TaskDto> {
    return this.requests.clarifyBlockedTask(taskId, input, principal);
  }

  @Post("tasks/:taskId/follow-up")
  createTaskFollowUp(
    @Param("taskId") taskId: string,
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<TaskFollowUpResultDto> {
    return this.requests.createTaskFollowUp(taskId, input, principal);
  }

  @Get("tasks/:taskId/follow-up-options")
  taskFollowUpOptions(@Param("taskId") taskId: string, @CurrentPrincipal() principal: AuthPrincipal): Promise<TaskFollowUpOptionsDto> {
    return this.requests.taskFollowUpOptions(taskId, principal);
  }

  @Get("tasks/:taskId/operational-history")
  taskOperationalHistory(
    @Param("taskId") taskId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<TaskOperationalHistoryEntryDto[]> {
    return this.requests.listTaskOperationalHistory(taskId, principal);
  }

  @Post("tasks/:taskId/blockage-review")
  scheduleTaskBlockageReview(
    @Param("taskId") taskId: string,
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<TaskDto> {
    return this.requests.scheduleTaskBlockageReview(taskId, input, principal);
  }

  @Post("tasks/:taskId/admin-close")
  adminCloseTask(
    @Param("taskId") taskId: string,
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<TaskDto> {
    return this.requests.adminCloseTask(taskId, input, principal);
  }

  @Post("tasks/:taskId/verification")
  verifyTaskResolution(
    @Param("taskId") taskId: string,
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<TaskDto> {
    return this.requests.verifyTaskResolution(taskId, input, principal);
  }

  @Get("notifications")
  notifications(@CurrentPrincipal() principal: AuthPrincipal): Promise<ManagerNotificationDto[]> {
    return this.requests.listManagerNotifications(principal);
  }

  @Get("notification-summary")
  notificationSummary(
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<ManagerNotificationSummaryDto> {
    return this.requests.getManagerNotificationSummary(principal);
  }

  @Post("notifications/:notificationId/read")
  markNotificationRead(
    @Param("notificationId") notificationId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<ManagerNotificationDto> {
    return this.requests.markManagerNotificationRead(notificationId, principal);
  }

  @Post(":id/assign")
  assign(
    @Param("id") id: string,
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<WorkRequestDto> {
    return this.requests.assignDirectly(id, input, principal);
  }

  @Post(":id/assignment-decision")
  decideAssignment(
    @Param("id") id: string,
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<WorkRequestDto> {
    return this.requests.decideAssignment(id, input, principal);
  }

  @Post(":id/take-for-review")
  takeForReview(
    @Param("id") id: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<WorkRequestDto> {
    return this.requests.takeForReview(id, principal);
  }

  @Post(":id/review-decision")
  decideReview(
    @Param("id") id: string,
    @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<WorkRequestDto> {
    return this.requests.decideReview(id, input, principal);
  }

  @Post(":id/decision-read")
  markDecisionRead(
    @Param("id") id: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<WorkRequestDto> {
    return this.requests.markDecisionRead(id, principal);
  }

  @Get(":id/problem-triage")
  @Header("Cache-Control", "no-store")
  problemTriage(@Param("id") id: string, @CurrentPrincipal() principal: AuthPrincipal): Promise<ProblemTriageDetailDto> {
    return this.requests.problemTriageDetail(id, principal);
  }

  @Get(":id/problem-triage/assignees")
  @Header("Cache-Control", "no-store")
  problemTriageAssignees(@Param("id") id: string, @Query("divisionId") divisionId: string,
    @CurrentPrincipal() principal: AuthPrincipal): Promise<TaskAssignmentAssigneeOptionDto[]> {
    return this.requests.problemTriageAssignees(id, divisionId, principal);
  }

  @Post(":id/problem-triage")
  commandProblemTriage(@Param("id") id: string, @Body() input: unknown,
    @CurrentPrincipal() principal: AuthPrincipal): Promise<ProblemTriageReceiptDto> {
    return this.requests.commandProblemTriage(id, input, principal);
  }

  @Get(":id")
  get(
    @Param("id") id: string,
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<WorkRequestDto> {
    return this.requests.get(id, principal);
  }
}
