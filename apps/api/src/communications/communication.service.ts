import { createHash, randomUUID } from "node:crypto";
import {
  Injectable,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
} from "@nestjs/common";
import {
  communicationWrite,
  communicationPreference,
  communicationReadSelection,
  type CommunicationReadCutoff,
  communicationPreview,
  type DirectoryPerson,
  type ParticipantReadPage,
  type CommunicationSummary,
  type CommunicationMessage,
} from "@barrels/contracts";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import { access, requireActive, requireWrites, parseInput } from "./communication-access";
import { approvedRecipients, previewRecipients } from "./communication-directory";
import { queueCommunicationPush } from "./communication-push";

const unread = `SELECT count(*)::integer FROM communication_messages n WHERE n.conversation_id=c.id AND n.seq>p.last_read_seq AND n.author_id<>p.user_id`;
const summary = `SELECT c.id,c.subject,c.creator_id AS creator,c.last_seq AS "lastSeq",p.last_read_seq AS "lastRead",c.activity_at AS at,p.muted,p.archived,
  (SELECT count(*)::int FROM communication_participants a WHERE a.conversation_id=c.id) AS participants,(${unread}) AS unread,
  coalesce(left(m.body,120),CASE WHEN m.kind='ADDED' THEN 'Participanți adăugați' ELSE
    (SELECT CASE WHEN a.kind='PHOTO' THEN 'Fotografie' ELSE 'Document PDF' END FROM communication_media a WHERE a.message_id=m.id ORDER BY a.id LIMIT 1) END,'') AS excerpt
  FROM communication_participants p JOIN communications c ON c.id=p.conversation_id
  JOIN communication_messages m ON m.conversation_id=c.id AND m.seq=c.last_seq WHERE p.user_id=$1`;
const unreadParticipation = `FROM communication_participants p
 JOIN communications c ON c.id=p.conversation_id WHERE p.user_id=$1
 AND c.last_seq>p.last_read_seq AND EXISTS(SELECT FROM communication_messages n WHERE n.conversation_id=c.id
 AND n.seq>p.last_read_seq AND n.author_id<>p.user_id)`;
export const unreadThreadsSql = `SELECT count(*)::int AS count ${unreadParticipation} AND NOT p.muted AND NOT p.archived`;
export const hiddenUnreadSql = `EXISTS(SELECT 1 ${unreadParticipation} AND (p.muted OR p.archived))`;

// Bound the lookup to recently active participant threads. A grouped Push and its
// foreground equivalent share the outbox event ID, even across browser windows.
export const latestSignalSql = `SELECT jsonb_build_object('id',latest.id,'conversationId',latest.conversation_id,
  'at',latest.created_at,'key',coalesce(push.id,latest.id),'alreadyRead',latest.seq<=latest.last_read_seq) FROM (
    SELECT inbound.*,p.last_read_seq FROM communication_participants p JOIN communications c ON c.id=p.conversation_id
    JOIN users recipient ON recipient.id=p.user_id AND recipient.active
    CROSS JOIN LATERAL (SELECT m.id,m.seq,m.conversation_id,m.created_at FROM communication_messages m
      WHERE m.conversation_id=p.conversation_id AND m.seq>p.push_after_seq AND m.author_id<>p.user_id
        AND m.created_at>=p.joined_at AND m.created_at>=statement_timestamp()-interval '2 minutes'
      ORDER BY m.seq DESC LIMIT 1) inbound
    WHERE p.user_id=$1 AND NOT p.muted AND c.activity_at>=statement_timestamp()-interval '2 minutes'
    ORDER BY inbound.created_at DESC,inbound.id DESC LIMIT 1) latest
  LEFT JOIN outbox_events push ON push.deduplication_key='communication:'||latest.conversation_id::text||':'||($1::uuid)::text||':'||
    extract(epoch from date_trunc('minute',latest.created_at)+interval '1 minute')::bigint::text`;

@Injectable()
export class CommunicationService {
  constructor(private readonly db: DatabaseService) {}
  asUser<T>(user: string, work: (tx: DatabaseTransaction) => Promise<T>) {
    return this.db.transaction(async (tx) => {
      await requireActive(tx, user);
      return work(tx);
    });
  }
  preview(user: string, raw: unknown) {
    const input = parseInput(communicationPreview, raw);
    return this.asUser(user, async (tx) => {
      const { ids: _, ...page } = await previewRecipients(
        tx,
        user,
        input.conversationId ?? null,
        input.criteria,
        input.offset,
      );
      return page;
    });
  }
  catalog(user: string) {
    return this.asUser(user, async (tx) => ({
      locations: (
        await tx.query<DirectoryPerson>(
          "SELECT id,name FROM locations WHERE active ORDER BY name,id",
        )
      ).rows,
      divisions: (
        await tx.query<DirectoryPerson>(
          "SELECT id,name FROM divisions WHERE active ORDER BY name,id",
        )
      ).rows,
    }));
  }
  directory(user: string, q: string, offset: number) {
    return this.asUser(
      user,
      async (tx) =>
        (
          await tx.query<DirectoryPerson>(
            `SELECT id,display_name AS name FROM users WHERE active
      AND id<>$1 AND position(lower($2) in lower(display_name))>0 ORDER BY display_name,id LIMIT 30 OFFSET $3`,
            [user, q.slice(0, 120), offset],
          )
        ).rows,
    );
  }
  draft(user: string, id: string) {
    requireWrites();
    return this.asUser(user, async (tx) => {
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1,23))", [user]);
      const existing = (
        await tx.query("SELECT creator_id,subject FROM communications WHERE id=$1", [id])
      ).rows[0];
      if (existing) {
        if (existing.creator_id !== user || existing.subject !== null)
          throw new ConflictException();
        return { id };
      }
      const count = await tx.query(
        "SELECT count(*)::int n FROM communications WHERE creator_id=$1 AND subject IS NULL AND created_at>now()-interval '24 hours'",
        [user],
      );
      if (count.rows[0]!.n >= 20)
        throw new HttpException("Prea multe informări în pregătire.", 429);
      await tx.query("INSERT INTO communications(id,creator_id) VALUES($1,$2)", [id, user]);
      return { id };
    });
  }
  list(user: string, archived: boolean, offset: number) {
    return this.asUser(
      user,
      async (tx) =>
        (
          await tx.query<CommunicationSummary>(
            summary + " AND p.archived=$2 ORDER BY c.activity_at DESC,c.id DESC LIMIT 30 OFFSET $3",
            [user, archived, offset],
          )
        ).rows,
    );
  }
  readSelection(user: string) {
    return this.asUser(user, async (tx) => (await tx.query<CommunicationReadCutoff>(
      `SELECT c.id,c.last_seq AS through ${unreadParticipation} ORDER BY c.id`, [user],
    )).rows);
  }
  markSelectedRead(user: string, raw: unknown) {
    requireWrites();
    const { threads } = parseInput(communicationReadSelection, raw);
    return this.asUser(user, async (tx) => {
      // A retry reuses the same upper bounds, even if another publication has committed.
      await tx.query(
        `UPDATE communication_participants p SET last_read_seq=s.through
         FROM (SELECT id,max(through) AS through FROM unnest($2::uuid[], $3::int[]) AS cut(id,through)
               GROUP BY id) s JOIN communications c ON c.id=s.id
         WHERE p.user_id=$1 AND p.conversation_id=s.id AND c.subject IS NOT NULL
         AND s.through<=c.last_seq AND p.last_read_seq<s.through
         AND EXISTS (SELECT FROM communication_messages m WHERE m.conversation_id=s.id
                     AND m.seq>p.last_read_seq AND m.seq<=s.through AND m.author_id<>p.user_id)`,
        [user, threads.map(t => t.id), threads.map(t => t.through)],
      );
      return { saved: true };
    });
  }
  detail(user: string, id: string) {
    return this.asUser(user, async (tx) => {
      await access(tx, id, user);
      return (
        await tx.query<CommunicationSummary>(
          `SELECT d.*, totals.* FROM (${summary} AND c.id=$2) d
        CROSS JOIN LATERAL (SELECT count(*) FILTER (WHERE kind='PHOTO')::int AS "photoCount",
          count(*) FILTER (WHERE kind='PDF')::int AS "pdfCount" FROM communication_media
          WHERE conversation_id=d.id AND message_id IS NOT NULL) totals`,
          [user, id],
        )
      ).rows[0]!;
    });
  }
  members(user: string, id: string, offset: number) {
    return this.asUser(user, async (tx) => {
      await access(tx, id, user);
      return (
        await tx.query<DirectoryPerson>(
          `SELECT u.id,u.display_name AS name
      FROM communication_participants p JOIN users u ON u.id=p.user_id WHERE p.conversation_id=$1 ORDER BY u.display_name,u.id LIMIT 30 OFFSET $2`,
          [id, offset],
        )
      ).rows;
    });
  }
  participantReadPage(user: string, id: string, offset: number) {
    return this.asUser(user, async (tx) => {
      const conversation = await access(tx, id, user);
      if (conversation.creator_id !== user) throw new ForbiddenException();
      // Keep the page and the all-recipient summary on the same database snapshot.
      const result = await tx.query<ParticipantReadPage>(
        `WITH members AS MATERIALIZED (
          SELECT p.user_id AS id, u.display_name AS name, EXISTS (
            SELECT FROM communication_messages m WHERE m.conversation_id=p.conversation_id
            AND m.seq>p.last_read_seq AND m.author_id<>p.user_id
          ) AS "hasUnread"
          FROM communication_participants p JOIN users u ON u.id=p.user_id
          WHERE p.conversation_id=$1
        ), page AS (SELECT * FROM members ORDER BY name,id LIMIT 30 OFFSET $2)
        SELECT (SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY name,id),'[]'::jsonb) FROM page) AS people,
          count(*) FILTER (WHERE id<>$3)::int AS recipients,
          count(*) FILTER (WHERE id<>$3 AND NOT "hasUnread")::int AS "upToDate" FROM members`,
        [id, offset, user],
      );
      return result.rows[0]!;
    });
  }
  history(user: string, id: string, before: number, after: number) {
    return this.asUser(user, async (tx) => {
      await access(tx, id, user);
      const { rows } = await tx.query<CommunicationMessage>(
        `SELECT m.id,m.seq,m.kind,m.body,m.created_at AS at,u.display_name AS author,m.author_id AS "authorId",
        ARRAY(SELECT au.display_name FROM unnest(m.added_users) a(id) JOIN users au ON au.id=a.id ORDER BY au.display_name,au.id) AS added,
        coalesce((SELECT jsonb_agg(jsonb_build_object('id',a.id,'kind',a.kind,'filename',a.filename,'bytes',a.bytes,'at',a.created_at,'owner',a.owner_id) ORDER BY a.created_at,a.id)
        FROM communication_media a WHERE a.message_id=m.id),'[]') AS media
        FROM communication_messages m JOIN users u ON u.id=m.author_id WHERE m.conversation_id=$1 AND m.seq<$2 AND m.seq>$3
        ORDER BY m.seq ${after ? "ASC" : "DESC"} LIMIT 30`,
        [id, before, after],
      );
      return after ? rows : rows.reverse();
    });
  }
  preferences(user: string, id: string, raw: unknown) {
    requireWrites();
    const p = parseInput(communicationPreference, raw);
    return this.asUser(user, async (tx) => {
      const c = await access(tx, id, user, false, p.muted !== undefined);
      if ((p.readThrough ?? 0) > c.last_seq) throw new BadRequestException();
      await tx.query(
        `UPDATE communication_participants SET muted=coalesce($3,muted),archived=coalesce($4,archived),
        push_after_seq=CASE WHEN muted AND $3::boolean IS FALSE THEN greatest(push_after_seq,$6) ELSE push_after_seq END,
        last_read_seq=greatest(last_read_seq,coalesce($5,0)) WHERE conversation_id=$1 AND user_id=$2`,
        [id, user, p.muted ?? null, p.archived ?? null, p.readThrough ?? null, c.last_seq],
      );
      return { saved: true };
    });
  }
  receipt(user: string, id: string, operation: string) {
    return this.asUser(user, async (tx) => {
      await access(tx, id, user, true);
      const row = (
        await tx.query(
          "SELECT id,seq FROM communication_messages WHERE conversation_id=$1 AND author_id=$2 AND operation_id=$3",
          [id, user, operation],
        )
      ).rows[0];
      return { committed: !!row, id: row?.id, seq: row?.seq };
    });
  }
  publish(user: string, id: string, raw: unknown) {
    requireWrites();
    const input = parseInput(communicationWrite, raw);
    const hash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
    return this.asUser(user, async (tx) => {
      const c = await access(tx, id, user, true, true);
      const previous = (
        await tx.query(
          "SELECT id,seq,operation_hash FROM communication_messages WHERE conversation_id=$1 AND author_id=$2 AND operation_id=$3",
          [id, user, input.operationId],
        )
      ).rows[0];
      if (previous) {
        if (previous.operation_hash !== hash)
          throw new ConflictException("Cheie reutilizată cu alt conținut.");
        return { id: previous.id as string, seq: previous.seq as number };
      }
      if ((input.kind === "FIRST") !== (c.subject === null)) throw new ConflictException();
      const seq = c.last_seq + 1,
        messageId = randomUUID();
      let added: string[] = [];
      if (input.kind !== "REPLY") {
        if (c.creator_id !== user) throw new ForbiddenException();
        added = await approvedRecipients(tx, user, input.kind === "ADDED" ? id : null, input);
        const participants = input.kind === "FIRST" ? [user, ...added] : added;
        await tx.query(
          `INSERT INTO communication_participants(conversation_id,user_id,last_read_seq)
          SELECT $1,who,$3 FROM unnest($2::uuid[]) who`,
          [id, participants, c.last_seq],
        );
      }
      const body = input.kind === "ADDED" ? null : input.body || null;
      const media = input.kind === "ADDED" ? [] : input.media;
      if (input.kind !== "ADDED" && !media.length && !body)
        throw new BadRequestException("Scrie un mesaj sau atașează un fișier.");
      await tx.query(
        `INSERT INTO communication_messages(id,conversation_id,seq,author_id,operation_id,operation_hash,kind,body,added_users,created_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,clock_timestamp())`,
        [
          messageId,
          id,
          seq,
          user,
          input.operationId,
          hash,
          input.kind,
          body,
          input.kind === "ADDED" ? added : [],
        ],
      );
      if (media.length) {
        const linked = await tx.query(
          `UPDATE communication_media SET message_id=$1 WHERE conversation_id=$2 AND owner_id=$3
          AND id=ANY($4::uuid[]) AND message_id IS NULL AND status='READY' AND expires_at>clock_timestamp() RETURNING id`,
          [messageId, id, user, media],
        );
        if (linked.rows.length !== media.length)
          throw new ConflictException("Verifică atașamentele înainte de trimitere.");
      }
      await tx.query(
        "UPDATE communications SET last_seq=$2,activity_at=clock_timestamp(),subject=coalesce(subject,$3) WHERE id=$1",
        [id, seq, input.kind === "FIRST" ? input.subject : null],
      );
      await queueCommunicationPush(tx, id, user, messageId, seq);
      return { id: messageId, seq };
    });
  }
}
