-- Additive private extension. Run only on a verified target with Saved Conversations disabled.
-- Required psql variables: target_db, instance_binding, migration_role, runtime_role.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout='4s';
SET LOCAL statement_timeout='25s';
SELECT set_config('ai_help.saved_database', :'target_db', true),
       set_config('ai_help.saved_binding', :'instance_binding', true),
       set_config('ai_help.saved_migration', :'migration_role', true),
       set_config('ai_help.saved_runtime', :'runtime_role', true);

DO $guard$
DECLARE
  migration oid := to_regrole(current_setting('ai_help.saved_migration'));
  runtime oid := to_regrole(current_setting('ai_help.saved_runtime'));
BEGIN
  IF current_database() <> current_setting('ai_help.saved_database')
    OR to_regclass('ai_help.saved_conversations') IS NOT NULL
    OR (SELECT version FROM ai_help.schema_revision) IS DISTINCT FROM 1
    OR (SELECT origin FROM public.schema_initialization) IS DISTINCT FROM 'LEGACY'
    OR (SELECT array_agg(version ORDER BY version) FROM public.schema_migrations)
       IS DISTINCT FROM ARRAY(SELECT generate_series(1,24))
    OR (SELECT instance_binding FROM ai_help.control WHERE singleton)
       IS DISTINCT FROM current_setting('ai_help.saved_binding')
    OR (SELECT runtime_role FROM ai_help.control WHERE singleton)
       IS DISTINCT FROM current_setting('ai_help.saved_runtime')::name THEN
    RAISE EXCEPTION 'AI saved migration target mismatch';
  END IF;
  IF migration IS NULL OR runtime IS NULL OR migration=runtime OR NOT pg_has_role(current_user,migration,'SET')
    OR (SELECT nspowner FROM pg_namespace WHERE nspname='ai_help') IS DISTINCT FROM migration
    OR pg_has_role(runtime,migration,'MEMBER')
    OR EXISTS (SELECT FROM pg_roles WHERE oid IN (migration,runtime)
      AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
    OR EXISTS (SELECT FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role','pg_read_all_data','pg_write_all_data')
      AND (pg_has_role(oid,runtime,'MEMBER') OR pg_has_role(oid,migration,'MEMBER') OR pg_has_role(runtime,oid,'MEMBER'))) THEN
    RAISE EXCEPTION 'AI saved migration role mismatch';
  END IF;
END
$guard$;

SET LOCAL ROLE :"migration_role";
CREATE TABLE ai_help.saved_conversations (
  owner_id uuid NOT NULL,
  id uuid NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision>0),
  title text CHECK (title ~ '^(Analiză|Priorități|Urmărire|Conversație)( [1-9][0-9]{0,2})?$'),
  capsules jsonb CHECK (capsules IS NULL OR CASE WHEN jsonb_typeof(capsules)='array' THEN
    jsonb_array_length(capsules) BETWEEN 1 AND 12 AND octet_length(capsules::text) <= 75100
    AND NOT jsonb_path_exists(capsules,'$[*] ? (@.type() != "string")') ELSE false END),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  expires_at timestamptz NOT NULL DEFAULT statement_timestamp()+interval '90 days',
  deleted_at timestamptz,
  PRIMARY KEY(owner_id,id),
  CHECK ((deleted_at IS NULL AND title IS NOT NULL AND capsules IS NOT NULL)
      OR (deleted_at IS NOT NULL AND title IS NULL AND capsules IS NULL))
);
COMMENT ON TABLE ai_help.saved_conversations IS 'ai-help-saved-v1';
CREATE INDEX saved_conversations_retention ON ai_help.saved_conversations(expires_at);
ALTER TABLE ai_help.saved_conversations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ai_help.saved_conversations FROM PUBLIC;
CREATE POLICY saved_owner ON ai_help.saved_conversations TO :"runtime_role"
  USING (owner_id::text=current_setting('ai_help.saved_owner',true))
  WITH CHECK (owner_id::text=current_setting('ai_help.saved_owner',true));

DO $acl$
BEGIN
  IF EXISTS (SELECT FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) g
      WHERE c.oid='ai_help.saved_conversations'::regclass AND g.grantee <> c.relowner)
    OR EXISTS (SELECT FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')
      AND (has_table_privilege(oid,'ai_help.saved_conversations','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        OR has_any_column_privilege(oid,'ai_help.saved_conversations','SELECT,INSERT,UPDATE,REFERENCES'))) THEN
    RAISE EXCEPTION 'Unexpected grants on saved conversations';
  END IF;
END
$acl$;

GRANT SELECT, INSERT ON ai_help.saved_conversations TO :"runtime_role";
GRANT UPDATE (title,capsules,revision,updated_at,expires_at,deleted_at) ON ai_help.saved_conversations TO :"runtime_role";
COMMIT;
