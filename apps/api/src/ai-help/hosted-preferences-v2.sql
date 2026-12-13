-- Additive private AI v2 extension. Install only on a verified target before enabling personalization.
-- Required psql variables: target_db, instance_binding, migration_role, runtime_role.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout='4s';
SET LOCAL statement_timeout='25s';
SELECT set_config('ai_help.preferences_database', :'target_db', true),
       set_config('ai_help.preferences_binding', :'instance_binding', true),
       set_config('ai_help.preferences_migration', :'migration_role', true),
       set_config('ai_help.preferences_runtime', :'runtime_role', true);

DO $guard$
DECLARE
  migration oid := to_regrole(current_setting('ai_help.preferences_migration'));
  runtime oid := to_regrole(current_setting('ai_help.preferences_runtime'));
BEGIN
  IF current_database() <> current_setting('ai_help.preferences_database')
    OR to_regclass('ai_help.assistant_preferences') IS NOT NULL
    OR to_regclass('ai_help.schema_revision') IS NULL OR to_regclass('ai_help.control') IS NULL
    OR (SELECT version FROM ai_help.schema_revision) IS DISTINCT FROM 1
    OR (SELECT origin FROM public.schema_initialization) IS DISTINCT FROM 'LEGACY'
    OR (SELECT array_agg(version ORDER BY version) FROM public.schema_migrations)
       IS DISTINCT FROM ARRAY(SELECT generate_series(1,24))
    OR (SELECT instance_binding FROM ai_help.control WHERE singleton)
       IS DISTINCT FROM current_setting('ai_help.preferences_binding')
    OR (SELECT runtime_role FROM ai_help.control WHERE singleton)
       IS DISTINCT FROM current_setting('ai_help.preferences_runtime')::name THEN
    RAISE EXCEPTION 'AI preferences migration target mismatch';
  END IF;
  IF migration IS NULL OR runtime IS NULL OR migration=runtime OR NOT pg_has_role(current_user,migration,'SET')
    OR (SELECT nspowner FROM pg_namespace WHERE nspname='ai_help') IS DISTINCT FROM migration
    OR pg_has_role(runtime,migration,'MEMBER')
    OR EXISTS (SELECT FROM pg_roles WHERE oid IN (migration,runtime)
      AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
    OR EXISTS (SELECT FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role','pg_read_all_data','pg_write_all_data')
      AND (pg_has_role(oid,runtime,'MEMBER') OR pg_has_role(oid,migration,'MEMBER') OR pg_has_role(runtime,oid,'MEMBER'))) THEN
    RAISE EXCEPTION 'AI preferences migration role mismatch';
  END IF;
END
$guard$;

SET LOCAL ROLE :"migration_role";

CREATE TABLE ai_help.assistant_preferences (
  owner_id uuid PRIMARY KEY,
  detail text NOT NULL CHECK (detail IN ('short','balanced','detailed')),
  style text NOT NULL CHECK (style IN ('conversational','structured','managerial')),
  practical_recommendations boolean NOT NULL,
  adapted_suggestions boolean NOT NULL
);
COMMENT ON TABLE ai_help.assistant_preferences IS 'ai-help-preferences-v2';
ALTER TABLE ai_help.assistant_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_help.assistant_preferences FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ai_help.assistant_preferences FROM PUBLIC;
CREATE POLICY preferences_owner ON ai_help.assistant_preferences TO :"runtime_role"
  USING (owner_id::text=current_setting('ai_help.preferences_owner',true))
  WITH CHECK (owner_id::text=current_setting('ai_help.preferences_owner',true));

DO $acl$
BEGIN
  IF EXISTS (SELECT FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) g
      WHERE c.oid='ai_help.assistant_preferences'::regclass AND g.grantee <> c.relowner)
    OR EXISTS (SELECT FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')
      AND (has_table_privilege(oid,'ai_help.assistant_preferences','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        OR has_any_column_privilege(oid,'ai_help.assistant_preferences','SELECT,INSERT,UPDATE,REFERENCES'))) THEN
    RAISE EXCEPTION 'Unexpected grants on assistant preferences';
  END IF;
END
$acl$;

GRANT SELECT, INSERT, DELETE ON ai_help.assistant_preferences TO :"runtime_role";
GRANT UPDATE (detail,style,practical_recommendations,adapted_suggestions) ON ai_help.assistant_preferences TO :"runtime_role";
COMMIT;
