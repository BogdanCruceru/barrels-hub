import type { DatabaseTransaction } from "../database/database.service";
import type { HostedHelpBinding } from "./hosted-help-config";
import type { HostedSemanticQualification } from "./hosted-semantic-qualification";
import type { SemanticProviderStatus, SemanticIncompleteReason, SemanticValidation } from "./semantic-provider";
import {
  helpDayBudget, helpMonthBudget, helpReservation, helpUserDayLimit, localPhaseTwoBudget, maxHelpInputTokens,
  type HelpModelProfile, type HelpUsage,
} from "./help-provider";

import {
  operationalReservation, operationalSteps, routingInputLimit, synthesisInputLimit, phaseThreeBudget, phaseThreeDayBudget, phaseThreeMonthBudget,
  semanticLabBudget, semanticRounds, semanticReservation, semanticSteps, type OperationalStep, type SemanticStep,
} from "./operational-limits";

type HelpBudgetDatabase = DatabaseTransaction & {
  transaction<T>(work: (transaction: DatabaseTransaction) => Promise<T>): Promise<T>;
};
export type GuideStep = "guide_count" | "guide";
export type JournalStep = OperationalStep | GuideStep | SemanticStep;
const guideSteps: readonly JournalStep[] = ["guide_count", "guide"];
const stepInfo = (step: JournalStep) => guideSteps.includes(step)
  ? { index: guideSteps.indexOf(step), reservation: helpReservation }
  : step.startsWith("semantic_")
    ? { index: (semanticSteps as readonly JournalStep[]).indexOf(step), reservation: semanticReservation }
    : { index: (operationalSteps as readonly JournalStep[]).indexOf(step), reservation: operationalReservation };

// A paid stage requires a successful, in-bounds measurement of its exact payload.
const generationInputLimits: Partial<Record<JournalStep, number>> = {
  guide: maxHelpInputTokens, route: routingInputLimit, synthesis: synthesisInputLimit,
  ...Object.fromEntries(semanticRounds.map(round => [round.generate, round.cumulativeInput])),
};
const paidSemanticSteps = semanticRounds.map(round => round.generate);
const countStage = (step: JournalStep) => step.endsWith("_count") || step.startsWith("semantic_count_");

type ReserveResult = "reserved" | "disabled" | "duplicate" | "busy" | "budget";
export interface OperationalStepEvidence {
  narrativeValidation?: import("./operational-presentation").NarrativeValidation;
  http?: number;
  failure?: string;
  elapsedMs: number;
  requestReference?: string;
  countedInput?: number;
  uncertain?: boolean;
  providerModel?: string;
  providerStatus?: SemanticProviderStatus;
  incompleteReason?: SemanticIncompleteReason;
  semanticValidation?: SemanticValidation;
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

const historyLedger = "ai_help.attempts";
const phaseThreeLedger = "ai_help.phase3_attempts";
const utcDay = "(date_trunc('day', statement_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')";
const utcMonth = "(date_trunc('month', statement_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')";
const commitment = "coalesce(charged_nanos, reserved_nanos)";

// A possible dispatch remains committed across UTC boundaries until reconciled.
const hostedUsage = `SELECT
  coalesce(sum(${commitment}) FILTER (WHERE started_at >= ${utcDay} OR finished_at >= ${utcDay} OR state <> 'settled'), 0) AS day,
  coalesce(sum(${commitment}), 0) + coalesce((SELECT normal_baseline_nanos FROM ai_help.control
    WHERE singleton AND normal_baseline_month = (${utcMonth} AT TIME ZONE 'UTC')::date), 0) AS month
  FROM (SELECT started_at, finished_at, state, charged_nanos, reserved_nanos FROM ${historyLedger}
    UNION ALL SELECT started_at, finished_at, state, charged_nanos, reserved_nanos FROM ${phaseThreeLedger}) AS hosted
  WHERE started_at >= ${utcMonth} OR finished_at >= ${utcMonth} OR state <> 'settled'`;

const clientProductionMonthBudget = 50_000_000_000;

function hostedFunds(additional: string, limits: { dayNanos: number; monthNanos: number }) {
  return `SELECT day + ${additional}::bigint <= ${limits.dayNanos} AND
    month + ${additional}::bigint <= ${limits.monthNanos} FROM (${hostedUsage}) AS usage`;
}

const phaseThreeControl = matchingControl.replace("bh103.ai_help_phase2_cap_nanos", "bh103.ai_help_phase3_cap_nanos");
const semanticJournal = `EXISTS (
  SELECT FROM pg_constraint WHERE conrelid = to_regclass('ai_help.phase3_attempts')
    AND conname = 'ai_help_phase3_semantic_steps' AND convalidated
) AND NOT EXISTS (
  SELECT FROM pg_constraint WHERE conrelid = to_regclass('ai_help.phase3_attempts')
    AND conname = 'phase3_attempts_steps_check'
)`;
const localSemanticScope = `current_database() = 'barrels_ai_help_devtest'
  AND current_setting('bh103.disposable_cluster', true) = 'on'
  AND current_setting('bh103.ai_help_v3_synthetic', true) = 'on'`;

export class HelpBudget {
  constructor(private readonly database: HelpBudgetDatabase, readonly phase: 2 | 3 = 2,
    private readonly hosted?: HostedHelpBinding, private readonly qualification?: HostedSemanticQualification | null) {}

  get limits() {
    return this.phase === 2 ? { dayNanos: helpDayBudget, monthNanos: helpMonthBudget }
      : { dayNanos: phaseThreeDayBudget, monthNanos: this.hosted?.clientProduction ? clientProductionMonthBudget : phaseThreeMonthBudget };
  }

  async semanticReady() {
    return this.semanticReadyOn(this.database);
  }

  private async semanticReadyOn(database: DatabaseTransaction) {
    if (this.phase !== 3 || (this.hosted && !this.qualification)) return false;
    const scope = this.hosted ? `current_database() = $1 AND EXISTS (
      SELECT FROM ai_help.control WHERE singleton AND instance_binding = $2 AND runtime_role = current_user
        AND normal_all_active
    ) AND EXISTS (SELECT FROM ai_help.schema_revision WHERE version = 1)` : localSemanticScope;
    const { rows } = await database.query<{ ready: boolean }>(`SELECT ${semanticJournal} AND ${scope}
      AND NOT pg_is_in_recovery() AS ready`, this.hosted ? [this.hosted.database, this.hosted.instance] : undefined);
    return rows[0]?.ready === true;
  }

  private get ledger() { return this.phase === 3 ? phaseThreeLedger : historyLedger; }

  private control(profile: HelpModelProfile, lock = false): { sql: string; args: string[] } {
    const args = [profile.model, profile.effort];
    if (this.hosted) {
      const relation = lock ? "ai_help.lock_control()" : "ai_help.control";
      return { sql: "SELECT cap_nanos FROM " + relation + " WHERE singleton AND enabled AND model = $1 AND reasoning = $2 " +
        "AND current_database() = $3 AND instance_binding = $4 AND runtime_role = current_user " +
        "AND normal_all_active AND EXISTS (SELECT 1 FROM ai_help.schema_revision WHERE version = 1)",
        args: [...args, this.hosted.database, this.hosted.instance] };
    }
    const sql = this.phase === 2 ? matchingControl : phaseThreeControl + " AND current_database() = 'barrels_ai_help_devtest'";
    return { sql: lock ? sql + " FOR UPDATE" : sql, args };
  }

  private resolveCap(setting: string | null | undefined): number | null {
    if (this.hosted || this.phase === 3) {
      const expected = String(phaseThreeBudget);
      return setting === expected && (this.hosted || process.env.AI_HELP_EXPECTED_PHASE3_CAP_NANOS === expected)
        ? phaseThreeBudget : null;
    }
    const expected = process.env.AI_HELP_EXPECTED_PHASE2_CAP_NANOS;
    if (setting === undefined || expected !== undefined && setting !== expected) return null;
    if (setting === null) return localPhaseTwoBudget;
    const cap = Number(setting);
    return /^[0-9]{1,10}$/.test(setting) && cap <= localPhaseTwoBudget ? cap : null;
  }

  private async cap(database: DatabaseTransaction, profile: HelpModelProfile, lock = false): Promise<number | null> {
    const { sql, args } = this.control(profile, lock);
    const { rows } = await database.query<{ cap_nanos: string | null }>(sql, args);
    return this.resolveCap(rows[0]?.cap_nanos);
  }

  private async withinCap(database: DatabaseTransaction, cap: number, additional = 0): Promise<boolean> {
    if (this.hosted) {
      const { rows } = await database.query<{ available: boolean }>(`SELECT (${hostedFunds("$1", this.limits)}) AS available`, [additional]);
      return rows[0]?.available === true;
    }
    const { rows } = await database.query<{ within_cap: boolean }>(
      `SELECT coalesce(sum(coalesce(charged_nanos, reserved_nanos)), 0) <= $1::bigint AS within_cap FROM ${this.ledger}`, [cap],
    );
    return rows[0]?.within_cap === true;
  }

  async enabled(profile: HelpModelProfile): Promise<boolean> {
    const cap = await this.cap(this.database, profile);
    return cap !== null && await this.withinCap(this.database, cap, this.hosted ? helpReservation : 0);
  }

  reserve(userId: string, requestId: string, profile: HelpModelProfile, operational: boolean | "semantic" = false): Promise<ReserveResult> {
    const semantic = operational === "semantic";
    if (operational && this.phase !== 3 || semantic && this.hosted && !this.qualification) return Promise.resolve("disabled");
    const reservation = semantic ? semanticReservation : operational ? operationalReservation : helpReservation;
    return this.database.transaction(async tx => {
      // A shared control lock serializes quota reservations and the independent dispatch stop.
      const cap = await this.cap(tx, profile, true);
      if (cap === null || semantic && !await this.semanticReadyOn(tx)) return "disabled";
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
      if (!this.hosted && Number(tally.total_nanos) + reservation > cap) {
        // Leave another user's funded request in place.
        await tx.query(`UPDATE ai_help.control SET enabled = false WHERE singleton AND NOT EXISTS (
          SELECT 1 FROM ${all} WHERE state IN ('counting', 'running')
        )`);
        return "budget";
      }
      const { dayNanos: dayCap, monthNanos: monthCap } = this.limits;
      if (semantic) {
        const { rows } = await tx.query<{ funded: boolean }>(`SELECT
          coalesce(sum(coalesce(charged_nanos, reserved_nanos)), 0) + $1::bigint <= $2::bigint AS funded
          FROM ai_help.phase3_attempts WHERE reserved_nanos = $1::bigint`, [semanticReservation, semanticLabBudget]);
        if (rows[0]?.funded !== true) return "budget";
      }
      // The local qualification lab retains its per-user attempt cap.
      if (!this.hosted && Number(tally.user_today) >= helpUserDayLimit) return "budget";
      if (this.hosted ? !await this.withinCap(tx, cap, reservation) :
        Number(tally.day_nanos) + reservation > dayCap || Number(tally.month_nanos) + reservation > monthCap) return "budget";
      const scopeColumn = this.hosted ? ", budget_scope" : "";
      const scopeValue = this.hosted ? ", 'normal'" : "";
      await tx.query(`INSERT INTO ${this.ledger} (request_id, user_id, model, reasoning, state, reserved_nanos${scopeColumn})
        VALUES ($1, $2, $3, $4, 'counting', $5${scopeValue})`, [requestId, userId, profile.model, profile.effort, reservation]);
      return "reserved";
    });
  }

  claimGeneration(requestId: string, profile: HelpModelProfile, count: number): Promise<boolean> {
    if (!Number.isSafeInteger(count) || count < 0 || count > maxHelpInputTokens) return Promise.resolve(false);
    return this.database.transaction(async tx => {
      const cap = await this.cap(tx, profile, true);
      if (cap === null || !await this.withinCap(tx, cap)) return false;
      const result = await tx.query(`UPDATE ${this.ledger} SET state = 'running', counted_input = $2, outcome = 'guide_claimed'
        WHERE request_id = $1 AND state = 'counting'`, [requestId, count]);
      return result.rowCount === 1;
    });
  }

  claimOperationalStep(requestId: string, profile: HelpModelProfile, step: JournalStep): Promise<boolean> {
    if (this.phase !== 3) return Promise.resolve(false);
    const { index, reservation } = stepInfo(step);
    return this.database.transaction(async tx => {
      const cap = await this.cap(tx, profile, true);
      if (cap === null || !await this.withinCap(tx, cap)) return false;
      const result = await tx.query(`UPDATE ai_help.phase3_attempts SET state = 'running',
          steps = steps || jsonb_build_array(jsonb_build_object('step', $2::text, 'claimed', clock_timestamp()))
        WHERE request_id = $1 AND state IN ('counting', 'running') AND reserved_nanos = $4
          AND jsonb_array_length(steps) = $3::int
          AND ($3::int = 0 OR (steps -> ($3::int - 1) ? 'finished' AND steps -> ($3::int - 1) ->> 'http' = '200'))
          AND ($5::int IS NULL OR (steps -> ($3::int - 1) ->> 'countedInput')::int BETWEEN 0 AND
            $5::int - (SELECT coalesce(sum((prior ->> 'input')::int), 0)
              FROM jsonb_array_elements(steps) AS prior
              WHERE prior ->> 'step' = ANY($6::text[]) AND prior ? 'finished'))`,
      [requestId, step, index, reservation, generationInputLimits[step] ?? null,
        step.startsWith("semantic_") ? paidSemanticSteps : []]);
      return result.rowCount === 1;
    });
  }

  claimLegacyGuideCount(requestId: string, profile: HelpModelProfile): Promise<boolean> {
    return this.database.transaction(async tx => {
      const cap = await this.cap(tx, profile, true);
      if (cap === null || !await this.withinCap(tx, cap)) return false;
      const result = await tx.query("UPDATE ai_help.attempts SET outcome = 'guide_count_claimed' " +
        "WHERE request_id = $1 AND state = 'counting' AND outcome IS NULL", [requestId]);
      return result.rowCount === 1;
    });
  }

  beginDispatch(requestId: string, profile: HelpModelProfile, step: JournalStep): Promise<boolean> {
    return this.database.transaction(async tx => {
      const cap = await this.cap(tx, profile, true);
      if (cap === null || !await this.withinCap(tx, cap)) return false;
      if (this.phase === 2) {
        const result = await tx.query("UPDATE ai_help.attempts SET outcome = $3 " +
          "WHERE request_id = $1 AND outcome = $2 AND state IN ('counting', 'running')",
          [requestId, step + "_claimed", step + "_dispatching"]);
        return result.rowCount === 1;
      }
      const { index } = stepInfo(step);
      const result = await tx.query(`UPDATE ai_help.phase3_attempts SET
        steps = jsonb_set(steps, ARRAY[$2::text], (steps -> $2::int) || jsonb_build_object('started', clock_timestamp()))
        WHERE request_id = $1 AND state = 'running' AND steps -> $2::int ->> 'step' = $3
          AND NOT ((steps -> $2::int) ?| ARRAY['started', 'finished', 'observed'])`, [requestId, index, step]);
      return result.rowCount === 1;
    });
  }

  async admitDispatch(requestId: string, userId: string, profile: HelpModelProfile, step: JournalStep,
    authorized: () => Promise<boolean>, activeUntil?: () => Promise<number | null>,
  ): Promise<"admitted" | "access_changed" | "disabled"> {
    if (!await this.beginDispatch(requestId, profile, step)) return "disabled";
    const { rows: [before] } = await this.database.query<{ snapshot: string }>(
      "SELECT pg_current_snapshot()::text AS snapshot WHERE NOT pg_is_in_recovery()");
    if (!before || !await authorized()) return "access_changed";
    const expires = activeUntil ? await activeUntil() : Number.POSITIVE_INFINITY;
    if (expires === null || expires <= Date.now()) return "access_changed";

    const { sql, args } = this.control(profile);
    args.push(requestId, userId);
    const request = "$" + (args.length - 1), user = "$" + args.length;
    const { index, reservation } = stepInfo(step);
    args.push(String(reservation));
    const reserved = "$" + args.length, stage = "$" + (args.length + 1);
    const position = "$" + (args.length + 2);
    const claimed = this.phase === 2
      ? "state IN ('counting','running') AND outcome = " + stage
      : "state = 'running' AND steps -> " + position + "::int ->> 'step' = " + stage +
        " AND (steps -> " + position + "::int) ? 'started' AND NOT ((steps -> " + position + "::int) ?| ARRAY['finished','observed'])";
    args.push(this.phase === 2 ? step + "_dispatching" : step);
    if (this.phase === 3) args.push(String(index));
    const normalAttempt = this.hosted ? ` AND budget_scope = 'normal' AND started_at >= ${utcDay}` : "";
    const funds = this.hosted ? `(${hostedFunds("0", this.limits)})` : "true";
    const semantic = step.startsWith("semantic_");
    if (semantic && this.hosted && !this.qualification) return "disabled";
    const semanticScope = semantic ? " AND " + semanticJournal + (this.hosted ? "" : " AND " + localSemanticScope) : "";
    const spent = this.hosted ? "'0'" : `(SELECT coalesce(sum(${commitment}),0)::text FROM ${this.ledger})`;
    const { rows: [at] } = await this.database.query<{
      snapshot: string; control_on: boolean; cap_nanos: string | null; spent: string; funded: boolean; dispatch_match: boolean;
    }>(`WITH eligible AS (${sql})
      SELECT pg_current_snapshot()::text AS snapshot,
        EXISTS (SELECT 1 FROM eligible) AS control_on, (SELECT cap_nanos FROM eligible) AS cap_nanos,
        ${spent} AS spent, ${funds} AS funded,
        EXISTS (SELECT 1 FROM ${this.ledger} WHERE request_id=${request} AND user_id=${user} AND model=$1 AND reasoning=$2
          AND reserved_nanos=${reserved} AND ${claimed}${normalAttempt}) AS dispatch_match
      WHERE NOT pg_is_in_recovery()${semanticScope}`, args);
    if (!at?.control_on || !at.dispatch_match) return "disabled";
    const cap = this.resolveCap(at.cap_nanos);
    if (cap === null || at.funded !== true || BigInt(at.spent) > BigInt(cap)) return "disabled";
    // The final statement is the admission point. Both snapshots must expose the same commits,
    // including across the app and ledger pools. A concurrent write requires a fresh turn.
    if (semantic && this.hosted && !this.qualification) return "disabled";
    return at.snapshot === before.snapshot && expires > Date.now() ? "admitted" : "access_changed";
  }

  async cancelUndispatched(requestId: string, step: JournalStep, reason: string): Promise<void> {
    if (this.phase === 2) return;
    const { index } = stepInfo(step);
    const result = await this.database.query(`UPDATE ai_help.phase3_attempts SET
        steps = jsonb_set(steps, ARRAY[$2::text], (steps -> $2::int) ||
          jsonb_build_object('dispatch', 'not_sent', 'reason', $4::text, 'finished', clock_timestamp(), 'nanos', 0))
      WHERE request_id = $1 AND state = 'running' AND steps -> $2::int ->> 'step' = $3
        AND NOT ((steps -> $2::int) ?| ARRAY['finished', 'observed'])`, [requestId, index, step, reason]);
    if (result.rowCount !== 1) throw new Error("Unsent AI step could not be reconciled");
  }
  async recordOperationalStep(requestId: string, step: JournalStep, evidence: OperationalStepEvidence): Promise<void> {
    const { index } = stepInfo(step);
    const free = countStage(step);
    const usage = free ? undefined : evidence.usage;
    const uncertain = !free && (evidence.uncertain || (!usage && (evidence.http === undefined || evidence.http === 200)));
    const update = {
      ...(uncertain ? { observed: new Date().toISOString() } : { finished: new Date().toISOString() }),
      dispatch: 'sent', http: evidence.http, failure: evidence.failure, durationMs: evidence.elapsedMs, model: evidence.providerModel, narrativeValidation: evidence.narrativeValidation,
      providerStatus: evidence.providerStatus, incompleteReason: evidence.incompleteReason, semanticValidation: evidence.semanticValidation,
      requestReference: evidence.requestReference, countedInput: free ? evidence.countedInput : undefined,
      input: usage?.input, output: usage?.output, reasoning: usage?.reasoning,
      responseNanos: usage?.estimatedNanos, nanos: usage?.estimatedNanos ?? 0,
    };
    const result = await this.database.query(`UPDATE ai_help.phase3_attempts SET
        steps = jsonb_set(steps, ARRAY[$2::text], (steps -> $2::int) || $3::jsonb)
      WHERE request_id = $1 AND state = 'running' AND steps -> $2::int ->> 'step' = $4
        AND (steps -> $2::int) ? 'started'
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
    const nanos = usage?.estimatedNanos ?? 0;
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
