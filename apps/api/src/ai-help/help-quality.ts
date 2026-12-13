import { createHmac } from "node:crypto";
import type { AiHelpAnalytics, AiHelpFeedbackResponse, AiHelpFeedbackUpdate, AiHelpQuestion, AiHelpReply,
  aiHelpQualityCategories, aiHelpQualityOutcomes, aiHelpQualityRoutes } from "@barrels/contracts";
import { NotFoundException, ServiceUnavailableException, type OnApplicationShutdown } from "@nestjs/common";
import { Pool, type PoolClient } from "pg";
import type { HostedHelpBinding, PrivateHelpConnection } from "./hosted-help-config";
import { financialQualitySql, qualityDashboard, type FinanceCell, type QualityCell } from "./help-quality-analytics";
import { operationalHints } from "./operational-intent";

type Category = keyof typeof aiHelpQualityCategories;
type Outcome = keyof typeof aiHelpQualityOutcomes;
type Route = keyof typeof aiHelpQualityRoutes;

export function qualityTurn(input: AiHelpQuestion, reply: AiHelpReply | undefined, guideFromModel: boolean) {
  const hints = operationalHints(input);
  let category: Category = "other";
  if (hints.topic === "report") category = "reports";
  else if (hints.topic === "attention" || hints.topic === "workload" || hints.state === "blocked") category = "attention";
  else if (hints.topic === "tasks") category = "tasks";
  else if (hints.topic === "requests" || hints.topic === "decisions") category = "requests";
  else if (hints.topic === "inbox" || reply?.sources.length) category = "app";

  const meaningful = !!reply && (!!reply.result || reply.status === "answered" || reply.status === "clarify" ||
    reply.status === "guide" && reply.sources.length > 0 && reply.sources[0]?.id !== "assistant-scope");
  let outcome: Outcome = "error";
  if (reply?.status === "clarify") outcome = "clarify";
  else if (reply?.status === "incomplete") outcome = "incomplete";
  else if (meaningful || reply?.status === "guide") outcome = "complete";
  else if (reply && ["disabled", "budget", "busy", "access_changed", "upstream_quota"].includes(reply.status)) outcome = "limited";

  const route: Route = reply?.result?.narrative || guideFromModel ? "gpt" : meaningful ? "local" : "none";
  return { category, outcome, route, meaningful };
}

const matchingSchema = `EXISTS (SELECT FROM ai_help.control WHERE singleton
      AND instance_binding=$1 AND runtime_role=current_user AND current_database()=$2)
    AND EXISTS (SELECT FROM ai_help.schema_revision WHERE version=1)
    AND obj_description(to_regclass('ai_help.quality_turns'), 'pg_class')='ai-help-quality-v11'
    AND has_function_privilege(to_regprocedure('ai_help.quality_rollup(date,text)'), 'EXECUTE')`;

const unavailable = () => new ServiceUnavailableException({
  error: "ai_help_quality_unavailable", message: "Statisticile și feedbackul AI sunt indisponibile momentan.",
});
const missingFeedback = () => new NotFoundException({
  error: "ai_help_feedback_missing", message: "Răspunsul nu este disponibil pentru feedback.",
});

export class AiHelpQuality implements OnApplicationShutdown {
  private readonly pool: Pool | null;
  private readonly binding: HostedHelpBinding | null;

  constructor(config: PrivateHelpConnection | null, private readonly key?: string) {
    this.binding = config ? { database: config.database, instance: config.instance } : null;
    // Keep optional telemetry and dashboard waits off the existing reservation pool.
    this.pool = config && key ? new Pool({ connectionString: config.ledgerUrl, max: 1,
      ssl: config.ledgerTlsCa && { ca: config.ledgerTlsCa, rejectUnauthorized: true },
      connectionTimeoutMillis: 350, idleTimeoutMillis: 15_000, statement_timeout: 2_000, query_timeout: 2_250 }) : null;
    this.pool?.on("error", () => undefined);
  }

  get enabled() { return this.pool !== null; }

  async available() {
    if (!this.pool || !this.binding) return false;
    try {
      const result = await this.pool.query<{ ready: boolean }>(
        "SELECT (" + matchingSchema + ") AS ready", [this.binding.instance, this.binding.database],
      );
      return result.rows[0]?.ready === true;
    } catch { return false; }
  }

  private tag(purpose: "actor" | "turn" | "epoch", userId: string, requestId?: string) {
    return createHmac("sha256", this.key!).update(JSON.stringify([
      "barrels-help-quality-v11", this.binding!.instance, purpose, userId, requestId,
    ])).digest("hex");
  }

  private async forActor<T>(userId: string, operation: (client: PoolClient) => Promise<T>, capture = false): Promise<T> {
    if (!this.pool) throw unavailable();
    const client = await this.pool.connect();
    let discard = false;
    let expired = false;
    // A disconnected network may never reach PostgreSQL's statement timeout.
    const deadline = capture ? setTimeout(() => {
      expired = true;
      client.release(true);
    }, 400) : undefined;
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('ai_help.quality_actor',$1,true), " +
        "set_config('statement_timeout','250ms',true), set_config('lock_timeout','125ms',true)",
        [this.tag("actor", userId)]);
      const result = await operation(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      if (!expired) {
        try { await client.query("ROLLBACK"); } catch { discard = true; }
      }
      throw error;
    } finally {
      clearTimeout(deadline);
      if (!expired) client.release(discard);
    }
  }

  async capture(input: AiHelpQuestion, userId: string, reply: AiHelpReply | undefined, guideFromModel: boolean,
    durationMs: number, negotiated: boolean): Promise<string | undefined> {
    if (!this.pool || !this.binding || reply?.status === "duplicate" || this.pool.waitingCount >= 2) return;
    try {
      const binding = this.binding;
      const { category, outcome, route, meaningful } = qualityTurn(input, reply, guideFromModel);
      const offer = meaningful && negotiated;
      const result = await this.forActor(userId, client => client.query<{ id: string }>(`
        INSERT INTO ai_help.quality_turns(actor_tag,turn_tag,identity_epoch,category,outcome,output_route,duration_ms,feedback_offered)
        SELECT $3,$4,$5,$6,$7,$8,$9,$10 WHERE ${matchingSchema}
        ON CONFLICT (turn_tag) DO NOTHING RETURNING id`, [
        binding.instance, binding.database, this.tag("actor", userId), this.tag("turn", userId, input.requestId),
        this.tag("epoch", ""), category, outcome, route, Math.max(0, Math.min(900_000, Math.round(durationMs))), offer,
      ]), true);
      if (offer) return result.rows[0]?.id;
    } catch { /* Optional capture cannot alter an AI reply or its settlement. */ }
  }

  async vote(userId: string, id: string, input: AiHelpFeedbackUpdate): Promise<AiHelpFeedbackResponse> {
    if (!this.pool || !this.binding) throw missingFeedback();
    try {
      const binding = this.binding;
      return await this.forActor(userId, async client => {
        const { rows: [current] } = await client.query<AiHelpFeedbackUpdate>(`
          SELECT vote,reason,vote_revision AS revision FROM ai_help.quality_turns
          WHERE id=$3 AND actor_tag=$4 AND feedback_offered
            AND created_at >= statement_timestamp() - INTERVAL '90 days'
            AND ${matchingSchema} FOR UPDATE`, [binding.instance, binding.database, id, this.tag("actor", userId)]);
        if (!current) throw missingFeedback();
        if (input.vote === current.vote && input.reason === current.reason) return { ...current, applied: true };
        if (input.revision !== current.revision || current.revision >= 2_147_483_646) return { ...current, applied: false };
        const { rows: [updated] } = await client.query<AiHelpFeedbackUpdate>(`
          UPDATE ai_help.quality_turns SET vote=$2,reason=$3,vote_revision=vote_revision+1
          WHERE id=$1 RETURNING vote,reason,vote_revision AS revision`, [id, input.vote, input.reason]);
        return { ...updated!, applied: true };
      });
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      throw unavailable();
    }
  }

  async analytics(days: 7 | 30, generationEnabled: boolean, limits: AiHelpAnalytics["limits"], now = new Date()): Promise<AiHelpAnalytics> {
    const pool = this.pool;
    if (!pool) throw new NotFoundException();
    if (!await this.available()) throw unavailable();
    const cutoff = now.toISOString().slice(0, 10);
    try {
      // Never combine pseudonyms from differently keyed deployments in a distinct-person threshold.
      const quality = await pool.query<QualityCell>("SELECT * FROM ai_help.quality_rollup($1::date,$2)", [cutoff, this.tag("epoch", "")]);
      const financial = await pool.query<FinanceCell>(financialQualitySql, [cutoff]);
      return qualityDashboard(days, cutoff, generationEnabled, quality.rows, financial.rows, limits);
    } catch { throw unavailable(); }
  }

  async onApplicationShutdown() { await this.pool?.end(); }
}
