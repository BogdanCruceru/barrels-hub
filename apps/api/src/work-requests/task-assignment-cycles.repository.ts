import type { DatabaseTransaction } from "../database/database.service";

/** Transaction-local intent; never accepted from Task JSON or a caller principal. */
export class TaskAssignmentCyclesRepository {
  async assignmentIntent(tx: DatabaseTransaction, taskId: string, actorId: string, reassignment = false): Promise<void> {
    await tx.query(`SELECT set_config('barrels.assignment_task',$1,true),
      set_config('barrels.assignment_actor',$2,true),set_config('barrels.assignment_new_cycle',$3,true)`,
    [taskId,actorId,reassignment ? "on" : "off"]);
  }

  /** Internal bounded primitive. No job, startup hook or execution entrypoint. */
  async observeLegacyBatch(tx: DatabaseTransaction, afterId: string | null, limit: number): Promise<{ids:string[];lastId:string|null}> {
    if (!Number.isInteger(limit) || limit<1 || limit>100) throw new Error("Invalid observed-cycle batch size");
    // Do not SKIP LOCKED with a high-water cursor: a locked lower ID could be lost.
    const rows=(await tx.query<{id:string}>(`SELECT id FROM tasks WHERE current_assignment_cycle_id IS NULL
      AND ($1::uuid IS NULL OR id>$1::uuid) ORDER BY id LIMIT $2 FOR UPDATE`,[afterId,limit])).rows;
    await tx.query(`SELECT set_config('barrels.assignment_task','',true),
      set_config('barrels.assignment_actor','',true),set_config('barrels.assignment_new_cycle','off',true)`);
    for (const row of rows) await tx.query("UPDATE tasks SET updated_at=updated_at WHERE id=$1 AND current_assignment_cycle_id IS NULL",[row.id]);
    return {ids:rows.map(r=>r.id),lastId:rows.at(-1)?.id??afterId};
  }
}
