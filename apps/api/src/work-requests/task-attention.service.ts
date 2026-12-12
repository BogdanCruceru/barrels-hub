import { WorkRequestsService } from "./work-requests.service";
import type { ManagerNotificationDto } from "@barrels/contracts";
import {
  ForbiddenException,
  Injectable,
  Optional,
  ServiceUnavailableException,
} from "@nestjs/common";
import type {
  AuthPrincipal,
  TaskAssignmentNotificationDto,
  ManagerialWorkloadItemDto,
  TaskAttentionStateDto,
  TaskDto,
} from "@barrels/contracts";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import { TASK_MANAGEMENT_READ_SQL } from "../authorization/task-read.policy";
import { TaskManagementScopeAuthorization } from "../authorization/task-management-scope.authorization";
import { AuthorizationService } from "../authorization/authorization.service";
import { WorkRequestsRepository, type OperationalReadWindow } from "./work-requests.repository";

@Injectable()
export class TaskAttentionService {
  constructor(
    private readonly database: DatabaseService,
    private readonly tasks: WorkRequestsRepository,
    @Optional()
    private readonly scopes: TaskManagementScopeAuthorization = new TaskManagementScopeAuthorization(
      new AuthorizationService(),
    ),
    @Optional() private readonly requests?: WorkRequestsService,
  ) {}

  private read<T>(work: (tx: DatabaseTransaction) => Promise<T>): Promise<T> {
    return this.database.transaction(async (tx) => {
      await tx.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      return work(tx);
    });
  }

  async inbox(
    actor: AuthPrincipal,
    includeAcknowledgements = false,
    includeTaskStarted = false,
    maxVisible?: number,
  ): Promise<TaskAssignmentNotificationDto[]> {
    if (!this.database.enabled) throw new ServiceUnavailableException("Persistent Inbox required");
    return this.read(async (tx) => {
      const rows = await tx.query<{
        id: string;
        task_id: string;
        notification_type: TaskAssignmentNotificationDto["type"];
        created_at: Date;
      }>(
        `
      SELECT n.id,n.task_id,n.notification_type,n.created_at FROM manager_notifications n
      JOIN tasks t ON t.id=n.task_id JOIN users u ON u.id=$1
      LEFT JOIN task_assignment_cycles c ON c.id=t.current_assignment_cycle_id AND c.task_id=t.id
      WHERE n.payload->>'recipientUserId'=u.id::text AND u.active
        AND u.location_ids @> jsonb_build_array(t.location_id)
        AND (($2::boolean AND n.notification_type='TASK_ACKNOWLEDGED')
          OR ($3::boolean AND n.notification_type='TASK_STARTED' AND (${TASK_MANAGEMENT_READ_SQL}))
          OR (n.notification_type IN ('TASK_ASSIGNED','TASK_UNACKNOWLEDGED_REMINDER')
            AND t.assignee_id=u.id AND n.payload->>'assignmentCycleId'=c.id::text AND c.ended_at IS NULL
            AND (n.notification_type<>'TASK_ASSIGNED' OR c.assigning_actor_id IS DISTINCT FROM u.id)))
      ORDER BY n.created_at DESC,n.id LIMIT $4::int`,
        [actor.userId, includeAcknowledgements, includeTaskStarted, maxVisible === undefined ? null : maxVisible + 1],
      );
      const readable = await this.tasks.listReadableTasks(actor, tx, maxVisible === undefined ? undefined : maxVisible + 1);
      enforceAttentionLimit(maxVisible, rows.rows.length, readable.length);
      const tasks = new Map(readable.map(task => [task.id, task]));
      return rows.rows.flatMap((row) => {
        const task = tasks.get(row.task_id);
        return task
          ? [
              {
                id: row.id,
                type: row.notification_type,
                createdAt: new Date(row.created_at).toISOString(),
                task,
              },
            ]
          : [];
      });
    });
  }

  async states(
    principal: AuthPrincipal,
    notifications?: ManagerNotificationDto[],
    options?: { maxVisible: number; time?: number; window?: OperationalReadWindow },
  ): Promise<TaskAttentionStateDto[]> {
    if (!this.database.enabled)
      throw new ServiceUnavailableException("Persistent attention required");
    const notices =
      notifications ?? (await this.requests?.listManagerNotifications(principal, options?.maxVisible)) ?? [];
    return this.read(async (tx) => {
      const user = (
        await tx.query<{ active: boolean; roles: AuthPrincipal["roles"]; location_ids: string[] }>(
          "SELECT active,roles,location_ids FROM users WHERE id=$1",
          [principal.userId],
        )
      ).rows[0];
      if (!user?.active) return [];
      const actor = { ...principal, roles: user.roles, locationIds: user.location_ids };
      if (options?.window) await tx.query("SET LOCAL statement_timeout = '4s'");
      const tasks = await this.tasks.listReadableTasks(actor, tx, options ? options.maxVisible + 1 : undefined, options?.window);
      enforceAttentionLimit(options?.maxVisible, tasks.length);
      if (!tasks.length) return [];
      const flags = (
        await tx.query<{
          id: string;
          managerial: boolean;
          assigned_at: Date | null;
          assigning_actor_id: string | null;
          cycle_ended: boolean;
          requests: JustificationFact[];
        }>(
          `
        SELECT t.id,(${TASK_MANAGEMENT_READ_SQL}) AS managerial,c.assigned_at,c.assigning_actor_id,(c.ended_at IS NOT NULL) AS cycle_ended,
          COALESCE((SELECT jsonb_agg(jsonb_build_object('id',r.id,'state',r.state,'recipient',r.recipient_user_id,
            'response',CASE WHEN a.id IS NOT NULL THEN r.response_reference ELSE NULL END,
            'tailId',e.id,'tailKind',e.kind,'tailActor',e.actor_id))
            FROM task_justification_requests r
            LEFT JOIN audit_events a ON a.id=r.response_reference AND a.actor_id=r.recipient_user_id
              AND a.resource_id=r.id AND a.resource_type='TASK_JUSTIFICATION'
              AND a.action='TASK_UNACKNOWLEDGED_JUSTIFICATION_SUBMITTED'
              AND a.metadata->>'assignmentCycleId'=r.assignment_cycle_id::text
            LEFT JOIN LATERAL (SELECT id,kind,actor_id FROM task_justification_review_events
              WHERE request_id=r.id ORDER BY ordinal DESC LIMIT 1) e ON true
            WHERE r.assignment_cycle_id=c.id AND c.ended_at IS NULL AND r.kind='UNACKNOWLEDGED_ASSIGNMENT'), '[]') AS requests
        FROM tasks t JOIN users u ON u.id=$1 LEFT JOIN task_assignment_cycles c ON c.id=t.current_assignment_cycle_id AND c.task_id=t.id
        WHERE t.id=ANY($2::uuid[])`,
          [actor.userId, tasks.map((t) => t.id)],
        )
      ).rows;
      const byId = new Map(flags.map((f) => [f.id, f]));
      const writes = new Map<string, boolean>();
      const result: TaskAttentionStateDto[] = [];
      for (const task of tasks) {
        const f = byId.get(task.id);
        if (!f) continue;
        const key = `${task.locationId}:${task.responsibleDivisionId ?? ""}`;
        if (!writes.has(key)) {
          try {
            await this.scopes.assertCanWrite(actor, task, tx);
            writes.set(key, true);
          } catch (error) {
            if (!(error instanceof ForbiddenException)) throw error;
            writes.set(key, false);
          }
        }
        result.push(
          classifyTaskAttention(
            task,
            actor,
            {
              managerial: f.managerial,
              canWrite: writes.get(key)!,
              assignedAt: f.assigned_at?.toISOString() ?? null,
              assigningActorId: f.assigning_actor_id,
              requests: f.requests,
              resumeAwaiting: notices.some(
                (n) =>
                  n.taskId === task.id &&
                  n.type === "TASK_RESUMED" &&
                  n.resumePlanState === "AWAITING",
              ),
            },
            options?.time ?? Date.now(),
          ),
        );
      }
      return result;
    });
  }

  async workload(actor: AuthPrincipal, options?: { maxVisible: number; time?: number; window?: OperationalReadWindow }): Promise<ManagerialWorkloadItemDto[]> {
    return (await this.states(actor, undefined, options))
      .filter((s) => s.managerial && s.workloadReasons.length > 0)
      .map((s) => ({ task: s.task, reasons: s.workloadReasons }));
  }
}

export function enforceAttentionLimit(limit: number | undefined, ...counts: number[]): void {
  if (limit !== undefined && counts.some(count => count > limit)) {
    throw new ServiceUnavailableException({ error: "attention_read_limit" });
  }
}

export interface JustificationFact {
  id: string;
  state: string;
  recipient: string;
  response: string | null;
  tailId: string | null;
  tailKind: string | null;
  tailActor: string | null;
}
export function classifyTaskAttention(
  task: TaskDto,
  actor: AuthPrincipal,
  facts: {
    managerial: boolean;
    canWrite: boolean;
    assignedAt: string | null;
    assigningActorId?: string | null;
    requests: JustificationFact[];
    resumeAwaiting?: boolean;
  },
  now: number,
): TaskAttentionStateDto {
  const actions: string[] = [],
    reasons: string[] = [],
    workloadReasons: ManagerialWorkloadItemDto["reasons"] = [],
    justificationActions: string[] = [];
  const own = task.assigneeId === actor.userId;
  const closed =
    task.status === "ADMIN_CLOSED" ||
    (task.status === "RESOLVED" && task.managerDecision === "CLOSED");
  const waiting = task.status === "ASSIGNED" && !task.acknowledgedAt;
  const assignedAt = Date.parse(facts.assignedAt ?? "");
  const reminderAt = assignedAt + 5 * 60_000;
  const freshlyPublishedByActor = facts.assigningActorId === actor.userId && now < reminderAt;
  const overdue =
    !!task.dueAt &&
    Date.parse(task.dueAt) < now &&
    !["BLOCKED", "RESOLVED", "ADMIN_CLOSED"].includes(task.status);
  const pending = facts.requests.filter(
    (r) => r.state === "PENDING" && task.status !== "ADMIN_CLOSED",
  );
  if (own && waiting) reasons.push("De preluat");
  if (own && overdue) reasons.push("Termen depășit");
  if (facts.managerial) {
    if (waiting && reminderAt <= now) workloadReasons.push("unacknowledged");
    if (pending.length) workloadReasons.push("manual");
    if (task.status === "BLOCKED") workloadReasons.push("blocked");
    if (overdue) workloadReasons.push("overdue");
  }
  for (const r of facts.requests) {
    if (r.recipient !== task.assigneeId) continue;
    if (r.state === "PENDING" && task.status !== "ADMIN_CLOSED" && own) {
      actions.push("Răspunde justificării");
      justificationActions.push(r.id);
    }
    if (r.state !== "COMPLETED" || !r.response) continue;
    if (r.tailKind === "CLARIFICATION_REQUESTED" && own) {
      if (facts.managerial) workloadReasons.push("clarification");
      actions.push("Răspunde clarificării");
      if (r.tailId) justificationActions.push(r.tailId);
    }
    if (r.tailKind !== "CLARIFICATION_REQUESTED" && r.tailKind !== "ANALYZED") {
      if (facts.managerial) workloadReasons.push("review");
      if (facts.canWrite) {
        actions.push("Analizează justificarea");
        justificationActions.push(
          r.tailKind === "CLARIFICATION_RESPONDED" ? r.tailId! : r.response,
        );
      }
    }
  }
  if (
    facts.canWrite &&
    task.status === "BLOCKED" &&
    (!task.blockedReviewAt || Date.parse(task.blockedReviewAt) <= now)
  )
    actions.push("Decizie asupra blocajului");
  if (
    task.status === "RESOLVED" &&
    task.managerDecision !== "CLOSED" &&
    new AuthorizationService().canReceiveTaskNotifications(actor, task.locationId) &&
    (!own || actor.roles.includes("EXECUTIVE_MANAGER"))
  ) {
    actions.push("Verifică rezolvarea");
    workloadReasons.push("verification");
  }
  if (
    facts.resumeAwaiting &&
    !closed &&
    new AuthorizationService().canApproveAssignment(actor, task.locationId)
  ) {
    actions.push("Revizuiește planul");
    if (facts.managerial) workloadReasons.push("resume");
  }
  if (facts.canWrite && waiting && !facts.requests.length && (!freshlyPublishedByActor || overdue)) {
    actions.push("Solicită justificare");
  }

  const monitoring = facts.managerial && workloadReasons.length > 0;
  const priority = actions.length
    ? 1
    : own && (waiting || overdue)
      ? 2
      : monitoring
        ? 3
        : closed || task.status === "RESOLVED"
          ? 5
          : 4;
  return {
    task,
    priority,
    reasons: [
      ...new Set([...actions, ...reasons, ...(monitoring ? ["Monitorizare managerială"] : [])]),
    ],
    actions: [...new Set(actions)],
    managerial: facts.managerial,
    workloadReasons: [...new Set(workloadReasons)],
    justificationActions: [...new Set(justificationActions)],
  };
}
