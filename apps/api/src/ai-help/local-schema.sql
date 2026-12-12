-- Apply only to the isolated Phase 2 laboratory. No startup DDL or application ledger change.
BEGIN;
CREATE SCHEMA IF NOT EXISTS ai_help;
REVOKE ALL ON SCHEMA ai_help FROM PUBLIC;

CREATE TABLE IF NOT EXISTS ai_help.control (
  singleton boolean PRIMARY KEY CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false,
  model text NOT NULL,
  reasoning text NOT NULL
);
INSERT INTO ai_help.control (singleton, enabled, model, reasoning)
VALUES (true, false, 'gpt-6.2-sol', 'high') ON CONFLICT (singleton) DO NOTHING;

CREATE TABLE IF NOT EXISTS ai_help.attempts (
  request_id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  finished_at timestamptz,
  state text NOT NULL CHECK (state IN ('counting', 'running', 'unknown', 'settled')),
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
CREATE INDEX IF NOT EXISTS ai_help_attempts_started ON ai_help.attempts (started_at);
CREATE INDEX IF NOT EXISTS ai_help_attempts_user ON ai_help.attempts (user_id, started_at);
CREATE UNIQUE INDEX IF NOT EXISTS ai_help_attempts_in_flight ON ai_help.attempts (user_id)
  WHERE state IN ('counting', 'running', 'unknown');
REVOKE ALL ON ALL TABLES IN SCHEMA ai_help FROM PUBLIC;
COMMIT;
