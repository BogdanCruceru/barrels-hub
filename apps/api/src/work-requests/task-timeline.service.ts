import type { AuthPrincipal, TaskTimelineDto, TaskTimelineEntryDto } from "@barrels/contracts";
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { isUUID } from "class-validator";
import { TASK_CONVERSATION_PARTICIPANT_SQL, TASK_READ_PREDICATE_SQL } from "../authorization/task-read.policy";
import { DatabaseService } from "../database/database.service";

import { canReadConversationPhotos, canWriteConversationPhotos } from "../attachments/conversation-photo.policy";

const pageSize = 30;
type Cursor = [string, "m" | "o", string];
type Row = {
  id: string; source: Cursor[1]; at: string; kind: TaskTimelineEntryDto["kind"]; author_name: string;
  photos: TaskTimelineEntryDto["photos"] | null; photo_count:number | null;
  body: string | null; own_message: boolean; reassigned: string | null; child: string | null; related: string | null; notice: string | null;
};

function cursorFor(row: Row): string {
  return Buffer.from(JSON.stringify([row.at, row.source, row.id])).toString("base64url");
}

function parseCursor(raw?: string): Cursor | undefined {
  if (raw === undefined) return;
  if (raw.length <= 160 && /^[A-Za-z0-9_-]+$/.test(raw)) {
    try {
      const c = JSON.parse(Buffer.from(raw, "base64url").toString());
      if (Array.isArray(c) && c.length === 3 && typeof c[0] === "string" &&
          /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(c[0]) && Number.isFinite(Date.parse(c[0])) &&
          new Date(c[0]).toISOString() === c[0].slice(0, 23) + "Z" &&
          (c[1] === "m" || c[1] === "o") && typeof c[2] === "string" && isUUID(c[2])) return [c[0], c[1], c[2]];
    } catch { /* Malformed cursor. */ }
  }
  throw new BadRequestException("Cursor de istoric invalid.");
}

// Both branches are scoped before ordering. Audit metadata is never returned to the client.
function pageSql(forward: boolean, documents: boolean) {
  const direction = forward ? "ASC" : "DESC";
  return `WITH task_audit AS MATERIALIZED (
    SELECT DISTINCT ON (metadata->>'operationalEventId') action,actor_id,metadata
    FROM public.audit_events WHERE resource_type='task' AND resource_id=$1
      AND action IN ('task.reopened','task.blocked_clarification_continued','task.blocked_clarification_reassigned')
      AND metadata ? 'operationalEventId'
    ORDER BY metadata->>'operationalEventId',occurred_at DESC,id DESC
  ), links AS MATERIALIZED (
    SELECT e.id AS event_id,m.id AS message_id,a.metadata->>'conversationMode' AS mode
    FROM public.task_operational_events e JOIN task_audit a ON a.metadata->>'operationalEventId'=e.id::text
      AND a.actor_id=e.actor_id AND a.action='task.reopened'
    JOIN public.task_conversation_messages m ON m.task_id=e.task_id AND m.author_id=e.actor_id
      AND m.id::text=a.metadata->>'conversationMessageId'
    WHERE $3::boolean AND e.task_id=$1 AND e.event_type='RESOLUTION_CORRECTION'
      AND a.metadata->>'conversationMode' IN ('new','reuse')
  ), activity AS (
    SELECT m.id,'m'::text AS source,m.created_at,m.author_id,'MESSAGE'::text AS kind,m.body,
      NULL::text AS reassigned,NULL::uuid AS child,NULL::uuid AS related,m.id AS message_id
    FROM public.task_conversation_messages m
    WHERE $3::boolean AND m.task_id=$1 AND ($9::boolean OR m.body IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM links l WHERE l.mode='new' AND l.message_id=m.id)
    UNION ALL
    SELECT e.id,'o',e.created_at,e.actor_id,
      CASE WHEN e.event_type='BLOCKED_CLARIFICATION' THEN
        CASE WHEN a.action='task.blocked_clarification_reassigned' THEN 'REASSIGN' ELSE 'CONTINUE' END
        ELSE e.event_type END,
      CASE WHEN l.mode='reuse' OR e.event_type='FOLLOW_UP_CREATED' THEN '' ELSE e.instruction_text END,
      CASE WHEN a.action='task.blocked_clarification_reassigned' AND jsonb_typeof(a.metadata->'newAssigneeName')='string'
        THEN a.metadata->>'newAssigneeName' END,
      e.follow_up_task_id,CASE WHEN l.mode='reuse' THEN l.message_id END,
      CASE WHEN l.mode='new' THEN l.message_id END
    FROM public.task_operational_events e
    LEFT JOIN task_audit a ON a.metadata->>'operationalEventId'=e.id::text AND a.actor_id=e.actor_id
    LEFT JOIN links l ON l.event_id=e.id
    WHERE e.task_id=$1 AND (e.event_type IN ('BLOCKED_CLARIFICATION','RESOLUTION_CORRECTION') OR
      (e.event_type='FOLLOW_UP_CREATED' AND EXISTS (
        SELECT 1 FROM public.tasks t JOIN public.users u ON u.id=$2 WHERE t.id=e.follow_up_task_id AND ${TASK_READ_PREDICATE_SQL})))
  ), page AS (
    SELECT * FROM activity WHERE $4::timestamptz IS NULL OR
      (created_at,source,id) ${forward ? ">" : "<"} ($4::timestamptz,$5::text,$6::uuid)
    ORDER BY created_at ${direction},source ${direction},id ${direction} LIMIT $7
  )
  SELECT p.id,p.source,p.kind,p.body,p.reassigned,p.child,p.related,n.id AS notice,
    CASE WHEN $9::boolean AND $8::boolean AND p.message_id IS NOT NULL THEN
      (SELECT jsonb_agg(jsonb_build_object('id',f.id,'role','CONVERSATION','status','AVAILABLE','taskId',f.task_id,
        'conversationMessageId',f.conversation_message_id,'uploadedByUserId',f.uploaded_by_user_id,'uploaderName',a.display_name,
        'createdAt',f.created_at,'updatedAt',f.updated_at,'declaredMimeType',f.declared_mime_type,'declaredSizeBytes',f.declared_size_bytes,
        'width',f.width,'height',f.height,'normalizedMimeType',f.normalized_mime_type)${documents
          ? " || CASE WHEN f.pdf_filename IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('pdfFilename',f.pdf_filename,'normalizedSizeBytes',f.normalized_size_bytes) END"
          : ""} ORDER BY f.created_at,f.id)
       FROM public.attachments f WHERE f.task_id=$1 AND f.conversation_message_id=p.message_id AND f.status='AVAILABLE') END AS photos,
    CASE WHEN $9::boolean AND NOT $8::boolean AND p.message_id IS NOT NULL THEN
      (SELECT count(*)::int FROM public.attachments f WHERE f.task_id=$1 AND f.conversation_message_id=p.message_id) END AS photo_count,
    to_char(p.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at,
    COALESCE(a.display_name,CASE WHEN p.source='m' THEN 'Utilizator' ELSE 'Manager' END) AS author_name,
    p.source='m' AND p.author_id=$2 AS own_message
  FROM page p LEFT JOIN public.users a ON a.id=p.author_id
  LEFT JOIN public.manager_notifications n ON $8::boolean AND p.message_id IS NOT NULL AND n.task_id=$1
    AND n.notification_type='TASK_CONVERSATION_MESSAGE' AND n.payload->>'messageId'=p.message_id::text
    AND n.payload->>'recipientUserId'=$2::text AND n.payload->'readAtByUserId'->>$2::text IS NULL
  ORDER BY p.created_at ${direction},p.source ${direction},p.id ${direction}`;
}

@Injectable()
export class TaskTimelineService {
  constructor(private readonly db: DatabaseService, private readonly config: ConfigService) {}

  async read(taskId: string, user: AuthPrincipal, history: boolean, before?: string, after?: string, photos = false): Promise<TaskTimelineDto> {
    if (!this.db.enabled || !isUUID(taskId)) throw new NotFoundException();
    if ((before !== undefined && after !== undefined) || (!history && (before !== undefined || after !== undefined))) throw new BadRequestException();
    const cursor = parseCursor(before ?? after);
    return this.db.transaction(async tx => {
      await tx.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const access = (await tx.query<{ chat: boolean; review: boolean }>(`
        SELECT ($3::boolean AND (${TASK_CONVERSATION_PARTICIPANT_SQL})) AS chat,
          t.assignee_id<>u.id AND t.payload->>'status'='RESOLVED' AND t.payload->>'managerDecision' IS NULL AS review
        FROM public.tasks t JOIN public.users u ON u.id=$2 WHERE t.id=$1 AND ${TASK_READ_PREDICATE_SQL}`,
      [taskId, user.userId, this.config.get("TASK_CONVERSATION_ENABLED") === "true"])).rows[0];
      if (!access) throw new NotFoundException();
      const limit = history ? pageSize : 1;
      const rows = (await tx.query<Row>(pageSql(after !== undefined, this.db.supportsAttachmentDocuments), [taskId,user.userId,access.chat,
        cursor?.[0] ?? null,cursor?.[1] ?? null,cursor?.[2] ?? null,history ? limit+1 : 1,history && access.chat,photos && access.chat && canReadConversationPhotos(this.config)])).rows;
      const page = rows.slice(0,limit);
      if (!after) page.reverse();
      const entries = page.map((row): TaskTimelineEntryDto => ({
        id: row.id, kind: row.kind, text: row.body ?? "",
        ...(row.photos?.length ? {photos:row.photos} : {}), ...(row.photo_count ? {photoCount:row.photo_count} : {}), at: row.at, authorName: row.author_name,
        ...(row.own_message ? {ownMessage:true} : {}), ...(row.reassigned ? {reassignedToName:row.reassigned} : {}),
        ...(row.child ? {followUpTaskId:row.child} : {}), ...(row.related ? {relatedMessageId:row.related} : {}),
        ...(row.notice ? {unreadNoticeId:row.notice} : {}),
      }));
      const unread = access.chat && !history ? (await tx.query<{count:number}>(`SELECT count(*)::int AS count FROM manager_notifications
        WHERE task_id=$1 AND notification_type='TASK_CONVERSATION_MESSAGE' AND payload->>'recipientUserId'=$2::text
          AND payload->'readAtByUserId'->>$2::text IS NULL`, [taskId,user.userId])).rows[0]?.count : undefined;
      return {...(photos && access.chat ? {photoUploadEnabled:canWriteConversationPhotos(this.config)} : {}), access: access.chat ? "conversation" : "history", canRequestCorrection: access.chat && access.review,
        entries, ...(unread !== undefined ? {unreadCount:unread} : {}),
        oldest: page.length ? cursorFor(page[0]!) : null, newest: page.length ? cursorFor(page.at(-1)!) : null, hasMore: rows.length > limit};
    });
  }
}
