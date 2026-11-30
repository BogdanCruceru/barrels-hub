import { ConflictException, BadRequestException, ForbiddenException } from "@nestjs/common";
import type { DirectoryPerson, RecipientCriteria, CommunicationWrite } from "@barrels/contracts";
import type { DatabaseTransaction } from "../database/database.service";
import { access } from "./communication-access";

const recipients = `SELECT u.id,u.display_name AS name FROM users u WHERE u.active AND u.id<>$1
 AND ($2::uuid IS NULL OR NOT EXISTS(SELECT FROM communication_participants p WHERE p.conversation_id=$2 AND p.user_id=u.id))
 AND ($3 OR u.id=ANY($4::uuid[]) OR (
   (cardinality($5::text[])>0 OR cardinality($6::uuid[])>0 OR cardinality($7::uuid[])>0)
   AND (cardinality($5::text[])=0 OR u.roles ?| $5)
   AND ((cardinality($6::uuid[])=0 AND cardinality($7::uuid[])=0) OR EXISTS(
     SELECT FROM user_location_divisions m JOIN locations l ON l.id=m.location_id AND l.active
     JOIN divisions d ON d.id=m.division_id AND d.active
     JOIN location_divisions ld ON ld.location_id=l.id AND ld.division_id=d.id AND ld.active
     WHERE m.user_id=u.id AND m.active AND (cardinality($6::uuid[])=0 OR l.id=ANY($6))
     AND (cardinality($7::uuid[])=0 OR d.id=ANY($7)))))) ORDER BY u.id`;

export async function previewRecipients(
  db: DatabaseTransaction,
  user: string,
  id: string | null,
  criteria: RecipientCriteria,
  offset: number,
  publishing = false,
) {
  if (id && (await access(db, id, user)).creator_id !== user) throw new ForbiddenException();
  const values = [
    user,
    id,
    criteria.all,
    criteria.people,
    criteria.roles,
    criteria.locations,
    criteria.divisions,
  ];
  const { rows } = await db.query<{
    ids: string[];
    people: DirectoryPerson[];
    total: number;
    fingerprint: string;
  }>(
    `WITH matched AS MATERIALIZED (${recipients})
    SELECT CASE WHEN $9 THEN ARRAY(SELECT id FROM matched ORDER BY id) ELSE ARRAY[]::uuid[] END AS ids,
    (SELECT count(*)::integer FROM matched) AS total,
    (SELECT encode(sha256(convert_to(coalesce(string_agg(id::text,',' ORDER BY id),''),'UTF8')),'hex') FROM matched) AS fingerprint,
    coalesce((SELECT jsonb_agg(to_jsonb(page) ORDER BY page.name,page.id)
      FROM (SELECT id,name FROM matched ORDER BY name,id LIMIT (CASE WHEN $9 THEN 0 ELSE 30 END) OFFSET $8) page),'[]') AS people`,
    [...values, offset, publishing],
  );
  return rows[0]!;
}
export async function approvedRecipients(
  db: DatabaseTransaction,
  user: string,
  id: string | null,
  input: Extract<CommunicationWrite, { recipients: unknown }>,
) {
  if (input.recipients.criteria.all && !input.recipients.confirmedAll)
    throw new BadRequestException("Confirmă destinatarii.");
  // One short lock scope fixes membership, roles, new hires and deactivations at publication.
  await db.query(
    "LOCK TABLE users,locations,divisions,location_divisions,user_location_divisions IN SHARE MODE",
  );
  const result = await previewRecipients(db, user, id, input.recipients.criteria, 0, true);
  if (result.fingerprint !== input.recipients.fingerprint)
    throw new ConflictException("Lista destinatarilor s-a schimbat. Verifică lista actualizată.");
  if (!result.total) throw new BadRequestException("Alege cel puțin un destinatar.");
  return result.ids;
}
