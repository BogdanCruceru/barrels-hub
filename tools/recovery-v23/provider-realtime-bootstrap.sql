DO $$
BEGIN
  IF current_database() <> 'postgres'
  OR current_setting('bh_recovery.isolated', true) IS DISTINCT FROM 'on'
  OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
  OR current_setting('cron.launch_active_jobs', true) IS DISTINCT FROM 'off'
  OR current_setting('max_worker_processes') <> '0' THEN
    RAISE EXCEPTION 'ISOLATED_PROVIDER_CLUSTER_REQUIRED';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'supabase_realtime_admin') THEN
    CREATE ROLE supabase_realtime_admin;
    ALTER ROLE supabase_realtime_admin WITH NOSUPERUSER NOINHERIT NOCREATEROLE NOCREATEDB NOLOGIN NOREPLICATION NOBYPASSRLS;
    ALTER ROLE supabase_realtime_admin SET search_path TO 'public', 'extensions', 'realtime';
    GRANT anon TO supabase_realtime_admin WITH INHERIT FALSE GRANTED BY supabase_admin;
    GRANT authenticated TO supabase_realtime_admin WITH INHERIT FALSE GRANTED BY supabase_admin;
    GRANT service_role TO supabase_realtime_admin WITH INHERIT FALSE GRANTED BY supabase_admin;
    GRANT SET ON PARAMETER log_min_messages TO supabase_realtime_admin;
  END IF;
END $$;
