import type { DatabaseTransaction } from "../database/database.service";
import {
  countAllowance, helpDayBudget, helpMonthBudget, helpReservation, helpUserDayLimit, localPhaseTwoBudget,
  type HelpModelProfile, type HelpUsage,
} from "./help-provider";

type HelpBudgetDatabase = DatabaseTransaction & {
  transaction<T>(work: (transaction: DatabaseTransaction) => Promise<T>): Promise<T>;
};
type ReserveResult = "reserved" | "disabled" | "duplicate" | "busy" | "budget";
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

async function reservesWithinCap(database: DatabaseTransaction, cap: number): Promise<boolean> {
  const { rows } = await database.query<{ within_cap: boolean }>(
    "SELECT coalesce(sum(coalesce(charged_nanos, reserved_nanos)), 0) <= $1::bigint AS within_cap FROM ai_help.attempts",
    [cap],
  );
  return rows[0]?.within_cap === true;
}

export class HelpBudget {
  constructor(private readonly database: HelpBudgetDatabase) {}

  async enabled(profile: HelpModelProfile): Promise<boolean> {
    const cap = await phaseTwoCap(this.database, profile);
    return cap !== null && await reservesWithinCap(this.database, cap);
  }

  reserve(userId: string, requestId: string, profile: HelpModelProfile): Promise<ReserveResult> {
    return this.database.transaction(async tx => {
      // The control row serializes quota reservations across API replicas. Its update also disables dispatch.
      const cap = await phaseTwoCap(tx, profile, true);
      if (cap === null) return "disabled";
      if ((await tx.query("SELECT 1 FROM ai_help.attempts WHERE request_id = $1", [requestId])).rows.length) return "duplicate";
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
        coalesce(sum(coalesce(charged_nanos, reserved_nanos)), 0) AS total_nanos
      FROM ai_help.attempts CROSS JOIN clock`, [userId]);
      const tally = rows[0];
      if (!tally) throw new Error("AI help budget query returned no totals");
      if (Number(tally.active) > 0) return "busy";
      if (Number(tally.total_nanos) + helpReservation > cap) {
        // Another user's funded request may still be in flight. Leave its dispatch control in place.
        await tx.query(`UPDATE ai_help.control SET enabled = false WHERE singleton AND NOT EXISTS (
          SELECT 1 FROM ai_help.attempts WHERE state IN ('counting', 'running')
        )`);
        return "budget";
      }
      if (Number(tally.user_today) >= helpUserDayLimit || Number(tally.day_nanos) + helpReservation > helpDayBudget ||
          Number(tally.month_nanos) + helpReservation > helpMonthBudget) return "budget";
      await tx.query(`INSERT INTO ai_help.attempts (request_id, user_id, model, reasoning, state, reserved_nanos)
        VALUES ($1, $2, $3, $4, 'counting', $5)`, [requestId, userId, profile.model, profile.effort, helpReservation]);
      return "reserved";
    });
  }

  claimGeneration(requestId: string, profile: HelpModelProfile, count: number): Promise<boolean> {
    return this.database.transaction(async tx => {
      const cap = await phaseTwoCap(tx, profile, true);
      if (cap === null || !await reservesWithinCap(tx, cap)) return false;
      const result = await tx.query(`UPDATE ai_help.attempts SET state = 'running', counted_input = $2
        WHERE request_id = $1 AND state = 'counting'`, [requestId, count]);
      return result.rowCount === 1;
    });
  }

  async settle(requestId: string, evidence: Settlement, unknown = false): Promise<void> {
    const { count, usage, requestReference, durationMs, outcome } = evidence;
    const nanos = (count === null ? 0 : countAllowance(count)) + (usage?.estimatedNanos ?? 0);
    if (!unknown && nanos > helpReservation) throw new Error("AI help settlement exceeded its reservation");
    // Unknown outcomes keep the entire reservation and occupied slot. No result text goes to PostgreSQL.
    await this.database.query(`UPDATE ai_help.attempts SET state = $2, outcome = $3,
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
