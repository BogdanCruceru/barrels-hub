import { randomUUID } from "node:crypto";
import {
  taskConversationMessageSchema,
  type AuthPrincipal,
  type TaskDto,
  type InboxAttentionEntryDto,
  type TaskConversationDto,
  type TaskConversationMessageDto,
} from "@barrels/contracts";
import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { isUUID } from "class-validator";
import { TASK_CONVERSATION_PARTICIPANT_SQL } from "../authorization/task-read.policy";
import { enqueuePersonalTaskPush } from "../push/personal-task-push";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import { WorkRequestsRepository } from "./work-requests.repository";

const noticeType = "TASK_CONVERSATION_MESSAGE";
const pageSize = 30;

interface MessageRow {
  id: string;
  author_id: string;
  author_name: string;
  body: string;
  created_at: Date | string;
  unread_notice_id?: string | null;
}

function messageDto(row: MessageRow): TaskConversationMessageDto {
  return {
    id: row.id,
    authorId: row.author_id,
    authorName: row.author_name,
    text: row.body,
    sentAt: new Date(row.created_at).toISOString(),
    ...(row.unread_notice_id ? { unreadNoticeId: row.unread_notice_id } : {}),
  };
}

@Injectable()
export class TaskConversationService {
  constructor(
    private readonly database: DatabaseService,
    private readonly tasks: WorkRequestsRepository,
    private readonly config: ConfigService,
  ) {}

  get enabled(): boolean {
    return this.database.enabled && this.config.get("TASK_CONVERSATION_ENABLED") === "true";
  }

  private assertAvailable(taskId: string): void {
    if (!this.enabled || !isUUID(taskId)) throw new NotFoundException();
  }

  async read(taskId: string, actor: AuthPrincipal, history: boolean, before?: string): Promise<TaskConversationDto> {
    this.assertAvailable(taskId);
    if (before !== undefined && (!history || !isUUID(before))) throw new BadRequestException();
    const result = await this.database.transaction(async tx => {
      await tx.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const access = await tx.query(`SELECT 1 FROM public.tasks t JOIN public.users u ON u.id=$2
        WHERE t.id=$1 AND ${TASK_CONVERSATION_PARTICIPANT_SQL}`, [taskId, actor.userId]);
      if (!access.rows.length) return null;

      const unread = await tx.query<{ count: number }>(`
        SELECT count(*)::int AS count FROM public.manager_notifications
        WHERE task_id=$1 AND notification_type=$3 AND payload->>'recipientUserId'=$2::text
          AND payload->'readAtByUserId'->>$2::text IS NULL`, [taskId, actor.userId, noticeType]);
      const limit = history ? pageSize : 1;
      const rows = (await tx.query<MessageRow>(`
        SELECT m.id,m.author_id,a.display_name AS author_name,m.body,m.created_at,n.id AS unread_notice_id
        FROM public.task_conversation_messages m JOIN public.users a ON a.id=m.author_id
        LEFT JOIN public.manager_notifications n ON $6::boolean AND n.task_id=m.task_id
          AND n.notification_type=$5 AND n.payload->>'messageId'=m.id::text
          AND n.payload->>'recipientUserId'=$2::text AND n.payload->'readAtByUserId'->>$2::text IS NULL
        WHERE m.task_id=$1 AND ($3::uuid IS NULL OR (m.created_at,m.id) <
          (SELECT c.created_at,c.id FROM public.task_conversation_messages c
           WHERE c.task_id=m.task_id AND c.id=$3::uuid))
        ORDER BY m.created_at DESC,m.id DESC LIMIT $4
      `, [taskId, actor.userId, before ?? null, limit + Number(history), noticeType, history])).rows;
      const page = rows.slice(0, limit);
      return {
        messages: page.reverse().map(messageDto),
        nextBefore: rows.length > limit ? page[0]!.id : null,
        unreadCount: unread.rows[0]!.count,
      };
    });
    if (!result) throw new NotFoundException();
    return result;
  }

  async send(taskId: string, actor: AuthPrincipal, input: unknown): Promise<TaskConversationMessageDto> {
    this.assertAvailable(taskId);
    const parsed = taskConversationMessageSchema.safeParse(input);
    if (!parsed.success) throw new BadRequestException("Mesajul trebuie să conțină între 1 și 2000 de caractere.");
    const { clientMessageId, text } = parsed.data;
    const result = await this.tasks.withTaskForUpdate(taskId, async (task, tx) => {
      if (!task || !tx) return null;
      const participants = await this.lockParticipants(task, actor, tx);
      const author = participants.find(user => user.id === actor.userId);
      if (!author) return null;
      const prior = (await tx.query<Omit<MessageRow, "author_name">>(`
        SELECT id,author_id,body,created_at FROM public.task_conversation_messages
        WHERE task_id=$1 AND author_id=$2 AND client_message_id=$3`,
      [taskId, author.id, clientMessageId])).rows[0];
      if (prior) {
        if (prior.body !== text) return "conflict" as const;
        return messageDto({ ...prior, author_name: author.display_name });
      }

      return this.insertMessage(tx,task,author,participants,clientMessageId,text);
    });
    if (!result) throw new NotFoundException();
    if (result === "conflict") throw new ConflictException({ error: "task_conversation_message_conflict" });
    return result;
  }

  async lockParticipants(task: TaskDto, actor: AuthPrincipal, tx: DatabaseTransaction) {
    // Scope administration takes the user lock first. Check after waiting for any access changes.
    await tx.query("SELECT id FROM public.users WHERE id=$1 FOR SHARE", [actor.userId]);
    await tx.query("SELECT id FROM public.locations WHERE id=$1 FOR SHARE", [task.locationId]);
    if (task.responsibleDivisionId) {
      await tx.query("SELECT id FROM public.divisions WHERE id=$1 FOR SHARE", [task.responsibleDivisionId]);
      await tx.query("SELECT location_id FROM public.location_divisions WHERE location_id=$1 AND division_id=$2 FOR SHARE",
        [task.locationId, task.responsibleDivisionId]);
    }
    return (await tx.query<{ id: string; display_name: string }>(`
      SELECT u.id,u.display_name FROM public.tasks t CROSS JOIN public.users u
      WHERE t.id=$1 AND ${TASK_CONVERSATION_PARTICIPANT_SQL}`, [task.id])).rows;
  }

  async insertMessage(tx: DatabaseTransaction, task: TaskDto, author: {id:string; display_name:string},
    participants: readonly {id:string}[], clientMessageId: string, text: string, officialPushRecipient?: string): Promise<TaskConversationMessageDto> {
    const taskId = task.id;
    // The Task lock serializes writers. An official event can be one logical millisecond ahead of wall time.
    const message = (await tx.query<Omit<MessageRow, "author_name">>(`
      INSERT INTO public.task_conversation_messages(id,task_id,author_id,client_message_id,body,created_at)
      VALUES($1,$2,$3,$4,$5,GREATEST(clock_timestamp(),
        (SELECT created_at + interval '1 microsecond' FROM public.task_conversation_messages WHERE task_id=$2 ORDER BY created_at DESC,id DESC LIMIT 1),
        (SELECT created_at + interval '1 microsecond' FROM public.task_operational_events WHERE task_id=$2 ORDER BY created_at DESC,id DESC LIMIT 1)))
      RETURNING id,author_id,body,created_at`,
    [randomUUID(), taskId, author.id, clientMessageId, text])).rows[0]!;
    const recipientIds = participants.filter(user => user.id !== author.id).map(user => user.id);
    if (recipientIds.length) {
      const inserted = await tx.query<{ id: string; recipient: string }>(`
        INSERT INTO public.manager_notifications(id,task_id,location_id,notification_type,payload,created_at)
        SELECT gen_random_uuid(),$1::uuid,$2::uuid,$3::text,jsonb_build_object(
          'type',$3::text,'taskId',$1::uuid::text,'locationId',$2::uuid::text,'messageId',$4::text,
          'recipientUserId',recipient_id::text,'readAtByUserId','{}'::jsonb),$5::timestamptz
        FROM unnest($6::uuid[]) AS recipient_id
        RETURNING id,payload->>'recipientUserId' AS recipient`,
      [taskId, task.locationId, noticeType, message.id, message.created_at, recipientIds]);
      await enqueuePersonalTaskPush(tx, taskId, noticeType, inserted.rows.filter(row => row.recipient !== officialPushRecipient).map(row => row.id));
    }
    return messageDto({ ...message, author_name: author.display_name });
  }

  async inbox(actor: AuthPrincipal): Promise<InboxAttentionEntryDto[]> {
    if (!this.enabled) return [];
    const rows = (await this.database.query<{ id: string; task_id: string; title: string; created_at: Date | string; read: boolean }>(`
      SELECT n.id,n.task_id,t.payload->>'title' AS title,n.created_at,
        (n.payload->'readAtByUserId'->>u.id::text IS NOT NULL) AS read
      FROM public.manager_notifications n JOIN public.tasks t ON t.id=n.task_id
      JOIN public.users u ON u.id=$1
      WHERE n.notification_type=$2 AND n.payload->>'recipientUserId'=u.id::text AND ${TASK_CONVERSATION_PARTICIPANT_SQL}
      ORDER BY n.created_at DESC,n.id DESC`, [actor.userId, noticeType])).rows;
    return rows.map(row => ({
      id: row.id, taskId: row.task_id, title: row.title, createdAt: new Date(row.created_at).toISOString(),
      kind: "conversation", action: false, read: row.read,
    }));
  }

  async markRead(ids: string[], actor: AuthPrincipal): Promise<Set<string>> {
    if (!this.enabled || !ids.length) return new Set();
    const rows = (await this.database.query<{ id: string }>(`
      UPDATE public.manager_notifications n
      SET payload=jsonb_set(n.payload,ARRAY['readAtByUserId',u.id::text],
        to_jsonb(COALESCE(n.payload->'readAtByUserId'->>u.id::text,clock_timestamp()::text)),true)
      FROM public.tasks t CROSS JOIN public.users u
      WHERE n.task_id=t.id AND u.id=$1 AND n.id=ANY($2::uuid[]) AND n.notification_type=$3
        AND n.payload->>'recipientUserId'=u.id::text AND ${TASK_CONVERSATION_PARTICIPANT_SQL}
      RETURNING n.id`, [actor.userId, ids, noticeType])).rows;
    return new Set(rows.map(row => row.id));
  }
}
