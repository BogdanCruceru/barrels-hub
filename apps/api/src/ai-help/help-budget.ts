import type { DatabaseTransaction } from "../database/database.service";
import {
  countAllowance, helpDayBudget, helpMonthBudget, helpReservation, helpUserDayLimit, localPhaseTwoBudget,
  type HelpModelProfile, type HelpUsage,
} from "./help-provider";

import {
  operationalCountAllowance, operationalReservation, operationalSteps, phaseThreeBudget, phaseThreeDayBudget, phaseThreeMonthBudget,
  type OperationalStep,
} from "./operational-limits";

type HelpBudgetDatabase = DatabaseTransaction & {
  transaction<T>(work: (transaction: DatabaseTransaction) => Promise<T>): Promise<T>;
};
type ReserveResult = "reserved" | "disabled" | "duplicate" | "busy" | "budget";
export interface OperationalStepEvidence {
  narrativeValidation?: import("./operational-presentation").NarrativeValidation;
  http: number;
  elapsedMs: number;
  requestReference?: string;
  countedInput?: number;
  uncertain?: boolean;
  providerModel?: string;
  usage?: HelpUsage;
}

type Settlement = {
  outcome: string;
  count: number | null;
  usage?: HelpUsage;
  requestReference?: string;
  providerHttp?: number;
  providerModel?: string;
  countDurationMs?: number;
  generationDurationMs?: number;
  durationMs: number;
};

const matchingControl = `SELECT current_setting('bh103.ai_help_phase2_cap_nanos', true) AS cap_nanos
  FROM ai_help.control WHERE singleton AND enabled AND model = $1 AND reasoning = $2
  AND current_setting('bh103.disposable_cluster', true) = 'on'`;

async function phaseTwoCap(database: DatabaseTransaction, profile: HelpModelProfile, lock = false): Promise<number | null> {
  const { rows } = await database.query<{ cap_nanos: string | null }>(
    lock ? matchingControl + " FOR UPDATE" : matchingControl, [profile.model, profile.effort],
  );
  const setting = rows[0]?.cap_nanos;
  if (setting === undefined) return null;
  const expected = process.env.AI_HELP_EXPECTED_PHASE2_CAP_NANOS;
  if (expected !== undefined && setting !== expected) return null;
  if (setting === null) return localPhaseTwoBudget;
  const cap = Number(setting);
  return /^[0-9]{1,10}$/.test(setting) && cap <= localPhaseTwoBudget ? cap : null;
}

const historyLedger = "ai_help.attempts";
const phaseThreeLedger = "ai_help.phase3_attempts";
const phaseThreeControl = matchingControl.replace("bh103.ai_help_phase2_cap_nanos", "bh103.ai_help_phase3_cap_nanos");

export class HelpBudget {
  constructor(private readonly database: HelpBudgetDatabase, readonly phase: 2 | 3 = 2) {}

  private get ledger() { return this.phase === 3 ? phaseThreeLedger : historyLedger; }

  private async cap(database: DatabaseTransaction, profile: HelpModelProfile, lock = false): Promise<number | null> {
    if (this.phase === 2) return phaseTwoCap(database, profile, lock);
    const control = phaseThreeControl + " AND current_database() = 'barrels_ai_help_devtest'";
    const { rows } = await database.query<{ cap_nanos: string | null }>(
      lock ? control + " FOR UPDATE" : control, [profile.model, profile.effort],
    );
    const expected = String(phaseThreeBudget);
    return rows[0]?.cap_nanos === expected && process.env.AI_HELP_EXPECTED_PHASE3_CAP_NANOS === expected
      ? phaseThreeBudget : null;
  }

  private async withinCap(database: DatabaseTransaction, cap: number): Promise<boolean> {
    const { rows } = await database.query<{ within_cap: boolean }>(
      `SELECT coalesce(sum(coalesce(charged_nanos, reserved_nanos)), 0) <= $1::bigint AS within_cap FROM ${this.ledger}`, [cap],
    );
    return rows[0]?.within_cap === true;
  }

  async enabled(profile: HelpModelProfile): Promise<boolean> {
    const cap = await this.cap(this.database, profile);
    return cap !== null && await this.withinCap(this.database, cap);
  }

  reserve(userId: string, requestId: string, profile: HelpModelProfile, operational = false): Promise<ReserveResult> {
    if (operational && this.phase !== 3) return Promise.resolve("disabled");
    const reservation = operational ? operationalReservation : helpReservation;
    return this.database.transaction(async tx => {
      // A shared control lock serializes quota reservations and the independent dispatch stop.
      const cap = await this.cap(tx, profile, true);
      if (cap === null) return "disabled";
      const columns = 'request_id, user_id, started_at, state, charged_nanos, reserved_nanos';
      const all = this.phase === 3
        ? `(SELECT ${columns}, false AS current_phase FROM ${historyLedger}
            UNION ALL SELECT ${columns}, true AS current_phase FROM ${phaseThreeLedger}) AS ledger`
        : `(SELECT ${columns}, true AS current_phase FROM ${historyLedger}) AS ledger`;
      if ((await tx.query(`SELECT 1 FROM ${all} WHERE request_id = $1`, [requestId])).rows.length) return "duplicate";
      const { rows } = await tx.query<{
        active: string; user_today: string; day_nanos: string; month_nanos: string; total_nanos: string;
      }>(`WITH clock AS (
        SELECT date_trunc('day', clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS day,
               date_trunc('month', clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS month
      ) SELECT
        count(*) FILTER (WHERE user_id = $1 AND state IN ('counting', 'running', 'unknown')) AS active,
        count(*) FILTER (WHERE user_id = $1 AND started_at >= day) AS user_today,
        coalesce(sum(coalesce(charged_nanos, reserved_nanos)) FILTER (WHERE started_at >= day), 0) AS day_nanos,
        coalesce(sum(coalesce(charged_nanos, reserved_nanos)) FILTER (WHERE started_at >= month), 0) AS month_nanos,
        coalesce(sum(coalesce(charged_nanos, reserved_nanos)) FILTER (WHERE current_phase), 0) AS total_nanos
      FROM ${all} CROSS JOIN clock`, [userId]);
      const tally = rows[0];
      if (!tally) throw new Error("AI help budget query returned no totals");
      if (Number(tally.active) > 0) return "busy";
      if (Number(tally.total_nanos) + reservation > cap) {
        // Leave another user's funded request in place.
        await tx.query(`UPDATE ai_help.control SET enabled = false WHERE singleton AND NOT EXISTS (
          SELECT 1 FROM ${all} WHERE state IN ('counting', 'running')
        )`);
        return "budget";
      }
      const dayCap = this.phase === 3 ? phaseThreeDayBudget : helpDayBudget;
      const monthCap = this.phase === 3 ? phaseThreeMonthBudget : helpMonthBudget;
      if (Number(tally.user_today) >= helpUserDayLimit || Number(tally.day_nanos) + reservation > dayCap ||
          Number(tally.month_nanos) + reservation > monthCap) return "budget";
      await tx.query(`INSERT INTO ${this.ledger} (request_id, user_id, model, reasoning, state, reserved_nanos)
        VALUES ($1, $2, $3, $4, 'counting', $5)`, [requestId, userId, profile.model, profile.effort, reservation]);
      return "reserved";
    });
  }

  claimGeneration(requestId: string, profile: HelpModelProfile, count: number): Promise<boolean> {
    return this.database.transaction(async tx => {
      const cap = await this.cap(tx, profile, true);
      if (cap === null || !await this.withinCap(tx, cap)) return false;
      const result = await tx.query(`UPDATE ${this.ledger} SET state = 'running', counted_input = $2
        WHERE request_id = $1 AND state = 'counting'`, [requestId, count]);
      return result.rowCount === 1;
    });
  }

  claimOperationalStep(requestId: string, profile: HelpModelProfile, step: OperationalStep): Promise<boolean> {
    if (this.phase !== 3) return Promise.resolve(false);
    const index = operationalSteps.indexOf(step);
    return this.database.transaction(async tx => {
      const cap = await this.cap(tx, profile, true);
      if (cap === null || !await this.withinCap(tx, cap)) return false;
      const result = await tx.query(`UPDATE ai_help.phase3_attempts SET state = 'running',
          steps = steps || jsonb_build_array(jsonb_build_object('step', $2::text, 'started', clock_timestamp()))
        WHERE request_id = $1 AND state IN ('counting', 'running') AND reserved_nanos = $4
          AND jsonb_array_length(steps) = $3::int
          AND ($3::int = 0 OR steps -> ($3::int - 1) ->> 'http' = '200')`,
      [requestId, step, index, operationalReservation]);
      return result.rowCount === 1;
    });
  }

  async recordOperationalStep(requestId: string, step: OperationalStep, evidence: OperationalStepEvidence): Promise<void> {
    const index = operationalSteps.indexOf(step);
    const cost = evidence.usage?.estimatedNanos ?? operationalCountAllowance(evidence.countedInput ?? 0);
    const update = {
      ...(evidence.uncertain ? { observed: new Date().toISOString() } : { finished: new Date().toISOString() }),
      http: evidence.http, durationMs: evidence.elapsedMs, model: evidence.providerModel, narrativeValidation: evidence.narrativeValidation,
      requestReference: evidence.requestReference, countedInput: evidence.countedInput,
      input: evidence.usage?.input, output: evidence.usage?.output, reasoning: evidence.usage?.reasoning,
      responseNanos: evidence.usage?.estimatedNanos, nanos: cost,
    };
    const result = await this.database.query(`UPDATE ai_help.phase3_attempts SET
        steps = jsonb_set(steps, ARRAY[$2::text], (steps -> $2::int) || $3::jsonb)
      WHERE request_id = $1 AND state = 'running' AND steps -> $2::int ->> 'step' = $4
        AND NOT ((steps -> $2::int) ?| ARRAY['finished', 'observed'])`, [requestId, index, JSON.stringify(update), step]);
    if (result.rowCount !== 1) throw new Error("AI operational step could not be reconciled");
  }

  async settleOperational(requestId: string, outcome: string, durationMs: number, uncertain = false): Promise<void> {
    const result = await this.database.query(`WITH totals AS (
      SELECT a.request_id,
        COALESCE(sum((s->>'nanos')::bigint), 0) AS charged,
        sum((s->>'countedInput')::int) AS counted_input, sum((s->>'input')::int) AS input,
        sum((s->>'output')::int) AS output, sum((s->>'reasoning')::int) AS reasoning,
        sum((s->>'responseNanos')::bigint) AS response_nanos,
        bool_or(s IS NOT NULL AND NOT (s ? 'finished')) AS pending
      FROM ai_help.phase3_attempts a LEFT JOIN LATERAL jsonb_array_elements(a.steps) as s ON true
      WHERE a.request_id = $1 GROUP BY a.request_id
    ) UPDATE ai_help.phase3_attempts a SET
        state = CASE WHEN $4 OR totals.pending OR totals.charged > a.reserved_nanos THEN 'unknown' ELSE 'settled' END,
        charged_nanos = CASE WHEN $4 OR totals.pending OR totals.charged > a.reserved_nanos THEN NULL ELSE totals.charged END,
        counted_input = totals.counted_input, input_tokens = totals.input, output_tokens = totals.output,
        reasoning_tokens = totals.reasoning, response_nanos = totals.response_nanos,
        outcome = $2, duration_ms = $3, finished_at = clock_timestamp()
      FROM totals WHERE a.request_id = totals.request_id AND a.state IN ('counting', 'running')
      RETURNING a.state`, [requestId, outcome, durationMs, uncertain]);
    if (result.rowCount !== 1) throw new Error("AI operational reservation could not be settled");
  }

  async settle(requestId: string, evidence: Settlement, unknown = false): Promise<void> {
    const { count, usage, requestReference, durationMs, outcome } = evidence;
    const nanos = (count === null ? 0 : countAllowance(count)) + (usage?.estimatedNanos ?? 0);
    if (!unknown && nanos > helpReservation) throw new Error("AI help settlement exceeded its reservation");
    // Unknown outcomes keep the entire reservation and occupied slot. No result text goes to PostgreSQL.
    await this.database.query(`UPDATE ${this.ledger} SET state = $2, outcome = $3,
      finished_at = clock_timestamp(), charged_nanos = $4, counted_input = coalesce($5, counted_input),
      input_tokens = $6, output_tokens = $7, reasoning_tokens = $8, response_nanos = $9,
      request_reference = $10, duration_ms = $11, provider_http = $12, provider_model = $13,
      count_duration_ms = $14, generation_duration_ms = $15
      WHERE request_id = $1 AND state IN ('counting', 'running')`, [
      requestId, unknown ? "unknown" : "settled", outcome, unknown ? null : nanos, count,
      usage?.input ?? null, usage?.output ?? null, usage?.reasoning ?? null, usage?.estimatedNanos ?? null,
      requestReference ?? null, durationMs, evidence.providerHttp ?? null, evidence.providerModel ?? null,
      evidence.countDurationMs ?? null, evidence.generationDurationMs ?? null,
    ]);
  }
}
