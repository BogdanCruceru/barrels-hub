import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import type {
  AuthPrincipal,
  TaskAssignmentNotificationDto,
  ManagerialWorkloadItemDto,
} from "@barrels/contracts";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import { TASK_MANAGEMENT_READ_SQL } from "../authorization/task-read.policy";
import { WorkRequestsRepository } from "./work-requests.repository";

@Injectable()
export class TaskAttentionService {
  constructor(
    private readonly database: DatabaseService,
    private readonly tasks: WorkRequestsRepository,
  ) {}

  private read<T>(work: (tx: DatabaseTransaction) => Promise<T>): Promise<T> {
    return this.database.transaction(async (tx) => {
      await tx.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      return work(tx);
    });
  }

  async inbox(actor: AuthPrincipal): Promise<TaskAssignmentNotificationDto[]> {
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
      JOIN task_assignment_cycles c ON c.id=t.current_assignment_cycle_id AND c.task_id=t.id
      WHERE n.notification_type IN ('TASK_ASSIGNED','TASK_UNACKNOWLEDGED_REMINDER')
        AND n.payload->>'recipientUserId'=u.id::text AND t.assignee_id=u.id AND u.active
        AND u.location_ids @> jsonb_build_array(t.location_id)
        AND n.payload->>'assignmentCycleId'=c.id::text AND c.ended_at IS NULL
      ORDER BY n.created_at DESC,n.id`,
        [actor.userId],
      );
      const tasks = new Map(
        (await this.tasks.listReadableTasks(actor, tx)).map((task) => [task.id, task]),
      );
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

  async workload(actor: AuthPrincipal): Promise<ManagerialWorkloadItemDto[]> {
    if (!this.database.enabled)
      throw new ServiceUnavailableException("Persistent workload required");
    return this.read(async (tx) => {
      const rows = await tx.query<{
        id: string;
        unacknowledged: boolean;
        manual: boolean;
        blocked: boolean;
        overdue: boolean;
        review: boolean;
      }>(
        `
      SELECT t.id,
        (t.payload->>'status'='ASSIGNED' AND NULLIF(t.payload->>'acknowledgedAt','') IS NULL
          AND c.ended_at IS NULL AND c.assigned_at+interval '5 minutes'<=clock_timestamp()) IS TRUE AS unacknowledged,
        EXISTS(SELECT 1 FROM task_justification_requests r WHERE r.assignment_cycle_id=c.id
          AND c.ended_at IS NULL AND r.kind='UNACKNOWLEDGED_ASSIGNMENT' AND r.state='PENDING') AS manual,
        (t.payload->>'status'='BLOCKED') AS blocked,
        (t.due_at<clock_timestamp() AND t.payload->>'status' NOT IN ('BLOCKED','RESOLVED','ADMIN_CLOSED')) IS TRUE AS overdue,
        EXISTS(SELECT 1 FROM task_justification_requests r WHERE r.assignment_cycle_id=c.id
          AND c.ended_at IS NULL AND r.kind='UNACKNOWLEDGED_ASSIGNMENT' AND r.state='COMPLETED'
          AND r.response_reference IS NOT NULL AND COALESCE((SELECT e.kind FROM task_justification_review_events e
            WHERE e.request_id=r.id ORDER BY e.ordinal DESC LIMIT 1),'CLARIFICATION_RESPONDED')='CLARIFICATION_RESPONDED') AS review
      FROM tasks t JOIN users u ON u.id=$1
      LEFT JOIN task_assignment_cycles c ON c.id=t.current_assignment_cycle_id AND c.task_id=t.id
      WHERE u.active AND u.location_ids @> jsonb_build_array(t.location_id) AND (${TASK_MANAGEMENT_READ_SQL})
      ORDER BY t.created_at DESC,t.id`,
        [actor.userId],
      );
      // Reuse canonical Task projection and the existing read policy; never expand Task access.
      const tasks = new Map(
        (await this.tasks.listReadableTasks(actor, tx)).map((task) => [task.id, task]),
      );
      const reasons = ["unacknowledged", "manual", "blocked", "overdue", "review"] as const;
      return rows.rows.flatMap((row) => {
        const task = tasks.get(row.id),
          flags = reasons.filter((reason) => row[reason]);
        return task && flags.length ? [{ task, reasons: flags }] : [];
      });
    });
  }
}
