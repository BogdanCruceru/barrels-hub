import { BadRequestException, Injectable, Optional } from "@nestjs/common";
import type {
  AttentionBadgeDto,
  AttentionNoticeRef,
  AttentionOverviewDto,
  InboxAttentionEntryDto,
  MarkInformationReadResultDto,
  AuthPrincipal,
} from "@barrels/contracts";
import { informationReadSelectionSchema as selection } from "@barrels/contracts";
import { AuditService } from "../audit/audit.service";
import { DatabaseService } from "../database/database.service";
import {hiddenUnreadSql, latestSignalSql, unreadThreadsSql} from "../communications/communication.service";
import { TASK_CONVERSATION_PARTICIPANT_SQL, TASK_MANAGEMENT_READ_SQL, TASK_READ_IDS_SQL } from "../authorization/task-read.policy";
import { enforceAttentionLimit, TaskAttentionService } from "./task-attention.service";
import { TaskConversationService } from "./task-conversation.service";
import { TaskJustificationsService } from "./task-justifications.service";
import { WorkRequestsService } from "./work-requests.service";
import { WorkRequestsRepository, type OperationalReadWindow } from "./work-requests.repository";

type GeneralCounters = Pick<AttentionBadgeDto, "communicationUnread" | "communicationHiddenUnread" | "communicationSignal" | "communicationCheckedAt">;
const generalCountersSql = `(${unreadThreadsSql}) AS "communicationUnread", (${latestSignalSql}) AS "communicationSignal",
  ${hiddenUnreadSql} AS "communicationHiddenUnread", statement_timestamp() AS "communicationCheckedAt"`;

export function parseInformationSelection(input: unknown): AttentionNoticeRef[] {
  const parsed = selection.safeParse(input);
  if (!parsed.success) throw new BadRequestException("Selectează între 1 și 100 de informări.");
  return [...new Map(parsed.data.items.map((i) => [`${i.kind}:${i.id}`, i])).values()];
}
function isPersonalDecision(actor: AuthPrincipal, request: { reporterId: string; status: string }): boolean {
  return request.reporterId === actor.userId && ["APPROVED", "REJECTED", "ACCEPTED"].includes(request.status);
}

@Injectable()
export class AttentionOverviewService {
  constructor(
    private readonly attention: TaskAttentionService,
    private readonly justifications: TaskJustificationsService,
    private readonly requests: WorkRequestsService,
    private readonly tasks: WorkRequestsRepository,
    private readonly database: DatabaseService,
    @Optional() private readonly conversation?: TaskConversationService,
    @Optional() private readonly audit?: AuditService,
  ) {}
  async overview(
    actor: AuthPrincipal, includeConversation = false, includeAcknowledgements = false,
    includeTaskStarted = false, includeGeneral=false, includeTriage = true, maxVisible?: number,
    requestWindow?: OperationalReadWindow,
  ): Promise<AttentionOverviewDto> {
    const manager = await this.requests.listManagerNotifications(actor, maxVisible);
    const [tasks, justifications, assignments, requests, conversationNotices, redirections] = await Promise.all([
      this.attention.states(actor, manager, maxVisible === undefined ? undefined : { maxVisible }),
      this.justifications.inbox(actor, maxVisible),
      this.attention.inbox(actor, includeAcknowledgements, includeTaskStarted, maxVisible),
      requestWindow ? this.requests.listInbox(actor, includeTriage, maxVisible, requestWindow) : this.requests.listInbox(actor, includeTriage, maxVisible),
      includeConversation ? this.conversation?.inbox(actor) : undefined,
      includeTriage ? this.audit?.reporterRedirectionNotices(actor.userId, maxVisible) : undefined,
    ]);
    enforceAttentionLimit(maxVisible, tasks.length, justifications.length, assignments.length, requests.length,
      redirections?.length ?? 0);
    const states = new Map(tasks.map((s) => [s.task.id, s]));
    const entries: InboxAttentionEntryDto[] = [...(conversationNotices ?? []), ...(redirections ?? [])];
    for (const n of manager) {
      const s = states.get(n.taskId);
      const action =
        !!s &&
        ((["TASK_BLOCKED", "TASK_BLOCKAGE_REVIEW_DUE", "TASK_BLOCKAGE_REVIEW_SCHEDULED"].includes(
          n.type,
        ) &&
          s.actions.includes("Decizie asupra blocajului")) ||
          (n.type === "TASK_RESOLVED" && s.actions.includes("Verifică rezolvarea")) ||
          (n.type === "TASK_RESUMED" &&
            n.resumePlanState === "AWAITING" &&
            s.actions.includes("Revizuiește planul")));
      entries.push({ kind: "manager", id: n.id, taskId: n.taskId, action, read: n.read });
    }
    for (const n of justifications)
      entries.push({
        kind: "justification",
        id: n.id,
        taskId: n.taskId,
        action: states.get(n.taskId)?.justificationActions.includes(n.id) ?? false,
        read: n.read,
      });
    // Event history is information; current personal Task actions are counted once from states.
    const assignmentRead = assignments.length
      ? (
          await this.database.query<{ id: string; read: boolean }>(
            `SELECT id,
      (payload->'readAtByUserId'->>$1::text IS NOT NULL) AS read FROM manager_notifications WHERE id=ANY($2::uuid[])`,
            [actor.userId, assignments.map((n) => n.id)],
          )
        ).rows
      : [];
    const read = new Map(assignmentRead.map((n) => [n.id, n.read]));
    for (const n of assignments)
      entries.push({
        kind: "assignment",
        id: n.id,
        taskId: n.task.id,
        ...(n.type === "TASK_ACKNOWLEDGED" || n.type === "TASK_STARTED" ? { assignmentType: n.type } : {}),
        action: false,
        read: read.get(n.id) ?? false,
      });
    for (const r of requests) {
      const personal = isPersonalDecision(actor, r);
      const action = !personal;
      entries.push({
        kind: "decision",
        id: r.id,
        ...(r.sourceTaskId ? { taskId: r.sourceTaskId } : {}),
        action,
        read: personal ? !!r.decisionReadAt : false,
      });
      if (action) {
        const parent = r.sourceTaskId ? states.get(r.sourceTaskId) : undefined;
        if (parent) {
          parent.priority = 1;
          parent.actions = [...new Set([...parent.actions, "Decizie asupra cererii asociate"])];
          parent.reasons = [...new Set([...parent.reasons, "Decizie asupra cererii asociate"])];
        }
      }
    }
    // Badge keys and fallback cards share one projection. A manager action can
    // exist without any notification (e.g. requesting an initial justification).
    const actionableEntries = entries.filter((e) => e.action);
    const representedTasks = new Set(
      actionableEntries.flatMap((e) => (e.taskId ? [e.taskId] : [])),
    );
    const taskActions = tasks.filter(
      (state) =>
        (state.actions.length > 0 || state.priority === 2) && !representedTasks.has(state.task.id),
    );
    const actionKeys = new Set([
      ...taskActions.map((state) => `task:${state.task.id}`),
      ...actionableEntries.map((e) => (e.taskId ? `task:${e.taskId}` : `request:${e.id}`)),
    ]);
    return {
      tasks,
      taskActions,
      entries,
      ...(includeGeneral && this.database?.enabled ? (await this.database.query<GeneralCounters>("SELECT " + generalCountersSql,[actor.userId])).rows[0]:{}),
      actionCount: actionKeys.size,
      unreadInformationCount: entries.filter((e) => !e.action && !e.read).length,
    };
  }
  async badge(actor: AuthPrincipal,includeGeneral=false,includeTriage=true): Promise<AttentionBadgeDto> {
    // Every actionable manager/justification notice represents an action already
    // classified by states(). Linked decisions can add a parent even without a state.
    const [states, requests, redirectionUnread] = await Promise.all([
      this.requests.listManagerNotifications(actor).then(manager => this.attention.states(actor, manager)),
      this.requests.listInbox(actor, includeTriage),
      includeTriage ? this.audit?.unreadReporterRedirectionCount(actor.userId) : undefined,
    ]);
    const actionTasks = new Set(states.filter(state => state.actions.length || state.priority === 2)
      .map(state => state.task.id));
    const independentDecisions = new Set<string>();
    for (const request of requests) {
      if (isPersonalDecision(actor, request)) continue;
      if (request.sourceTaskId) actionTasks.add(request.sourceTaskId);
      else independentDecisions.add(request.id);
    }

    // Same personal recipient, current Task visibility and per-kind grants as
    // the detailed feed. Only distinct unread Tasks outside the action set count.
    const result = await this.database.query<{count:number} & GeneralCounters>(`
      SELECT count(DISTINCT t.id)::int AS count ${includeGeneral ? `, ${generalCountersSql}` : ""}
      FROM manager_notifications n JOIN tasks t ON t.id=n.task_id JOIN users u ON u.id=$1
      WHERE t.id IN (${TASK_READ_IDS_SQL}) AND t.id<>ALL($3::uuid[])
        AND n.payload->>'recipientUserId'=u.id::text AND n.payload->'readAtByUserId'->>u.id::text IS NULL
        AND (n.notification_type='TASK_ACKNOWLEDGED'
          OR (n.notification_type='TASK_STARTED' AND (${TASK_MANAGEMENT_READ_SQL}))
          OR ($4::boolean AND n.notification_type='TASK_CONVERSATION_MESSAGE' AND (${TASK_CONVERSATION_PARTICIPANT_SQL})))`,
      [actor.userId, null, [...actionTasks], this.conversation?.enabled === true]);
    const {count, ...general} = result.rows[0]!;
    return { ...(includeGeneral ? general : {}),
      signalCount: actionTasks.size + independentDecisions.size + count + (redirectionUnread ?? 0) };
  }

  async markInformationRead(
    input: unknown,
    actor: AuthPrincipal,
  ): Promise<MarkInformationReadResultDto> {
    const items = parseInformationSelection(input);
    const legacy = items.some(item => item.kind !== "conversation") ? await this.overview(actor, false, true, true) : undefined;
    const entries = new Map(legacy?.entries.map(e => [`${e.kind}:${e.id}`, e]));
    const conversationIds = items.filter(item => item.kind === "conversation").map(item => item.id);
    let readConversation: Set<string> | undefined;
    try {
      readConversation = await this.conversation?.markRead(conversationIds, actor) ?? new Set();
    } catch { /* Failed notices are confirmed individually in the response. */ }
    const results: MarkInformationReadResultDto["results"] = [];
    for (const item of items) {
      if (item.kind === "conversation") {
        results.push({ ...item, status: readConversation ? (readConversation.has(item.id) ? "read" : "skipped") : "failed" });
        continue;
      }
      const current = entries.get(`${item.kind}:${item.id}`);
      if (!current || current.action) {
        results.push({ ...item, status: "skipped" });
        continue;
      }
      try {
        if (!current.read) {
          if (item.kind === "manager")
            await this.requests.markManagerNotificationRead(item.id, actor);
          else if (item.kind === "justification")
            await this.justifications.markNotificationRead(item.id, actor);
          else if (item.kind === "decision") await this.requests.markDecisionRead(item.id, actor);
          else if (item.kind === "redirection") {
            if (!await this.audit?.markRedirectionNoticeRead(item.id, actor.userId)) {
              results.push({ ...item, status: "skipped" });
              continue;
            }
          } else {
            const n = (
              await this.database.query<{ task_id: string }>(
                `SELECT task_id FROM manager_notifications
              WHERE id=$1 AND payload->>'recipientUserId'=$2 AND notification_type IN ('TASK_ASSIGNED','TASK_UNACKNOWLEDGED_REMINDER','TASK_ACKNOWLEDGED','TASK_STARTED')`,
                [item.id, actor.userId],
              )
            ).rows[0];
            const task = n ? await this.tasks.findTaskById(n.task_id) : null;
            if (!task || !(await this.tasks.canReadTask(actor, task))) {
              results.push({ ...item, status: "skipped" });
              continue;
            }
            await this.database.query(
              `UPDATE manager_notifications SET payload=jsonb_set(payload,'{readAtByUserId}',
              COALESCE(payload->'readAtByUserId','{}'::jsonb) || jsonb_build_object($2::text,
                COALESCE(payload->'readAtByUserId'->>$2::text,clock_timestamp()::text)),true)
              WHERE id=$1 AND payload->>'recipientUserId'=$2`,
              [item.id, actor.userId],
            );
          }
        }
        results.push({ ...item, status: "read" });
      } catch {
        results.push({ ...item, status: "failed" });
      }
    }
    return { results };
  }
}
