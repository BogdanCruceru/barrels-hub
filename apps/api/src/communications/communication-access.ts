import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { DatabaseTransaction } from "../database/database.service";

export function writesEnabled() {
  return process.env.COMMUNICATIONS_READ_ONLY !== "true";
}
export function requireWrites() {
  if (!writesEnabled())
    throw new ServiceUnavailableException("Informările sunt temporar disponibile pentru citire.");
}
export function parseInput<T>(
  schema: { safeParse(input: unknown): { success: true; data: T } | { success: false } },
  input: unknown,
): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new BadRequestException("Datele informării sunt nevalide.");
  return result.data;
}
export async function requireActive(db: DatabaseTransaction, user: string) {
  if (
    !(await db.query("SELECT id FROM users WHERE id=$1 AND active FOR SHARE", [user])).rows.length
  )
    throw new ForbiddenException();
}
export async function access(
  db: DatabaseTransaction,
  id: string,
  user: string,
  allowDraft = false,
  writing = false,
) {
  // Acquire the lock before checking publication state. A concurrent FIRST can commit while we wait.
  if (writing)
    await db.query(
      `SELECT c.id FROM communications c WHERE id=$1 AND (c.creator_id=$2
    OR EXISTS(SELECT FROM communication_participants p WHERE p.conversation_id=c.id AND p.user_id=$2)) FOR UPDATE`,
      [id, user],
    );
  const { rows } = await db.query<{ creator_id: string; subject: string | null; last_seq: number }>(
    `
    SELECT c.creator_id,c.subject,c.last_seq FROM communications c WHERE c.id=$1 AND
    ((c.subject IS NOT NULL AND EXISTS(SELECT FROM communication_participants WHERE conversation_id=c.id AND user_id=$2))
    OR ($3 AND c.subject IS NULL AND c.creator_id=$2))
    `,
    [id, user, allowDraft],
  );
  if (!rows[0]) throw new NotFoundException();
  return rows[0];
}
