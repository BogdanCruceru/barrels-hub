import type { SchemaExecutor } from "./schema-contract";
import { preflightV22 } from "./preflight-v22";

/** Run inside the same transaction as the DDL, after pinning the connection and checking v21. */
export async function verifyProductionV22Operator(db: SchemaExecutor, expectedOwner?: string): Promise<void> {
  if (!expectedOwner) throw new Error("V22_EXPECTED_DATABASE_OWNER_REQUIRED");
  const { rows } = await db.query<{ eligible: boolean }>(`
    SELECT current_user = 'postgres' AND session_user = 'postgres'
      AND (SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname = current_database()) = $1::name
      AND has_schema_privilege(current_user, 'public', 'CREATE')
      AND (SELECT count(*) = 5 AND bool_and(relowner = current_user::regrole)
             FROM pg_class WHERE oid IN ('public.tasks'::regclass, 'public.attachments'::regclass,
               'public.task_conversation_messages'::regclass, 'public.schema_initialization'::regclass,
               'public.schema_migrations'::regclass)) AS eligible`, [expectedOwner]);
  if (!rows[0]?.eligible) throw new Error("V22_OPERATOR_OWNERSHIP_REQUIRED");
  const source = await preflightV22(db);
  if (source.origin !== "LEGACY") throw new Error("V22_LEGACY_PROFILE_REQUIRED");
}
