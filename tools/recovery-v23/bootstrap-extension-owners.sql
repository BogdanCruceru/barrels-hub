BEGIN;
DO $isolation$
BEGIN
 IF current_database() NOT IN ('photo_source','photo_synthetic','photo_before','photo_after')
 OR current_setting('bh_recovery.isolated',true) IS DISTINCT FROM 'on'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
 OR current_setting('cron.launch_active_jobs',true) IS DISTINCT FROM 'off'
 OR current_setting('max_worker_processes') <> '0' THEN
   RAISE EXCEPTION 'ISOLATED_RESTORE_DATABASE_REQUIRED';
 END IF;
END
$isolation$;
SET LOCAL search_path TO pg_catalog;
CREATE SCHEMA extensions AUTHORIZATION postgres;
CREATE SCHEMA vault AUTHORIZATION supabase_admin;
DO $native$ BEGIN IF current_setting('session_preload_libraries') <> '' THEN RAISE EXCEPTION 'NATIVE_BOOTSTRAP_CONNECTION_REQUIRED'; END IF; END $native$;
SET LOCAL ROLE postgres;
CREATE EXTENSION pgcrypto WITH SCHEMA extensions VERSION '1.3';
CREATE EXTENSION "uuid-ossp" WITH SCHEMA extensions VERSION '1.1';
RESET ROLE;
CREATE ROLE rt_restore_pgstat_20261129 NOLOGIN SUPERUSER;
SET LOCAL ROLE rt_restore_pgstat_20261129;
CREATE EXTENSION pg_stat_statements WITH SCHEMA extensions VERSION '1.11';
RESET ROLE;
ALTER FUNCTION extensions.pg_stat_statements_info() OWNER TO supabase_admin;
ALTER FUNCTION extensions.pg_stat_statements(boolean) OWNER TO supabase_admin;
ALTER FUNCTION extensions.pg_stat_statements_reset(oid,oid,bigint,boolean) OWNER TO supabase_admin;
ALTER VIEW extensions.pg_stat_statements OWNER TO supabase_admin;
ALTER VIEW extensions.pg_stat_statements_info OWNER TO supabase_admin;
DO $owner_scope$
DECLARE stage_oid oid := 'rt_restore_pgstat_20261129'::regrole;
BEGIN
 IF (SELECT count(*) FROM pg_shdepend s WHERE s.refclassid='pg_authid'::regclass AND s.refobjid=stage_oid AND s.deptype='o') <> 1
 OR NOT EXISTS (
 SELECT FROM pg_shdepend s JOIN pg_extension e ON s.classid='pg_extension'::regclass AND s.objid=e.oid
 WHERE s.refclassid='pg_authid'::regclass AND s.refobjid=stage_oid AND s.deptype='o'
 AND e.extname='pg_stat_statements' AND s.dbid=(SELECT oid FROM pg_database WHERE datname=current_database())
 ) THEN RAISE EXCEPTION 'STAGING_ROLE_OWNERSHIP_SCOPE'; END IF;
END
$owner_scope$;
REASSIGN OWNED BY rt_restore_pgstat_20261129 TO postgres;
DROP ROLE rt_restore_pgstat_20261129;
CREATE EXTENSION supabase_vault WITH SCHEMA vault VERSION '0.3.1';
DO $check$
BEGIN
 IF (SELECT count(*) FROM pg_extension) <> 5 OR EXISTS (
   SELECT v.name,v.version,v.schema_name,v.owner_name
   FROM (VALUES ('pg_stat_statements','1.11','extensions','postgres'),
     ('pgcrypto','1.3','extensions','postgres'), ('uuid-ossp','1.1','extensions','postgres'),
     ('plpgsql','1.0','pg_catalog','supabase_admin'), ('supabase_vault','0.3.1','vault','supabase_admin'))
       AS v(name,version,schema_name,owner_name)
   EXCEPT SELECT e.extname::text,e.extversion,n.nspname::text,pg_get_userbyid(e.extowner)::text
     FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace
 ) THEN RAISE EXCEPTION 'EXTENSION_OWNER_PRECHECK_FAILED'; END IF;
END
$check$;
COMMIT;
