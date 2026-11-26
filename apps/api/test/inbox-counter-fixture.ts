import { randomUUID } from "node:crypto";
import { roleCodes, type AuthPrincipal, type TaskDto, type WorkRequestDto } from "@barrels/contracts";
import type { DatabaseService } from "../src/database/database.service";
import type { WorkRequestsRepository } from "../src/work-requests/work-requests.repository";

// Synthetic only. The caller owns the disposable PostgreSQL database.
export async function inboxCounterFixture(db: DatabaseService, repo: WorkRequestsRepository) {
  const location = randomUUID(), outside = randomUUID(), division = randomUUID(), sibling = randomUUID();
  for (const id of [location, outside])
    await db.query("INSERT INTO locations(id,code,name) VALUES($1,$2,'Counter fixture')", [id, "L_" + id.replaceAll("-", "").toUpperCase()]);
  for (const id of [division, sibling]) {
    await db.query("INSERT INTO divisions(id,code,name) VALUES($1,$2,'Counter fixture')", [id, "D_" + id.replaceAll("-", "").toUpperCase()]);
    for (const loc of [location, outside])
      await db.query("INSERT INTO location_divisions(id,location_id,division_id) VALUES($1,$2,$3)", [randomUUID(), loc, id]);
  }
  const actors: Record<string, AuthPrincipal> = {};
  async function user(name: string, roles: AuthPrincipal["roles"], locationIds = [location]) {
    const userId = randomUUID();
    await db.query(`INSERT INTO users(id,display_name,employee_code,secret_hash,roles,location_ids,active,created_at,updated_at)
      VALUES($1,$2,$3,'synthetic',$4::jsonb,$5::jsonb,true,now(),now())`,
      [userId, name, userId, JSON.stringify(roles), JSON.stringify(locationIds)]);
    return actors[name] = { userId, roles, locationIds, displayName: name };
  }
  for (const role of roleCodes) await user(role, [role]);
  const staff = actors.STAFF!, executive = actors.EXECUTIVE_MANAGER!, dm = actors.DIVISION_MANAGER!;
  const reporter = await user("reporter", ["STAFF"]), other = await user("unassigned", ["STAFF"]);
  await user("empty-location", ["EXECUTIVE_MANAGER"], []);
  await user("multirole", ["STAFF", "LOCATION_MANAGER", "DIVISION_MANAGER"]);
  await user("other-division", ["DIVISION_MANAGER"]);
  await user("membership-only", ["DIVISION_MANAGER"]);
  await db.query("INSERT INTO user_location_divisions(id,user_id,location_id,division_id) VALUES($1,$2,$3,$4)",
    [randomUUID(), actors["membership-only"]!.userId, location, division]);
  for (const [actor, div] of [[dm, division], [actors.LOCATION_MANAGER!, null], [actors.multirole!, null],
    [actors["other-division"]!, sibling]] as const)
    await db.query("INSERT INTO user_management_scopes(id,user_id,location_id,division_id) VALUES($1,$2,$3,$4)",
      [randomUUID(), actor.userId, location, div]);
  const stamp = "2025-01-02T12:00:00.000Z";
  async function request(kind: WorkRequestDto["kind"], status: WorkRequestDto["status"], loc = location) {
    const id = randomUUID();
    const record: WorkRequestDto = { id, code: "R-" + id, kind, status, reporterId: reporter.userId, locationId: loc,
      title: "Synthetic request", description: "Local counter fixture", createdAt: stamp, updatedAt: stamp };
    await repo.save(record, randomUUID());
    return record;
  }
  const tasks: TaskDto[] = [];
  for (const [i, status] of (["IN_PROGRESS", "ASSIGNED", "BLOCKED", "RESOLVED", "ADMIN_CLOSED", "IN_PROGRESS", "BLOCKED"] as const).entries()) {
    const loc = i === 6 ? outside : location, source = await request("PROBLEM_REPORT", "ASSIGNED", loc);
    const assignee = i === 0 || i === 3 ? staff : other;
    const id = randomUUID();
    const task: TaskDto = { id, code: "T-" + id, status, locationId: loc, responsibleDivisionId: i === 5 ? sibling : division,
      assigneeId: assignee.userId, assigneeName: assignee.displayName, sourceRequestId: source.id, sourceRequestCode: source.code,
      title: "Synthetic task", description: "Local counter fixture", createdAt: stamp, updatedAt: stamp,
      dueAt: i === 0 ? "2040-03-01T00:00:00.000Z" : stamp, blockedReviewAt: null,
      ...(i === 4 ? { closedById: executive.userId } : {}), ...(i === 0 ? { seenAt: stamp } : {}) };
    await repo.saveTask(task, undefined, status === "ASSIGNED" ? executive.userId : undefined);
    tasks.push(task);
  }
  for (const kind of ["APPROVAL_REQUEST", "SUGGESTION"] as const) {
    await request(kind, "SUBMITTED");
    await request(kind, kind === "SUGGESTION" ? "ACCEPTED" : "APPROVED");
    await request(kind, "REJECTED");
    await request(kind, "IN_REVIEW");
  }
  await request("PROBLEM_REPORT", "AWAITING_TRIAGE");
  async function notice(task: TaskDto, type: string, recipient?: AuthPrincipal, read = false, at = stamp) {
    const id = randomUUID();
    const payload = { id, type, taskId: task.id, locationId: task.locationId, title: task.title,
      requestId: task.sourceRequestId, requestCode: task.sourceRequestCode, taskCode: task.code, createdAt: at,
      message: "Synthetic information", assigneeName: task.assigneeName,
      ...(recipient ? { recipientUserId: recipient.userId } : {}), readAtByUserId: read ? { [(recipient ?? executive).userId]: at } : {} };
    await db.query("INSERT INTO manager_notifications(id,task_id,location_id,notification_type,payload,created_at) VALUES($1,$2,$3,$4,$5,$6)",
      [id, task.id, task.locationId, type, JSON.stringify(payload), at]);
    return id;
  }
  // Different Tasks have distinct creation dates. Two notices on one Task deliberately tie.
  for (const [i, task] of tasks.entries()) {
    const t = new Date(Date.parse(stamp) + 1000 * (i + 1)).toISOString();
    await notice(task, ["TASK_RESOLVED", "TASK_RESUMED", "TASK_BLOCKED", "TASK_RESOLVED", "TASK_ADMIN_CLOSED",
      "TASK_BLOCKAGE_REVIEW_SCHEDULED", "TASK_BLOCKAGE_REVIEW_DUE"][i]!, undefined, i === 5, t);
  }
  await notice(tasks[2]!, "TASK_BLOCKAGE_REVIEW_DUE", undefined, false, new Date(Date.parse(stamp) + 3000).toISOString());
  for (const actor of [staff, executive, dm, reporter, actors["other-division"]!, actors.LOCATION_MANAGER!]) {
    await notice(tasks[0]!, "TASK_CONVERSATION_MESSAGE", actor);
    await notice(tasks[0]!, "TASK_ACKNOWLEDGED", actor);
    await notice(tasks[0]!, "TASK_STARTED", actor, true);
    await notice(tasks[2]!, "TASK_CONVERSATION_MESSAGE", actor);
  }
  // Increase notification history only, keeping roles, live Tasks and current manager notices fixed.
  async function addHistory(count: number) {
    await db.query(`WITH samples AS MATERIALIZED (
      SELECT gen_random_uuid() AS id, n, ($1::uuid[])[1 + n % cardinality($1::uuid[])] AS task_id,
        timestamptz '2024-01-01' + n * interval '1 millisecond' AS stamp,
        (ARRAY['TASK_BLOCKED','TASK_RESUMED','TASK_CONVERSATION_MESSAGE','TASK_ACKNOWLEDGED','TASK_STARTED'])[1+n%5] AS kind
      FROM generate_series(1,$2::int) n)
      INSERT INTO manager_notifications(id,task_id,location_id,notification_type,payload,created_at)
      SELECT s.id,t.id,t.location_id,s.kind,jsonb_build_object('id',s.id,'type',s.kind,'taskId',t.id,'locationId',t.location_id,
        'createdAt',to_char(s.stamp AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'title','Local information',
        'message','Synthetic historical notice for counter measurement','taskCode',t.payload->>'code','readAtByUserId','{}'::jsonb)
        || CASE WHEN s.kind IN ('TASK_CONVERSATION_MESSAGE','TASK_ACKNOWLEDGED','TASK_STARTED')
          THEN jsonb_build_object('recipientUserId', $3::text) ELSE '{}'::jsonb END,s.stamp
      FROM samples s JOIN tasks t ON t.id=s.task_id`, [tasks.map(t => t.id), count, executive.userId]);
  }
  return { actors, location, outside, division, tasks, staff, reporter, executive, dm, notice, addHistory };
}
