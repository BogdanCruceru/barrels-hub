-- Apply with the authorized psql migration session. Objects are owned by the separate migration role.
-- Required variables: target_db, instance_binding, migration_role, runtime_role, operator_role.
\set ON_ERROR_STOP on
BEGIN;
SELECT set_config('ai_help.migration_database', :'target_db', true),
       set_config('ai_help.migration_owner', :'migration_role', true),
       set_config('ai_help.migration_runtime', :'runtime_role', true),
       set_config('ai_help.migration_operator', :'operator_role', true);

DO $migration$
DECLARE
  owner_role oid := to_regrole(current_setting('ai_help.migration_owner'));
  runtime oid := to_regrole(current_setting('ai_help.migration_runtime'));
  operator oid := to_regrole(current_setting('ai_help.migration_operator'));
BEGIN
  IF current_database() <> current_setting('ai_help.migration_database')
    OR to_regnamespace('ai_help') IS NOT NULL
    OR to_regclass('public.schema_migrations') IS NULL
    OR to_regclass('public.schema_initialization') IS NULL THEN
    RAISE EXCEPTION 'AI ledger target is not an unmigrated verified application database';
  END IF;
  IF (SELECT array_agg(version ORDER BY version) FROM public.schema_migrations)
      IS DISTINCT FROM ARRAY(SELECT generate_series(1,24))
    OR (SELECT origin FROM public.schema_initialization) IS DISTINCT FROM 'LEGACY' THEN
    RAISE EXCEPTION 'AI ledger v1 requires LEGACY v24';
  END IF;
  IF owner_role IS NULL OR runtime IS NULL OR operator IS NULL OR runtime = operator
    OR owner_role IN (runtime,operator) OR NOT pg_has_role(current_user,owner_role,'SET')
    OR NOT has_database_privilege(owner_role,current_database(),'CREATE')
    OR pg_has_role(runtime, owner_role, 'MEMBER') OR pg_has_role(runtime, operator, 'MEMBER')
    OR pg_has_role(operator, runtime, 'MEMBER') OR pg_has_role(operator, owner_role, 'MEMBER')
    OR EXISTS (SELECT 1 FROM pg_roles WHERE oid IN (owner_role,runtime,operator)
      AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
    OR EXISTS (
      SELECT 1 FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role','pg_read_all_data','pg_write_all_data')
        AND (pg_has_role(oid,runtime,'MEMBER') OR pg_has_role(oid,operator,'MEMBER')
          OR pg_has_role(runtime,oid,'MEMBER') OR pg_has_role(operator,oid,'MEMBER'))
    ) THEN
    RAISE EXCEPTION 'Distinct non-browser runtime and operator roles are required';
  END IF;
END
$migration$;

SET LOCAL ROLE :"migration_role";
CREATE SCHEMA ai_help AUTHORIZATION CURRENT_USER;
REVOKE ALL ON SCHEMA ai_help FROM PUBLIC;

CREATE TABLE ai_help.schema_revision (
  version integer PRIMARY KEY CHECK (version = 1)
);
INSERT INTO ai_help.schema_revision VALUES (1);

CREATE TABLE ai_help.control (
  singleton boolean PRIMARY KEY CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false,
  model text NOT NULL CHECK (model = 'gpt-6.2-sol'),
  reasoning text NOT NULL CHECK (reasoning = 'high'),
  runtime_role name NOT NULL,
  instance_binding text NOT NULL CHECK (instance_binding ~ '^[a-z0-9_-]{20,96}$'),
  cap_nanos bigint NOT NULL CHECK (cap_nanos = 5000000000)
);
INSERT INTO ai_help.control (singleton,model,reasoning,runtime_role,instance_binding,cap_nanos)
VALUES (true,'gpt-6.2-sol','high',:'runtime_role',:'instance_binding',5000000000);

-- Historical layout is available for compatibility and combined cap accounting.
-- Hosted runtime writes only phase3_attempts.
CREATE TABLE ai_help.attempts (
  request_id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  finished_at timestamptz,
  state text NOT NULL CHECK (state IN ('counting','running','unknown','settled')),
  model text NOT NULL,
  reasoning text NOT NULL,
  reserved_nanos bigint NOT NULL CHECK (reserved_nanos > 0),
  charged_nanos bigint CHECK (charged_nanos BETWEEN 0 AND reserved_nanos),
  counted_input integer CHECK (counted_input >= 0),
  input_tokens integer CHECK (input_tokens >= 0),
  output_tokens integer CHECK (output_tokens >= 0),
  reasoning_tokens integer CHECK (reasoning_tokens BETWEEN 0 AND output_tokens),
  response_nanos bigint CHECK (response_nanos >= 0),
  provider_http smallint CHECK (provider_http BETWEEN 100 AND 599),
  provider_model text,
  count_duration_ms integer CHECK (count_duration_ms >= 0),
  generation_duration_ms integer CHECK (generation_duration_ms >= 0),
  request_reference text,
  duration_ms integer CHECK (duration_ms >= 0),
  outcome text,
  CHECK ((state = 'settled') = (charged_nanos IS NOT NULL))
);
CREATE TABLE ai_help.phase3_attempts (
  LIKE ai_help.attempts INCLUDING DEFAULTS INCLUDING CONSTRAINTS INCLUDING INDEXES,
  steps jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(steps) = 'array' AND jsonb_array_length(steps) <= 4)
);
CREATE UNIQUE INDEX ai_help_phase3_in_flight ON ai_help.phase3_attempts(user_id)
  WHERE state IN ('counting','running','unknown');
CREATE INDEX ai_help_phase3_started ON ai_help.phase3_attempts(started_at);
CREATE INDEX ai_help_phase3_user_started ON ai_help.phase3_attempts(user_id,started_at);

CREATE TABLE ai_help.reconciliation (
  request_id uuid NOT NULL REFERENCES ai_help.phase3_attempts(request_id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  operator name NOT NULL DEFAULT session_user,
  evidence_kind text NOT NULL CHECK (evidence_kind IN ('not_sent','provider_reconciled')),
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^(req_|audit_)[A-Za-z0-9_-]{8,100}$'),
  charged_nanos bigint NOT NULL CHECK (charged_nanos >= 0),
  PRIMARY KEY(request_id)
);

REVOKE ALL ON ALL TABLES IN SCHEMA ai_help FROM PUBLIC;
ALTER TABLE ai_help.attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_help.phase3_attempts ENABLE ROW LEVEL SECURITY;
CREATE POLICY ai_help_phase2_read ON ai_help.attempts FOR SELECT TO :"runtime_role" USING (true);
CREATE POLICY ai_help_phase3_read ON ai_help.phase3_attempts FOR SELECT TO :"runtime_role", :"operator_role" USING (true);
CREATE POLICY ai_help_phase3_insert ON ai_help.phase3_attempts FOR INSERT TO :"runtime_role"
  WITH CHECK (state = 'counting' AND model = 'gpt-6.2-sol' AND reasoning = 'high');
CREATE POLICY ai_help_phase3_update ON ai_help.phase3_attempts FOR UPDATE TO :"runtime_role"
  USING (state IN ('counting','running')) WITH CHECK (state IN ('counting','running','unknown','settled'));

-- Runtime serializes with the operator switch without any UPDATE privilege on control.
CREATE FUNCTION ai_help.lock_control() RETURNS SETOF ai_help.control LANGUAGE sql
  SECURITY DEFINER SET search_path = pg_catalog
AS $sql$ SELECT * FROM ai_help.control WHERE singleton FOR UPDATE $sql$;

CREATE FUNCTION ai_help.reconcile_attempt(p_request uuid, p_kind text, p_reference text, p_charge bigint DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $reconcile$
DECLARE
  attempt ai_help.phase3_attempts%ROWTYPE;
  known bigint;
  possibly_sent boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM ai_help.control WHERE singleton AND NOT enabled FOR UPDATE) THEN
    RAISE EXCEPTION 'Stop AI before reconciliation';
  END IF;
  SELECT * INTO STRICT attempt FROM ai_help.phase3_attempts WHERE request_id = p_request FOR UPDATE;
  IF attempt.state NOT IN ('counting','running','unknown') THEN
    RAISE EXCEPTION 'Attempt is already reconciled';
  END IF;
  SELECT coalesce(sum((step->>'nanos')::bigint) FILTER (WHERE step ? 'finished'),0),
    coalesce(bool_or(step ? 'started' AND NOT (step ? 'finished')),false)
    INTO known,possibly_sent FROM jsonb_array_elements(attempt.steps) AS step;
  IF p_kind = 'not_sent' AND p_reference ~ '^audit_[A-Za-z0-9_-]{8,100}$' AND p_charge IS NULL
    AND NOT possibly_sent AND attempt.state <> 'unknown' THEN
    p_charge := known;
  ELSIF p_kind = 'provider_reconciled' AND p_reference ~ '^(req_|audit_)[A-Za-z0-9_-]{8,100}$'
    AND p_charge BETWEEN known AND attempt.reserved_nanos THEN
    NULL; -- The operator verifies the provider evidence before calling this function.
  ELSE
    RAISE EXCEPTION 'Insufficient evidence for this dispatch state';
  END IF;
  INSERT INTO ai_help.reconciliation(request_id,evidence_kind,evidence_ref,charged_nanos)
  VALUES (p_request,p_kind,p_reference,p_charge);
  UPDATE ai_help.phase3_attempts SET state='settled',outcome='operator_reconciled',
    charged_nanos=p_charge,finished_at=clock_timestamp() WHERE request_id=p_request;
  RETURN p_charge;
END
$reconcile$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA ai_help FROM PUBLIC;
DO $default_acl$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_namespace n CROSS JOIN LATERAL aclexplode(n.nspacl) a
      WHERE n.nspname = 'ai_help' AND a.grantee <> n.nspowner
    UNION ALL
    SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
      WHERE c.relnamespace = 'ai_help'::regnamespace AND a.grantee <> c.relowner
    UNION ALL
    SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a
      WHERE p.pronamespace = 'ai_help'::regnamespace AND a.grantee <> p.proowner
  ) THEN
    RAISE EXCEPTION 'The migration role has unexpected default grants';
  END IF;
END
$default_acl$;
GRANT USAGE ON SCHEMA ai_help TO :"runtime_role", :"operator_role";
GRANT SELECT ON ai_help.control, ai_help.schema_revision, ai_help.attempts, ai_help.phase3_attempts TO :"runtime_role";
GRANT INSERT (request_id,user_id,model,reasoning,state,reserved_nanos) ON ai_help.phase3_attempts TO :"runtime_role";
GRANT UPDATE (state,finished_at,charged_nanos,counted_input,input_tokens,output_tokens,reasoning_tokens,response_nanos,
  provider_http,provider_model,count_duration_ms,generation_duration_ms,request_reference,duration_ms,outcome,steps)
  ON ai_help.phase3_attempts TO :"runtime_role";
GRANT EXECUTE ON FUNCTION ai_help.lock_control() TO :"runtime_role";
GRANT SELECT ON ai_help.control, ai_help.phase3_attempts, ai_help.reconciliation TO :"operator_role";
GRANT UPDATE (enabled) ON ai_help.control TO :"operator_role";
GRANT EXECUTE ON FUNCTION ai_help.reconcile_attempt(uuid,text,text,bigint) TO :"operator_role";
COMMIT;
