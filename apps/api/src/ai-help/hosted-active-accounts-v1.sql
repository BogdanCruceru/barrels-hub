-- Development/Test-only access change. Apply on the verified primary with AI OFF.
-- Required variables: target_db, instance_binding, migration_role, runtime_role.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '4s';
SET LOCAL statement_timeout = '25s';
SELECT set_config('ai_help.active_users_database', :'target_db', true),
       set_config('ai_help.active_users_binding', :'instance_binding', true),
       set_config('ai_help.active_users_runtime', :'runtime_role', true);

SET LOCAL ROLE :"migration_role";
LOCK TABLE ai_help.control IN ACCESS EXCLUSIVE MODE;

DO $guard$
BEGIN
  IF current_database() <> current_setting('ai_help.active_users_database') OR pg_is_in_recovery()
     OR (SELECT version FROM ai_help.schema_revision) <> 1
     OR NOT EXISTS (SELECT 1 FROM ai_help.control WHERE singleton AND NOT enabled
       AND instance_binding = current_setting('ai_help.active_users_binding')
       AND runtime_role = current_setting('ai_help.active_users_runtime')::name
       AND cardinality(normal_user_ids) = 2
       AND jsonb_typeof(normal_context_versions) = 'object')
     OR NOT EXISTS (SELECT 1 FROM pg_policy
       WHERE polrelid = 'ai_help.phase3_attempts'::regclass
         AND polname = 'ai_help_normal_reservation' AND NOT polpermissive)
     OR EXISTS (SELECT 1 FROM ai_help.phase3_attempts WHERE state <> 'settled')
     OR EXISTS (SELECT 1 FROM ai_help.attempts WHERE state <> 'settled')
  THEN RAISE EXCEPTION 'Verified Development/Test AI OFF and reconciled ledger required';
  END IF;
END
$guard$;

ALTER TABLE ai_help.control ADD COLUMN normal_all_active boolean NOT NULL DEFAULT false
  CHECK (NOT normal_all_active OR (cardinality(normal_user_ids) = 0 AND normal_context_versions = '{}'::jsonb));

-- Clear only the retired admission configuration. Old binaries fail their two-account check.
UPDATE ai_help.control SET normal_user_ids = '{}', normal_context_versions = '{}', normal_all_active = true
WHERE singleton;

-- The canonical API authenticates active principals and owns the runtime connection.
ALTER POLICY ai_help_normal_reservation ON ai_help.phase3_attempts
  TO :"runtime_role"
  WITH CHECK (budget_scope = 'normal' AND EXISTS (
    SELECT 1 FROM ai_help.control c WHERE c.singleton AND c.enabled AND c.normal_all_active
  ));
COMMIT;
