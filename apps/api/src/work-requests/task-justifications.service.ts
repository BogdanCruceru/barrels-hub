import {
  createTaskJustificationSchema, respondTaskJustificationSchema, taskJustificationIdSchema,
  reviewTaskJustificationSchema, type TaskJustificationReviewEventDto,
  type AuthPrincipal, type TaskDto, type TaskJustificationContextDto, type TaskJustificationNotificationDto,
} from "@barrels/contracts";
import { createHash } from "node:crypto";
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

/** Manual workflow, append-only review history and recipient Inbox. No scheduler or lifecycle transition; new requests enqueue generic Push transactionally. */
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
      reason: string | null; responder_name: string | null; cycle_ended_at: Date | null;
    }>(`SELECT r.id,r.assignment_cycle_id,r.recipient_user_id,r.state,r.created_at,r.completed_at,c.ended_at AS cycle_ended_at,
        a.metadata->>'reason' AS reason, responder.display_name AS responder_name
      FROM task_justification_requests r JOIN task_assignment_cycles c ON c.id=r.assignment_cycle_id
      LEFT JOIN users responder ON responder.id=r.recipient_user_id
      LEFT JOIN audit_events a ON a.id=r.response_reference AND a.actor_id=r.recipient_user_id
        AND a.resource_id=r.id AND a.resource_type='TASK_JUSTIFICATION' AND a.action=$3
        AND a.metadata->>'assignmentCycleId'=r.assignment_cycle_id::text
      WHERE c.task_id=$1 AND r.kind='UNACKNOWLEDGED_ASSIGNMENT'
        AND ($2::boolean OR r.recipient_user_id=$4)
      ORDER BY r.created_at,r.id`, [context.task.id, context.manager, responseAction, context.actor.userId])).rows;
    const events = rows.length ? (await tx.query<{ id:string;request_id:string;actor_id:string;actor_name:string;
      kind:TaskJustificationReviewEventDto["kind"];message:string|null;predecessor_id:string|null;ordinal:string;created_at:Date }>(
      `SELECT e.*,u.display_name AS actor_name FROM task_justification_review_events e JOIN users u ON u.id=e.actor_id
       WHERE e.request_id=ANY($1::uuid[]) ORDER BY e.request_id,e.ordinal`, [rows.map(row=>row.id)])).rows : [];
    return {
      assignmentCycleId: context.cycleId,
      canCreate: context.canWrite && this.eligible(context) && !rows.some(row => row.assignment_cycle_id === context.cycleId),
      requests: rows.map(row => {
        const history = events.filter(e=>e.request_id===row.id);
        const tail = history.at(-1);
        const current = row.state==='COMPLETED' && row.assignment_cycle_id===context.cycleId && !row.cycle_ended_at && !!row.reason;
        const pending = tail?.kind==='CLARIFICATION_REQUESTED';
        return {
        id: row.id, assignmentCycleId: row.assignment_cycle_id, state: row.state,
        createdAt: iso(row.created_at)!, completedAt: iso(row.completed_at), reason: row.reason,
        ...(row.reason && row.responder_name ? { respondedByName: row.responder_name } : {}),
        canRespond: context.task.status !== "ADMIN_CLOSED" && row.state === "PENDING" && row.assignment_cycle_id === context.cycleId
          && row.recipient_user_id === context.actor.userId && context.task.assigneeId === context.actor.userId,
        reviewHeadId: tail?.id??null,
        reviewEvents: history.map(e=>({id:e.id,actorId:e.actor_id,actorName:e.actor_name,kind:e.kind,message:e.message,
          predecessorId:e.predecessor_id,ordinal:e.ordinal,createdAt:iso(e.created_at)!})),
        canReview: current && context.canWrite && !pending && tail?.kind!=='ANALYZED',
        canClarify: current && context.canWrite && !pending,
        canRespondToClarification: current && pending && row.recipient_user_id===context.actor.userId && context.task.assigneeId===context.actor.userId,
      }; }),
    };
  }

  async review(taskId: string, requestId: string, input: unknown, principal: AuthPrincipal): Promise<TaskJustificationContextDto> {
    this.id(taskId); this.id(requestId);
    const parsed=reviewTaskJustificationSchema.safeParse(input);
    if (!parsed.success) throw new BadRequestException("Invalid justification review operation");
    const command=parsed.data;
    const message='message' in command ? command.message : null;
    const fingerprint=createHash('sha256').update(JSON.stringify({taskId:taskId.toLowerCase(),requestId:requestId.toLowerCase(),
      actorId:principal.userId,kind:command.kind,message,predecessorId:command.predecessorId})).digest('hex');
    return this.transaction(async tx=>{
      const context=await this.context(tx,taskId,principal);
      const request=(await tx.query(`SELECT r.* FROM task_justification_requests r JOIN task_assignment_cycles c ON c.id=r.assignment_cycle_id
        WHERE r.id=$1 AND c.task_id=$2 AND c.ended_at IS NULL AND r.kind='UNACKNOWLEDGED_ASSIGNMENT' FOR UPDATE OF r`,[requestId,taskId])).rows[0];
      if (!request) throw new NotFoundException();
      if (command.kind==='CLARIFICATION_RESPONDED') {
        if (request.recipient_user_id!==context.actor.userId || context.task.assigneeId!==context.actor.userId) throw new NotFoundException();
      } else if (!context.canWrite) throw new ForbiddenException();
      if (request.state!=='COMPLETED' || request.assignment_cycle_id!==context.cycleId) throw new ConflictException("Justification cycle is no longer current");
      const previous=(await tx.query<{request_id:string;actor_id:string;fingerprint:string}>("SELECT request_id,actor_id,fingerprint FROM task_justification_review_events WHERE id=$1",[command.operationId])).rows[0];
      if (previous) {
        if (previous.request_id!==requestId.toLowerCase() || previous.actor_id!==principal.userId || previous.fingerprint!==fingerprint) throw new ConflictException("Operation identity conflict");
        return this.view(tx,context);
      }
      const view=await this.view(tx,context), item=view.requests.find(r=>r.id===requestId.toLowerCase());
      if (!item || item.reviewHeadId!==command.predecessorId) throw new ConflictException("Review changed. Reload the justification.");
      const allowed=command.kind==='ANALYZED' ? item.canReview : command.kind==='CLARIFICATION_REQUESTED' ? item.canClarify : item.canRespondToClarification;
      if (!allowed) throw new ConflictException("Review action is no longer available");
      if ((await tx.query('SELECT 1 FROM manager_notifications WHERE id=$1',[command.operationId])).rows.length) throw new ConflictException('Operation identity conflict');
      const inserted=(await tx.query<{ordinal:string}>(`INSERT INTO task_justification_review_events(id,request_id,actor_id,kind,message,predecessor_id,ordinal,fingerprint)
        SELECT $1,$2,$3,$4,$5,$6,COALESCE(MAX(ordinal),0)+1,$7 FROM task_justification_review_events WHERE request_id=$2 RETURNING ordinal`,
        [command.operationId,requestId,context.actor.userId,command.kind,message,command.predecessorId,fingerprint])).rows[0]!;
      await this.audit.record({ actorId:context.actor.userId,action:`TASK_JUSTIFICATION_${command.kind}`,resourceId:requestId,
        resourceType:'TASK_JUSTIFICATION',metadata:{reviewEventId:command.operationId,assignmentCycleId:context.cycleId,ordinal:inserted.ordinal}},tx);
      const recipient=command.kind==='CLARIFICATION_RESPONDED'
        ? item.reviewEvents!.at(-1)!.actorId : request.recipient_user_id as string;
      const manager=command.kind==='CLARIFICATION_RESPONDED' ? recipient : context.actor.userId;
      await this.notification(tx,context,command.operationId,requestId,`JUSTIFICATION_${command.kind}`,recipient,manager);
      return this.view(tx,context);
    });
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
      const existing = (await tx.query("SELECT id FROM task_justification_requests WHERE assignment_cycle_id=$1 AND kind='UNACKNOWLEDGED_ASSIGNMENT'", [context.cycleId])).rows.length > 0;
      const request = await this.requests.ensurePending(tx, { taskId, recipientId: context.task.assigneeId, kind: "UNACKNOWLEDGED_ASSIGNMENT" });
      if (!existing) await this.notification(tx, context, request!.id, request!.id, "JUSTIFICATION_REQUESTED", context.task.assigneeId, principal.userId);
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
      if (request.state === "PENDING" && context.task.status === "ADMIN_CLOSED") throw new ConflictException("Taskul este închis; solicitarea rămâne în istoric.");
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
      const origin = (await tx.query<{ manager: string }>(`SELECT payload->>'requestingManagerId' AS manager FROM manager_notifications
        WHERE id=$1 AND task_id=$2 AND notification_type='JUSTIFICATION_REQUESTED'
          AND payload->>'assignmentCycleId'=$3 AND payload->>'justificationRequestId'=$1::text`, [requestId, taskId, context.cycleId])).rows[0];
      // Older requests have no trustworthy requester: never invent a recipient or backfill events.
      if (origin && taskJustificationIdSchema.safeParse(origin.manager).success) {
        await this.notification(tx, context, event.id, requestId, "JUSTIFICATION_RESPONDED", origin.manager, origin.manager);
      }
      return this.view(tx, context);
    });
  }

  private async notification(tx: DatabaseTransaction, context: Context, id: string, requestId: string,
    type: TaskJustificationNotificationDto["type"], recipientUserId: string, requestingManagerId: string): Promise<void> {
    await tx.query(`INSERT INTO manager_notifications(id,task_id,location_id,notification_type,payload,created_at)
      VALUES($1,$2,$3,$4,$5::jsonb,clock_timestamp())`, [id, context.task.id, context.task.locationId, type,
      JSON.stringify({ id, type, taskId: context.task.id, locationId: context.task.locationId,
        recipientUserId, requestingManagerId, justificationRequestId: requestId,
        assignmentCycleId: context.cycleId, readAtByUserId: {} })]);
    if (type === "JUSTIFICATION_REQUESTED") {
      // Only new requests enqueue Push; no historical scan/backfill.
      await tx.query(`INSERT INTO outbox_events
        (id,aggregate_id,event_type,occurred_at,payload,deduplication_key)
        VALUES($1,$2,'push.task.justification_requested',clock_timestamp(),$3::jsonb,$4)
        ON CONFLICT (deduplication_key) WHERE deduplication_key IS NOT NULL DO NOTHING`,
        [id, context.task.id, JSON.stringify({ v: 1, type: "TASK_JUSTIFICATION_REQUESTED",
          taskId: context.task.id, recipientUserId, sourceEventId: id,
          url: `/tasks?taskId=${context.task.id}`, expected: { kind: "JUSTIFICATION_PENDING",
            assigneeId: recipientUserId, assignmentCycleId: context.cycleId, justificationRequestId: requestId } }),
          `push.justification_requested:${requestId}`]);
    }
  }

  private async inboxRows(tx: DatabaseTransaction, principal: AuthPrincipal, id?: string, limit?: number): Promise<TaskJustificationNotificationDto[]> {
    const rows = (await tx.query<{
      id: string; task_id: string; task_code: string; title: string; request_id: string; cycle_id: string;
      notification_type: TaskJustificationNotificationDto["type"]; state: TaskJustificationNotificationDto["state"];
      created_at: Date; read: boolean; reason: string | null; current_assignment: boolean;
    }>(`SELECT n.id,t.id AS task_id,t.payload->>'code' AS task_code,t.payload->>'title' AS title,
        r.id AS request_id,r.assignment_cycle_id AS cycle_id,n.notification_type,r.state,n.created_at,
        COALESCE(t.current_assignment_cycle_id=r.assignment_cycle_id,false) AS current_assignment,
        (n.payload->'readAtByUserId'->>$1::text IS NOT NULL) AS read,
        CASE WHEN n.notification_type='JUSTIFICATION_RESPONDED' THEN a.metadata->>'reason'
          WHEN e.id IS NOT NULL THEN e.message ELSE NULL END AS reason
      FROM manager_notifications n JOIN tasks t ON t.id=n.task_id
      JOIN task_justification_requests r ON r.id::text=n.payload->>'justificationRequestId'
        AND r.assignment_cycle_id::text=n.payload->>'assignmentCycleId' AND r.kind='UNACKNOWLEDGED_ASSIGNMENT'
      JOIN task_assignment_cycles c ON c.id=r.assignment_cycle_id AND c.task_id=t.id
      JOIN users u ON u.id=$1::uuid AND u.active AND u.location_ids @> jsonb_build_array(t.location_id)
      LEFT JOIN audit_events a ON a.id=r.response_reference AND a.actor_id=r.recipient_user_id
        AND a.resource_id=r.id AND a.resource_type='TASK_JUSTIFICATION' AND a.action=$3
        AND a.metadata->>'assignmentCycleId'=r.assignment_cycle_id::text
      LEFT JOIN task_justification_review_events e ON e.id=n.id AND e.request_id=r.id
        AND n.notification_type='JUSTIFICATION_'||e.kind
      LEFT JOIN task_justification_review_events parent ON parent.id=e.predecessor_id AND parent.request_id=e.request_id
      WHERE ($2::uuid IS NULL OR n.id=$2::uuid) AND n.payload->>'recipientUserId'=$1::text
        AND ((n.notification_type='JUSTIFICATION_REQUESTED' AND n.id=r.id AND r.recipient_user_id=u.id
          AND t.assignee_id=u.id AND t.current_assignment_cycle_id=r.assignment_cycle_id AND r.state<>'INVALIDATED')
        OR (n.notification_type='JUSTIFICATION_RESPONDED' AND n.id=r.response_reference AND r.state='COMPLETED' AND a.id IS NOT NULL
          AND (${TASK_MANAGEMENT_READ_SQL}) AND EXISTS (
            SELECT 1 FROM manager_notifications origin WHERE origin.id=r.id AND origin.task_id=t.id
              AND origin.notification_type='JUSTIFICATION_REQUESTED'
              AND origin.payload->>'requestingManagerId'=u.id::text
              AND origin.payload->>'justificationRequestId'=r.id::text
              AND origin.payload->>'assignmentCycleId'=r.assignment_cycle_id::text))
        OR (e.kind IN ('ANALYZED','CLARIFICATION_REQUESTED') AND r.state='COMPLETED' AND r.recipient_user_id=u.id
          AND t.assignee_id=u.id AND t.current_assignment_cycle_id=r.assignment_cycle_id)
        OR (e.kind='CLARIFICATION_RESPONDED' AND e.actor_id=r.recipient_user_id AND parent.kind='CLARIFICATION_REQUESTED'
          AND parent.actor_id=u.id AND (${TASK_MANAGEMENT_READ_SQL})))
      ORDER BY n.created_at DESC,n.id LIMIT $4::int`, [principal.userId, id ?? null, responseAction, limit ?? null])).rows;
    return rows.map(row => ({ id: row.id, taskId: row.task_id, taskCode: row.task_code, title: row.title,
      justificationRequestId: row.request_id, assignmentCycleId: row.cycle_id, type: row.notification_type,
      state: row.state, createdAt: iso(row.created_at)!, read: row.read, reason: row.reason, currentAssignment: row.current_assignment }));
  }

  async inbox(principal: AuthPrincipal, limit?: number): Promise<TaskJustificationNotificationDto[]> {
    return this.transaction(tx => this.inboxRows(tx, principal, undefined, limit === undefined ? undefined : limit + 1));
  }

  async markNotificationRead(id: string, principal: AuthPrincipal): Promise<TaskJustificationNotificationDto> {
    id = this.id(id);
    return this.transaction(async tx => {
      const notification = (await tx.query<{ task_id: string }>(`SELECT task_id FROM manager_notifications
        WHERE id=$1 AND notification_type IN ('JUSTIFICATION_REQUESTED','JUSTIFICATION_RESPONDED','JUSTIFICATION_ANALYZED',
          'JUSTIFICATION_CLARIFICATION_REQUESTED','JUSTIFICATION_CLARIFICATION_RESPONDED')`, [id])).rows[0];
      if (!notification) throw new NotFoundException();
      await this.context(tx, notification.task_id, principal);
      const item = (await this.inboxRows(tx, principal, id))[0];
      if (!item) throw new NotFoundException();
      if (item.read) return item;
      await tx.query(`UPDATE manager_notifications SET payload=jsonb_set(payload,ARRAY['readAtByUserId',$2::text],to_jsonb(COALESCE(payload->'readAtByUserId'->>$2::text,clock_timestamp()::text)),true) WHERE id=$1`, [id, principal.userId]);
      return { ...item, read: true };
    });
  }
}
