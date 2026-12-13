import { aiHelpPreferencesSchema, type AiHelpPreferences } from "@barrels/contracts";
import { ServiceUnavailableException, type OnApplicationShutdown } from "@nestjs/common";
import { Pool, type PoolClient } from "pg";
import { privateHelpLabConfig, type HostedHelpConfig, type PrivateHelpConnection } from "./hosted-help-config";

export function assistantPreferencesConfig(env: NodeJS.ProcessEnv, hosted: HostedHelpConfig | null): PrivateHelpConnection | null {
  if (env.AI_HELP_PERSONALIZATION_ENABLED !== "true") return null;
  if (!hosted) return privateHelpLabConfig(env);
  const { database, instance, ledgerUrl, ledgerTlsCa } = hosted;
  return { database, instance, ledgerUrl, ledgerTlsCa };
}

const unavailable = () => new ServiceUnavailableException({
  error: "ai_help_preferences_unavailable", message: "Preferințele asistentului sunt indisponibile momentan.",
});

const matchedTarget = `SELECT (current_database() = $2 AND (NOT $3::boolean OR
      current_setting('bh103.disposable_cluster', true) IS NOT DISTINCT FROM 'on')
    AND EXISTS (SELECT FROM ai_help.control WHERE singleton AND instance_binding=$1 AND runtime_role=current_user)
    AND EXISTS (SELECT FROM ai_help.schema_revision WHERE version=1)
    AND obj_description(to_regclass('ai_help.assistant_preferences'), 'pg_class')='ai-help-preferences-v2'
    AND row_security_active(to_regclass('ai_help.assistant_preferences'))) AS ready`;
const fields = 'detail,style,practical_recommendations AS "practicalRecommendations",adapted_suggestions AS "adaptedSuggestions"';

export class AiHelpPreferencesStore implements OnApplicationShutdown {
  private readonly pool: Pool | null;

  constructor(private readonly config: PrivateHelpConnection | null) {
    this.pool = config ? new Pool({ connectionString: config.ledgerUrl, max: 2, connectionTimeoutMillis: 400,
      ssl: config.ledgerTlsCa && { ca: config.ledgerTlsCa, rejectUnauthorized: true },
      idleTimeoutMillis: 15_000, statement_timeout: 600, query_timeout: 900 }) : null;
    this.pool?.on("error", () => undefined);
  }

  get enabled() { return this.pool !== null; }

  async load(owner: string): Promise<AiHelpPreferences | null | undefined> {
    if (!this.pool) return undefined;
    try {
      return await this.forOwner(owner, async client => {
        const { rows: [row] } = await client.query("SELECT " + fields + " FROM ai_help.assistant_preferences WHERE owner_id=$1", [owner]);
        return row ? aiHelpPreferencesSchema.parse(row) : null;
      });
    } catch { return undefined; }
  }

  async update(owner: string, preferences: AiHelpPreferences | null) {
    return this.forOwner(owner, async client => {
      if (!preferences) {
        await client.query("DELETE FROM ai_help.assistant_preferences WHERE owner_id=$1", [owner]);
        return null;
      }
      const { detail, style, practicalRecommendations, adaptedSuggestions } = preferences;
      await client.query(`
        INSERT INTO ai_help.assistant_preferences (owner_id,detail,style,practical_recommendations,adapted_suggestions)
        VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (owner_id) DO UPDATE SET detail=EXCLUDED.detail, style=EXCLUDED.style,
          practical_recommendations=EXCLUDED.practical_recommendations, adapted_suggestions=EXCLUDED.adapted_suggestions`,
      [owner, detail, style, practicalRecommendations, adaptedSuggestions]);
      return preferences;
    });
  }

  private async forOwner<T>(owner: string, operation: (client: PoolClient) => Promise<T>): Promise<T> {
    if (!this.pool || !this.config) throw unavailable();
    const { instance, database, lab } = this.config;
    let client: PoolClient | undefined;
    let discard = false;
    try {
      client = await this.pool.connect();
      await client.query("BEGIN");
      const { rows: [target] } = await client.query<{ ready: boolean }>(matchedTarget, [instance, database, !!lab]);
      if (target?.ready !== true) throw unavailable();
      await client.query("SELECT set_config('ai_help.preferences_owner',$1,true),set_config('lock_timeout','300ms',true)", [owner]);
      const result = await operation(client);
      await client.query("COMMIT");
      return result;
    } catch {
      if (client) await client.query("ROLLBACK").catch(() => { discard = true; });
      throw unavailable();
    } finally { client?.release(discard); }
  }

  async onApplicationShutdown() { await this.pool?.end(); }
}
