import { ConflictException, NotFoundException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { DatabaseTransaction } from "../database/database.service";
import { readableTaskIds } from "../authorization/task-read.policy";

export type JustificationKind = "UNACKNOWLEDGED_ASSIGNMENT" | "OVERDUE_BLOCKAGE";

/** Persistence only. Not registered as a worker, controller or request generator. */
export class TaskJustificationRequestsRepository {
  async listForTask(tx: DatabaseTransaction, userId: string, taskId: string) {
    if (!(await readableTaskIds(tx,userId,[taskId])).has(taskId)) throw new NotFoundException();
    return (await tx.query(`SELECT r.* FROM task_justification_requests r JOIN task_assignment_cycles c
      ON c.id=r.assignment_cycle_id WHERE c.task_id=$1 ORDER BY r.created_at,r.id`,[taskId])).rows;
  }

  /** Explicit internal command for later orchestration; never called automatically. */
  async ensurePending(tx: DatabaseTransaction, input:{taskId:string;recipientId:string;kind:JustificationKind;respondBy?:string}) {
    const task=(await tx.query<{current_assignment_cycle_id:string|null;assignee_id:string;location_id:string;due_at:Date|null;payload:{status:string;acknowledgedAt?:string}}>(
      "SELECT current_assignment_cycle_id,assignee_id,location_id,due_at,payload FROM tasks WHERE id=$1 FOR UPDATE",[input.taskId])).rows[0];
    if (!task || task.assignee_id!==input.recipientId) throw new NotFoundException();
    const actor=(await tx.query("SELECT id FROM users WHERE id=$1 AND active AND location_ids @> $2::jsonb FOR SHARE",
      [input.recipientId,JSON.stringify([task.location_id])])).rows[0];
    if (!actor) throw new NotFoundException();
    const cycle=(await tx.query<{id:string;deadline_revision:string}>(
      "SELECT id,deadline_revision FROM task_assignment_cycles WHERE id=$1 AND task_id=$2 AND assignee_id=$3 AND ended_at IS NULL FOR UPDATE",
      [task.current_assignment_cycle_id,input.taskId,input.recipientId])).rows[0];
    if (!cycle || !["ASSIGNED","ACKNOWLEDGED","IN_PROGRESS"].includes(task.payload.status)) throw new ConflictException("Request context is no longer eligible");
    if (input.kind==="UNACKNOWLEDGED_ASSIGNMENT" && (task.payload.status!=="ASSIGNED" || task.payload.acknowledgedAt)) throw new ConflictException("Assignment already acknowledged");
    if (input.kind==="OVERDUE_BLOCKAGE" && (!task.due_at || !(await tx.query("SELECT 1 WHERE $1::timestamptz < clock_timestamp()",[task.due_at])).rows.length)) throw new ConflictException("Task is not overdue");
    const overdue=input.kind==="OVERDUE_BLOCKAGE";
    await tx.query(`INSERT INTO task_justification_requests(id,assignment_cycle_id,recipient_user_id,kind,deadline_revision,deadline_snapshot,created_at,respond_by)
      VALUES($1,$2,$3,$4,$5,$6,clock_timestamp(),$7) ON CONFLICT DO NOTHING`,
    [randomUUID(),cycle.id,input.recipientId,input.kind,overdue?cycle.deadline_revision:null,overdue?task.due_at:null,input.respondBy??null]);
    return (await tx.query(`SELECT * FROM task_justification_requests WHERE assignment_cycle_id=$1 AND kind=$2
      AND deadline_revision IS NOT DISTINCT FROM $3::bigint`,[cycle.id,input.kind,overdue?cycle.deadline_revision:null])).rows[0];
  }
}
