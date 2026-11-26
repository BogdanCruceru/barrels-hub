import { readFileSync } from "node:fs";
import { Client } from "pg";
import { classifySchema } from "./database-initialization";
import { parseProviderProfile, type ManagedCleanProfile } from "./managed-clean-profile";
import type { SchemaExecutor } from "./schema-contract";
import { inspectV21AttachmentAccess } from "./v22-permissions";

export async function preflightV22(db: SchemaExecutor, profile?: ManagedCleanProfile) {
  const state = await classifySchema(db, "postgres", profile);
  if (state.version !== 21 || !state.receipt) throw new Error("V22_SOURCE_V21_REQUIRED");
  const revoke = await inspectV21AttachmentAccess(db, state.origin === "LEGACY");
  const conflict = await db.query(`
    SELECT 1 WHERE current_setting('server_version_num')::int / 10000 <> 17
      OR NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.attachments'::regclass
        AND conname='attachments_role_check' AND convalidated AND pg_get_constraintdef(oid) =
        'CHECK ((attachment_role = ANY (ARRAY[''REPORT''::text, ''PROGRESS''::text, ''RESOLUTION''::text])))')
      OR to_regclass('public.attachments_conversation_message_idx') IS NOT NULL
      OR to_regclass('public.conversation_task_message_unique') IS NOT NULL
      OR to_regprocedure('public.require_conversation_photo()') IS NOT NULL
      OR to_regprocedure('public.guard_conversation_photo_link()') IS NOT NULL
      OR EXISTS (SELECT FROM pg_attribute WHERE attrelid='public.attachments'::regclass AND NOT attisdropped AND attname='conversation_message_id')
      OR EXISTS (SELECT FROM pg_constraint WHERE conrelid IN ('public.attachments'::regclass,'public.task_conversation_messages'::regclass)
        AND conname IN ('conversation_task_message_unique','attachments_conversation_check','attachments_conversation_message_fk'))
      OR EXISTS (SELECT FROM pg_trigger WHERE tgrelid IN ('public.attachments'::regclass,'public.task_conversation_messages'::regclass)
        AND tgname IN ('conversation_photo_link','conversation_message_content'))
      OR EXISTS (SELECT FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a
        WHERE d.defaclrole=current_user::regrole AND d.defaclobjtype='f' AND d.defaclnamespace IN (0,'public'::regnamespace)
        AND a.grantee<>0 AND a.grantee<>d.defaclrole AND pg_get_userbyid(a.grantee) NOT IN ('anon','authenticated','service_role'))`);
  if (conflict.rows.length) throw new Error("V22_SCHEMA_OR_DEFAULT_PRIVILEGE_CONFLICT");
  // Global administrative access exists independently of object ACLs and RLS.
  // Return the actual paths for comparison against the instance's approved inventory.
  const { rows: administrativeAccess } = await db.query(`
    SELECT member.rolname AS member, cap.rolname AS capability,
      pg_has_role(member.oid,cap.oid,'USAGE') AS inherited, pg_has_role(member.oid,cap.oid,'SET') AS can_set
    FROM pg_roles member CROSS JOIN pg_roles cap
    WHERE (cap.oid=(SELECT relowner FROM pg_class WHERE oid='public.attachments'::regclass)
      OR cap.rolsuper OR cap.rolname IN ('pg_read_all_data','pg_write_all_data','pg_maintain',
        'pg_read_server_files','pg_write_server_files','pg_execute_server_program'))
      AND (pg_has_role(member.oid,cap.oid,'USAGE') OR pg_has_role(member.oid,cap.oid,'SET'))
    ORDER BY 1,2`);
  return {origin: state.origin, version: state.version, serviceRoleAttachmentGrant: revoke ? "revoke_known_eight" : "absent", administrativeAccess};
}

const projects: Record<string,string> = {
  devtest: "ogjorcenpvkrknjvarve", client: "hvpvodjhmmqklrgshwsw", commercial: "iejwixsxkesqyfrwscdr",
};

async function main() {
  const [instance, caFile, ...extra] = process.argv.slice(2);
  if (!instance || !Object.hasOwn(projects, instance) || !caFile || extra.length) throw new Error("V22_TARGET_REQUIRED");
  const ref = projects[instance];
  const u = new URL(process.env.DATABASE_URL ?? "");
  const direct = u.hostname === `db.${ref}.supabase.co` && u.username === "postgres";
  const pool = u.hostname.endsWith(".pooler.supabase.com") && u.username === `postgres.${ref}`;
  if (!(direct || pool) || !["postgres:","postgresql:"].includes(u.protocol) || u.pathname !== "/postgres" ||
      !["","5432"].includes(u.port) || u.hash || !u.password ||
      [...u.searchParams].some(([k,v]) => k !== "sslmode" || !["require","verify-full"].includes(v))) throw new Error("V22_TARGET_MISMATCH");
  const client = new Client({host:u.hostname, port:5432, user:u.username, password:decodeURIComponent(u.password),
    database:"postgres", ssl:{ca:readFileSync(caFile),rejectUnauthorized:true}, connectionTimeoutMillis:7000,
    options:"-c default_transaction_read_only=on -c statement_timeout=10000 -c lock_timeout=2000"});
  try {
    await client.connect();
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const db: SchemaExecutor = {query:(q,p)=>client.query(q,p ? [...p] : undefined),exec:async()=>{throw new Error("READ_ONLY");}};
    const result = await preflightV22(db, parseProviderProfile(process.env.DATABASE_PROVIDER_PROFILE));
    await client.query("COMMIT");
    console.log(JSON.stringify({instance, project:ref, ...result, catalogResult:"PASS", administrativeInventoryReview:"required"}));
  } finally { await client.end(); }
}
if (require.main === module) void main().catch((error: unknown) => {
  const code = error instanceof Error && /^(?:V22_|managed_|initialization_)[\w]+$/.test(error.message) ? error.message : "V22_PREFLIGHT_FAILED";
  console.error(JSON.stringify({result:"BLOCKED",code})); process.exitCode=1;
});
