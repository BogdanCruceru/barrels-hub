import type { SchemaExecutor } from "./schema-contract";

// The restored PG17 LEGACY ACL. Owner-issued, table-level, without grant option.
const privileges = ["DELETE", "INSERT", "MAINTAIN", "REFERENCES", "SELECT", "TRIGGER", "TRUNCATE", "UPDATE"];

export async function verifyV22RoleBoundary(db: SchemaExecutor): Promise<void> {
  // An object ACL alone cannot detect a role that can SET ROLE to the owner or
  // use PostgreSQL's predefined database-wide privileges through another role.
  const unsafe = await db.query(`
    SELECT 1 FROM pg_roles exposed CROSS JOIN pg_roles via
    WHERE exposed.rolname IN ('anon','authenticated','service_role','authenticator')
      AND (pg_has_role(exposed.oid,via.oid,'SET') OR pg_has_role(exposed.oid,via.oid,'USAGE'))
      AND (via.rolsuper OR via.rolcreaterole OR
        (exposed.rolname IN ('anon','authenticated') AND via.rolbypassrls) OR EXISTS (
        SELECT FROM pg_class t WHERE t.oid IN ('public.attachments'::regclass,'public.task_conversation_messages'::regclass)
          AND pg_has_role(via.oid,t.relowner,'USAGE')
      ) OR EXISTS (
        SELECT FROM pg_roles cap WHERE cap.rolname IN ('pg_read_all_data','pg_write_all_data','pg_maintain',
          'pg_read_server_files','pg_write_server_files','pg_execute_server_program') AND pg_has_role(via.oid,cap.oid,'USAGE')
      )) LIMIT 1`);
  if (unsafe.rows.length) throw new Error("V22_UNSAFE_API_ROLE_MEMBERSHIP");
}

/** Read-only. Call in the migration transaction again, even after preflight passed. */
export async function inspectV21AttachmentAccess(db: SchemaExecutor, legacy: boolean): Promise<boolean> {
  await verifyV22RoleBoundary(db);
  const { rows: [state] } = await db.query(`
    SELECT c.relrowsecurity AND c.relowner=(SELECT relowner FROM pg_class WHERE oid='public.tasks'::regclass)
      AND NOT EXISTS (SELECT FROM pg_policy WHERE polrelid=c.oid)
      AND NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid=c.oid AND NOT attisdropped AND attacl IS NOT NULL
        AND EXISTS (SELECT FROM aclexplode(attacl))) AS secure,
      pg_get_userbyid(c.relowner) AS owner FROM pg_class c WHERE c.oid='public.attachments'::regclass`);
  if (!state?.secure) throw new Error("V22_ATTACHMENT_RLS_OWNER_OR_COLUMN_ACL");
  const { rows } = await db.query(`
    SELECT pg_get_userbyid(a.grantee) AS grantee, a.privilege_type, a.is_grantable, a.grantor=c.relowner AS owner_issued
    FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
    WHERE c.oid='public.attachments'::regclass AND a.grantee<>c.relowner ORDER BY a.privilege_type COLLATE "C"`);
  if (!rows.length) return false;
  if (!legacy || state.owner !== "postgres" || rows.length !== privileges.length || !rows.every((row, i) =>
    row.grantee === "service_role" && row.owner_issued && !row.is_grantable && row.privilege_type === privileges[i])) {
    throw new Error("V22_UNRECOGNIZED_ATTACHMENT_ACL");
  }
  const receipt = await db.query("SELECT origin FROM public.schema_initialization");
  if (receipt.rows.length !== 1 || receipt.rows[0]?.origin !== "LEGACY") throw new Error("V22_LEGACY_RECEIPT_REQUIRED");
  return true;
}
