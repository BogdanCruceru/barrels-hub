import {
  createTaskJustificationSchema, respondTaskJustificationSchema, taskJustificationIdSchema,
  type AuthPrincipal, type TaskDto, type TaskJustificationContextDto,
} from "@barrels/contracts";
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { AuditService } from "../audit/audit.service";
import { TASK_MANAGEMENT_READ_SQL } from "../authorization/task-read.policy";
import { TaskManagementScopeAuthorization } from "../authorization/task-management-scope.authorization";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import { TaskJustificationRequestsRepository } from "./task-justification-requests.repository";
import { WorkRequestsRepository } from "./work-requests.repository";

const responseAction = "TASK_UNACKNOWLEDGED_JUSTIFICATION_SUBMITTED";
const iso = (value: Date | string | null): string | null => value === null ? null : new Date(value).toISOString();
type Context = { task: TaskDto; cycleId: string | null; actor: AuthPrincipal; manager: boolean; canWrite: boolean };

/** Manual workflow only. No scheduler, notification, lifecycle transition or schema change. */
@Injectable()
export class TaskJustificationsService {
  private readonly requests = new TaskJustificationRequestsRepository();

  constructor(
    private readonly database: DatabaseService,
    private readonly tasks: WorkRequestsRepository,
    private readonly scopes: TaskManagementScopeAuthorization,
    private readonly audit: AuditService,
  ) {}

  private id(value: string): string {
    const parsed = taskJustificationIdSchema.safeParse(value);
    if (!parsed.success) throw new BadRequestException("Invalid identifier");
    return parsed.data;
  }

  private transaction<T>(work: (tx: DatabaseTransaction) => Promise<T>): Promise<T> {
    if (!this.database.enabled) throw new ServiceUnavailableException("Persistent justification storage required");
    return this.database.transaction(work);
  }

  private async context(tx: DatabaseTransaction, taskId: string, principal: AuthPrincipal): Promise<Context> {
    const task = await this.tasks.findTaskById(taskId, tx, true);
    if (!task) throw new NotFoundException();
    // Same lock order as assignment writes: Task, sorted identities, scopes/catalogs, request.
    const users = await tx.query<{ id: string; active: boolean; roles: AuthPrincipal["roles"]; location_ids: string[] }>(
      "SELECT id,active,roles,location_ids FROM users WHERE id=ANY($1::uuid[]) ORDER BY id FOR SHARE",
      [[principal.userId, task.assigneeId]],
    );
    const user = users.rows.find(row => row.id === principal.userId);
    if (!user?.active || !user.location_ids.includes(task.locationId)) throw new NotFoundException();
    const actor = { ...principal, roles: user.roles, locationIds: user.location_ids };
    await tx.query("SELECT id FROM user_management_scopes WHERE user_id=$1 ORDER BY id FOR SHARE", [actor.userId]);
    await tx.query("SELECT id FROM locations WHERE id=$1 FOR SHARE", [task.locationId]);
    if (task.responsibleDivisionId) {
      await tx.query("SELECT id FROM divisions WHERE id=$1 FOR SHARE", [task.responsibleDivisionId]);
      await tx.query("SELECT location_id FROM location_divisions WHERE location_id=$1 AND division_id=$2 FOR SHARE", [task.locationId, task.responsibleDivisionId]);
    }
    const manager = (await tx.query(`SELECT 1 FROM tasks t JOIN users u ON u.id=$1 WHERE t.id=$2 AND (${TASK_MANAGEMENT_READ_SQL})`, [actor.userId, taskId])).rows.length === 1;
    if (!manager && task.assigneeId !== actor.userId) throw new NotFoundException();
    let canWrite = false;
    try { await this.scopes.assertCanWrite(actor, task, tx); canWrite = true; }
    catch (error) { if (!(error instanceof ForbiddenException)) throw error; }
    const cycleId = (await tx.query<{ current_assignment_cycle_id: string | null }>("SELECT current_assignment_cycle_id FROM tasks WHERE id=$1", [taskId])).rows[0]!.current_assignment_cycle_id;
    return { task, cycleId, actor, manager, canWrite };
  }

  private eligible(context: Context): boolean {
    return context.task.status === "ASSIGNED" && !context.task.acknowledgedAt;
  }

  private async view(tx: DatabaseTransaction, context: Context): Promise<TaskJustificationContextDto> {
    const rows = (await tx.query<{
      id: string; assignment_cycle_id: string; recipient_user_id: string;
      state: "PENDING" | "COMPLETED" | "INVALIDATED"; created_at: Date; completed_at: Date | null;
      reason: string | null;
    }>(`SELECT r.id,r.assignment_cycle_id,r.recipient_user_id,r.state,r.created_at,r.completed_at,
        a.metadata->>'reason' AS reason
      FROM task_justification_requests r JOIN task_assignment_cycles c ON c.id=r.assignment_cycle_id
      LEFT JOIN audit_events a ON a.id=r.response_reference AND a.actor_id=r.recipient_user_id
        AND a.resource_id=r.id AND a.resource_type='TASK_JUSTIFICATION' AND a.action=$3
        AND a.metadata->>'assignmentCycleId'=r.assignment_cycle_id::text
      WHERE c.task_id=$1 AND r.kind='UNACKNOWLEDGED_ASSIGNMENT'
        AND ($2::boolean OR r.recipient_user_id=$4)
      ORDER BY r.created_at,r.id`, [context.task.id, context.manager, responseAction, context.actor.userId])).rows;
    return {
      assignmentCycleId: context.cycleId,
      canCreate: context.canWrite && this.eligible(context) && !rows.some(row => row.assignment_cycle_id === context.cycleId),
      requests: rows.map(row => ({
        id: row.id, assignmentCycleId: row.assignment_cycle_id, state: row.state,
        createdAt: iso(row.created_at)!, completedAt: iso(row.completed_at), reason: row.reason,
        canRespond: row.state === "PENDING" && row.assignment_cycle_id === context.cycleId
          && row.recipient_user_id === context.actor.userId && context.task.assigneeId === context.actor.userId,
      })),
    };
  }

  async list(taskId: string, principal: AuthPrincipal): Promise<TaskJustificationContextDto> {
    this.id(taskId);
    return this.transaction(async tx => this.view(tx, await this.context(tx, taskId, principal)));
  }

  async create(taskId: string, input: unknown, principal: AuthPrincipal): Promise<TaskJustificationContextDto> {
    this.id(taskId);
    const parsed = createTaskJustificationSchema.safeParse(input);
    if (!parsed.success) throw new BadRequestException("Invalid assignment cycle");
    return this.transaction(async tx => {
      const context = await this.context(tx, taskId, principal);
      if (!context.canWrite) throw new ForbiddenException();
      if (context.cycleId !== parsed.data.assignmentCycleId || !this.eligible(context)) throw new ConflictException("Assignment context changed. Reload the Task.");
      if (!context.cycleId) {
        // Observe this legacy assignment only, using the existing v19 trigger; never bulk backfill.
        await tx.query("UPDATE tasks SET updated_at=updated_at WHERE id=$1", [taskId]);
        context.cycleId = (await tx.query("SELECT current_assignment_cycle_id FROM tasks WHERE id=$1", [taskId])).rows[0]!.current_assignment_cycle_id;
      }
      await this.requests.ensurePending(tx, { taskId, recipientId: context.task.assigneeId, kind: "UNACKNOWLEDGED_ASSIGNMENT" });
      return this.view(tx, context);
    });
  }

  async respond(taskId: string, requestId: string, input: unknown, principal: AuthPrincipal): Promise<TaskJustificationContextDto> {
    this.id(taskId); this.id(requestId);
    const parsed = respondTaskJustificationSchema.safeParse(input);
    if (!parsed.success) throw new BadRequestException("Reason must contain 1–2000 characters");
    return this.transaction(async tx => {
      const context = await this.context(tx, taskId, principal);
      const request = (await tx.query(`SELECT r.* FROM task_justification_requests r JOIN task_assignment_cycles c ON c.id=r.assignment_cycle_id
        WHERE r.id=$1 AND c.task_id=$2 AND r.kind='UNACKNOWLEDGED_ASSIGNMENT' FOR UPDATE OF r`, [requestId, taskId])).rows[0];
      if (!request || request.recipient_user_id !== context.actor.userId || context.task.assigneeId !== context.actor.userId) throw new NotFoundException();
      if (request.assignment_cycle_id !== context.cycleId || request.state === "INVALIDATED") throw new ConflictException("Assignment context changed. Reload the Task.");
      if (request.state === "COMPLETED") {
        const view = await this.view(tx, context);
        if (view.requests.find(row => row.id === requestId)?.reason !== parsed.data.reason) throw new ConflictException("Justification already submitted");
        return view;
      }
      const event = await this.audit.record({ actorId: context.actor.userId, action: responseAction,
        resourceId: requestId, resourceType: "TASK_JUSTIFICATION",
        metadata: { taskId, assignmentCycleId: context.cycleId, reason: parsed.data.reason },
      }, tx);
      await tx.query(`UPDATE task_justification_requests SET state='COMPLETED',completed_at=clock_timestamp(),
        terminal_reason='JUSTIFICATION_SUBMITTED',response_reference=$2 WHERE id=$1`, [requestId, event.id]);
      return this.view(tx, context);
    });
  }
}
