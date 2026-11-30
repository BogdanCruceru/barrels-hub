import { createHash } from "node:crypto";
import {
  Inject,
  Injectable,
  BadRequestException,
  ConflictException,
  HttpException,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { communicationReservation, type MediaItem } from "@barrels/contracts";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import {
  ATTACHMENT_RUNTIME,
  type AttachmentRuntime,
} from "../attachments/attachment-runtime.provider";
import {
  access,
  requireActive,
  requireWrites,
  parseInput,
  writesEnabled,
} from "./communication-access";
import { safeFilename, validatePdf } from "./pdf-security";
import { generalKey } from "./communication-keys";

@Injectable()
export class CommunicationMediaService {
  constructor(
    private readonly db: DatabaseService,
    @Inject(ATTACHMENT_RUNTIME) private readonly runtime: AttachmentRuntime,
  ) {}
  private enabled() {
    if (!this.runtime.enabled)
      throw new ServiceUnavailableException("Stocarea privată este indisponibilă.");
    return this.runtime;
  }
  private async owner(tx: DatabaseTransaction, user: string, id: string, media: string) {
    await requireActive(tx, user);
    await access(tx, id, user, true);
    const row = (
      await tx.query(
        `SELECT *,expires_at>clock_timestamp() AS valid FROM communication_media
      WHERE id=$1 AND conversation_id=$2 AND owner_id=$3 AND message_id IS NULL FOR UPDATE`,
        [media, id, user],
      )
    ).rows[0];
    if (!row) throw new NotFoundException();
    return row;
  }
  reserve(user: string, id: string, raw: unknown) {
    requireWrites();
    const input = parseInput(communicationReservation, raw);
    const filename = safeFilename(input.filename, input.kind);
    return this.db.transaction(async (tx) => {
      await requireActive(tx, user);
      await access(tx, id, user, true);
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1,24))", [user]);
      const limits = (
        await tx.query(
          `SELECT count(*) FILTER(WHERE status IN ('READY','RESERVED') AND message_id IS NULL AND expires_at>now())::int AS active,
        count(*) FILTER(WHERE created_at>now()-interval '10 minutes')::int AS recent FROM communication_media WHERE owner_id=$1 AND message_id IS NULL AND created_at>now()-interval '24 hours'`,
          [user],
        )
      ).rows[0]!;
      const prior = (await tx.query("SELECT id FROM communication_media WHERE id=$1", [input.id]))
        .rows.length;
      if (!prior && (limits.active >= 20 || limits.recent >= 60))
        throw new HttpException("Limita temporară de încărcare a fost atinsă.", 429);
      await tx.query(
        `INSERT INTO communication_media(id,conversation_id,owner_id,kind,filename,declared_bytes)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO NOTHING`,
        [input.id, id, user, input.kind, filename, input.bytes],
      );
      const row = await this.owner(tx, user, id, input.id);
      if (
        !row.valid ||
        row.kind !== input.kind ||
        row.filename !== filename ||
        row.declared_bytes !== input.bytes ||
        !["RESERVED", "READY"].includes(row.status)
      )
        throw new ConflictException();
      if (row.status === "READY") return { id: input.id, ready: true };
      const put = await this.enabled().storage.createSignedUpload(
        generalKey(input.id, "raw"),
        input.bytes,
      );
      await tx.query("UPDATE communication_media SET last_put_at=clock_timestamp() WHERE id=$1", [
        input.id,
      ]);
      return { id: input.id, ready: false, ...put };
    });
  }
  finish(user: string, id: string, media: string) {
    requireWrites();
    return this.db.transaction(async (tx) => {
      const row = await this.owner(tx, user, id, media);
      if (!row.valid || !["READY", "RESERVED"].includes(row.status)) throw new ConflictException();
      if (row.status === "READY") return { ready: true };
      const slot = await tx.query(
        "SELECT pg_try_advisory_xact_lock(23,1) OR pg_try_advisory_xact_lock(23,2) AS ok",
      );
      if (!slot.rows[0]?.ok) throw new HttpException("Procesare ocupată. Reîncearcă.", 429);
      const runtime = this.enabled(),
        key = generalKey(media, "raw");
      const head = await runtime.storage.head(key);
      if (!head || head.sizeBytes !== row.declared_bytes)
        throw new BadRequestException("Dimensiunea încărcată diferă.");
      const raw = await runtime.storage.read(key, { maxBytes: 10485760 });
      if (raw.byteLength !== row.declared_bytes) throw new BadRequestException();
      let bytes = raw,
        mime: string;
      if (row.kind === "PDF") {
        await validatePdf(raw);
        mime = "application/pdf";
      } else {
        const processor = runtime.imageProcessor;
        if (!processor) throw new ServiceUnavailableException();
        const img = await processor.process({ bytes: raw, thumbnail: true });
        if (!img.thumbnail || img.normalizedBytes.byteLength > 10485760)
          throw new BadRequestException("Fotografie nevalidă.");
        bytes = img.normalizedBytes;
        mime = img.canonicalMediaType;
        await runtime.storage.writeNormalized(
          generalKey(media, "thumbnail.jpg"),
          img.thumbnail,
          "image/jpeg",
        );
      }
      await runtime.storage.writeNormalized(
        generalKey(media, row.kind === "PDF" ? "document.pdf" : "photo"),
        bytes,
        mime,
      );
      await tx.query(
        "UPDATE communication_media SET status='READY',bytes=$2,sha256=$3,mime=$4 WHERE id=$1",
        [media, bytes.byteLength, createHash("sha256").update(bytes).digest("hex"), mime],
      );
      return { ready: true };
    });
  }
  cancel(user: string, id: string, media: string) {
    requireWrites();
    return this.db.transaction(async (tx) => {
      await this.owner(tx, user, id, media);
      await tx.query(
        "UPDATE communication_media SET status='CANCELLED',expires_at=now() WHERE id=$1 AND status<>'CLEANED'",
        [media],
      );
      return { cancelled: true };
    });
  }
  download(user: string, id: string, media: string, thumb: boolean) {
    return this.db.transaction(async (tx) => {
      await requireActive(tx, user);
      await access(tx, id, user);
      const row = (
        await tx.query(
          "SELECT kind FROM communication_media WHERE id=$1 AND conversation_id=$2 AND message_id IS NOT NULL AND status='READY'",
          [media, id],
        )
      ).rows[0];
      if (!row || (thumb && row.kind !== "PHOTO")) throw new NotFoundException();
      return {
        ...(await this.enabled().storage.createSignedDownload(
          generalKey(
            media,
            thumb ? "thumbnail.jpg" : row.kind === "PDF" ? "document.pdf" : "photo",
          ),
          60,
        )),
        expiresInSeconds: 60 as const,
      };
    });
  }
  archive(user: string, id: string, kind: string, offset: number) {
    if (!["PHOTO", "PDF"].includes(kind)) throw new BadRequestException();
    return this.db.transaction(async (tx) => {
      await requireActive(tx, user);
      await access(tx, id, user);
      return (
        await tx.query<MediaItem>(
          `SELECT id,kind,filename,bytes,owner_id AS owner,created_at AS at FROM communication_media WHERE conversation_id=$1 AND kind=$2 AND message_id IS NOT NULL
        ORDER BY created_at DESC,id DESC LIMIT 30 OFFSET $3`,
          [id, kind, offset],
        )
      ).rows;
    });
  }
  async cleanup(): Promise<boolean> {
    if (!this.runtime.enabled || !writesEnabled()) return false;
    const store = this.runtime.storage;
    return this.db.transaction(async (tx) => {
      const row = (
        await tx.query(`SELECT id,message_id,(expires_at<=now()) AS expired FROM communication_media
        WHERE status<>'CLEANED' AND last_put_at<now()-interval '610 seconds'
        AND ((message_id IS NULL AND expires_at<=now()) OR (message_id IS NOT NULL AND NOT staging_clean))
        ORDER BY expires_at,id LIMIT 1 FOR UPDATE SKIP LOCKED`)
      ).rows[0];
      if (!row) {
        const draft = (
          await tx.query(`SELECT c.id FROM communications c WHERE c.subject IS NULL
          AND c.created_at<now()-interval '24 hours'
          AND NOT EXISTS(SELECT FROM communication_media m WHERE m.conversation_id=c.id AND (m.status<>'CLEANED' OR NOT m.staging_clean))
          ORDER BY c.created_at LIMIT 1 FOR UPDATE SKIP LOCKED`)
        ).rows[0];
        if (!draft) return false;
        await tx.query(
          "DELETE FROM communication_media WHERE conversation_id=$1 AND message_id IS NULL AND status='CLEANED' AND staging_clean",
          [draft.id],
        );
        const removed = await tx.query(
          "DELETE FROM communications c WHERE id=$1 AND subject IS NULL AND NOT EXISTS(SELECT FROM communication_media WHERE conversation_id=c.id) RETURNING id",
          [draft.id],
        );
        return removed.rows.length > 0;
      }
      await store.deleteKnownStagingObject(generalKey(row.id, "raw"));
      if (!row.message_id) {
        if (!store.deleteGeneralDraftObjects) throw new ServiceUnavailableException();
        await store.deleteGeneralDraftObjects(row.id);
      }
      await tx.query(
        "UPDATE communication_media SET staging_clean=true,status=CASE WHEN message_id IS NULL THEN 'CLEANED' ELSE status END WHERE id=$1",
        [row.id],
      );
      return true;
    });
  }
}
