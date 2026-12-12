import { aiHelpSavedLimits, aiHelpSavedSummarySchema, type AiHelpSavedSummary, type AiHelpSavedWrite } from "@barrels/contracts";
import { ConflictException, GoneException, HttpException, NotFoundException, ServiceUnavailableException, type OnApplicationShutdown } from "@nestjs/common";
import { Pool, type PoolClient } from "pg";
import type { HostedHelpConfig } from "./hosted-help-config";
import { SavedConversationProof } from "./help-saved-proof";

interface SavedConfig {
  ledgerUrl: string;
  database: string;
  instance: string;
  tableOid: string;
  key: Buffer;
  lab?: boolean;
}

export function savedConversationConfig(env: NodeJS.ProcessEnv, hosted: HostedHelpConfig | null): SavedConfig | null {
  const { AI_HELP_SAVED_CONVERSATIONS_ENABLED: enabled, AI_HELP_SAVED_KEY: key, AI_HELP_SAVED_TABLE_OID: tableOid } = env;
  if (enabled !== "true" || !key || !/^[a-f0-9]{64}$/.test(key) || !tableOid || !/^[1-9]\d{0,9}$/.test(tableOid)) return null;
  const secret = Buffer.from(key, "hex");
  if (hosted) return { database: hosted.database, instance: hosted.instance, ledgerUrl: hosted.ledgerUrl, tableOid, key: secret };
  const instance = env.AI_HELP_SAVED_LAB_INSTANCE;
  const ledgerUrl = env.AI_HELP_SAVED_LAB_DATABASE_URL;
  if (env.AI_HELP_LOCAL_DEVTEST !== "true" || env.DATA_STORE !== "postgres" ||
      !instance || !/^[a-z0-9_-]{20,96}$/.test(instance) || !ledgerUrl) return null;
  try {
    const app = new URL(env.DATABASE_URL ?? "");
    const saved = new URL(ledgerUrl);
    const database = decodeURIComponent(app.pathname.slice(1));
    if (![app, saved].every(url => ["postgres:", "postgresql:"].includes(url.protocol) &&
        url.hostname === "127.0.0.1" && !url.search && !url.hash && !!url.username) ||
        saved.pathname !== app.pathname || saved.port !== app.port || saved.username === app.username ||
        !/^aih_v12b_[a-z0-9_]*test[a-z0-9_]*$/.test(database)) return null;
    return { ledgerUrl, database, instance, tableOid, key: secret, lab: true };
  } catch { return null; }
}

const unavailable = () => new ServiceUnavailableException({
  error: "ai_help_saved_unavailable", message: "Conversațiile salvate sunt indisponibile momentan.",
});
const missing = () => new NotFoundException({
  error: "ai_help_saved_missing", message: "Conversația nu este disponibilă în contul tău.",
});
const expired = () => new GoneException({
  error: "ai_help_saved_expired", message: "Perioada de păstrare a conversației a expirat.",
});
const conflict = () => new ConflictException({
  error: "ai_help_saved_revision", message: "Salvarea s-a schimbat pe alt dispozitiv. Redeschide conversația înainte de a o actualiza.",
});
const capacity = () => new ConflictException({
  error: "ai_help_saved_limit", message: "Limita de salvări a fost atinsă. Poți elimina o salvare din listă.",
});

const matchingSchema = `current_database() = $2 AND (NOT $4::boolean OR
      current_setting('bh103.disposable_cluster', true) IS NOT DISTINCT FROM 'on')
    AND EXISTS (SELECT FROM ai_help.control WHERE singleton AND instance_binding=$1 AND runtime_role=current_user)
    AND EXISTS (SELECT FROM ai_help.schema_revision WHERE version=1)
    AND EXISTS (SELECT FROM pg_class c WHERE c.oid=to_regclass('ai_help.saved_conversations')
      AND c.oid::text=$3 AND c.relrowsecurity AND obj_description(c.oid,'pg_class')='ai-help-saved-v1')`;

const returning = "id,title,revision,updated_at,expires_at,expires_at<=statement_timestamp() AS expired";
type SavedRow = {
  id: string; title: string; revision: number; updated_at: Date; expires_at: Date; expired: boolean;
  capsules: string[] | null; deleted_at: Date | null;
};

function summary(row: SavedRow): AiHelpSavedSummary {
  return aiHelpSavedSummarySchema.parse({ id: row.id, title: row.title, revision: row.revision,
    updatedAt: row.updated_at.toISOString(), expiresAt: row.expires_at.toISOString(), expired: row.expired });
}

export class AiHelpSavedStore implements OnApplicationShutdown {
  private readonly pool: Pool | null;
  readonly proof?: SavedConversationProof;

  constructor(private readonly config: SavedConfig | null) {
    this.pool = config ? new Pool({ connectionString: config.ledgerUrl, max: 1, connectionTimeoutMillis: 650,
      idleTimeoutMillis: 15_000, statement_timeout: 2_500, query_timeout: 3_000 }) : null;
    this.pool?.on("error", () => undefined);
    if (config) this.proof = new SavedConversationProof(config.key, config.instance);
  }

  private async matches(query: Pick<Pool, "query"> | PoolClient) {
    if (!this.config) return false;
    const { instance, database, tableOid, lab } = this.config;
    const result = await query.query<{ ready: boolean }>("SELECT (" + matchingSchema + ") AS ready", [instance, database, tableOid, !!lab]);
    return result.rows[0]?.ready === true;
  }

  async available() {
    if (!this.pool) return false;
    try { return await this.matches(this.pool); } catch { return false; }
  }

  private async forOwner<T>(owner: string, operation: (client: PoolClient) => Promise<T>): Promise<T> {
    if (!this.pool) throw unavailable();
    let client: PoolClient | undefined;
    let discard = false;
    try {
      client = await this.pool.connect();
      await client.query("BEGIN");
      if (!await this.matches(client)) throw unavailable();
      await client.query("SELECT set_config('ai_help.saved_owner',$1,true),set_config('lock_timeout','750ms',true)", [owner]);
      const output = await operation(client);
      await client.query("COMMIT");
      return output;
    } catch (error) {
      if (client) await client.query("ROLLBACK").catch(() => { discard = true; });
      if (error instanceof HttpException) throw error;
      throw unavailable();
    } finally { client?.release(discard); }
  }

  async list(owner: string) {
    return this.forOwner(owner, async client => {
      const { rows } = await client.query<SavedRow>(`SELECT ${returning} FROM ai_help.saved_conversations
        WHERE owner_id=$1 AND deleted_at IS NULL ORDER BY updated_at DESC,id LIMIT $2`, [owner, aiHelpSavedLimits.conversations]);
      return rows.map(summary);
    });
  }

  async open(owner: string, id: string) {
    return this.forOwner(owner, async client => {
      const { rows: [row] } = await client.query<SavedRow>(`SELECT ${returning},capsules FROM ai_help.saved_conversations
        WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL`, [owner, id]);
      if (!row?.capsules) throw missing();
      if (row.expired) throw expired();
      return { item: summary(row), capsules: row.capsules };
    });
  }

  async confirmOpen(owner: string, id: string, revision: number) {
    return this.forOwner(owner, async client => {
      const result = await client.query("SELECT 1 FROM ai_help.saved_conversations WHERE owner_id=$1 AND id=$2 " +
        "AND revision=$3 AND deleted_at IS NULL AND expires_at>statement_timestamp()", [owner, id, revision]);
      if (!result.rows.length) throw conflict();
    });
  }

  private lockOwner(client: PoolClient, owner: string) {
    return client.query("SELECT pg_advisory_xact_lock(hashtextextended('ai_help.saved:' || $1::text,0))", [owner]);
  }

  async put(owner: string, id: string, input: AiHelpSavedWrite, assertCurrent: () => Promise<void>) {
    return this.forOwner(owner, async client => {
      await this.lockOwner(client, owner);
      const { rows: [row] } = await client.query<SavedRow>(`SELECT ${returning},capsules,deleted_at FROM ai_help.saved_conversations
        WHERE owner_id=$1 AND id=$2`, [owner, id]);
      await assertCurrent();
      if (!row) {
        if (input.revision !== 0 || !input.capsules) throw missing();
        const { rows: [count] } = await client.query<{ live: number; total: number }>(`SELECT
          count(*) FILTER (WHERE deleted_at IS NULL)::int AS live,count(*)::int AS total
          FROM ai_help.saved_conversations WHERE owner_id=$1`, [owner]);
        if (!count || count.live >= aiHelpSavedLimits.conversations || count.total >= 2 * aiHelpSavedLimits.conversations) throw capacity();
        const { rows: [created] } = await client.query<SavedRow>(`INSERT INTO ai_help.saved_conversations
          (owner_id,id,title,capsules) VALUES($1,$2,$3,$4::jsonb) RETURNING ${returning}`,
        [owner, id, input.title, JSON.stringify(input.capsules)]);
        return summary(created!);
      }
      if (row.deleted_at) throw missing();
      if (row.expired) throw expired();
      const sameContents = !input.capsules || JSON.stringify(row.capsules) === JSON.stringify(input.capsules);
      if (row.revision === input.revision + 1 && row.title === input.title && sameContents) return summary(row);
      if (row.revision !== input.revision || row.revision >= 2_147_483_646) throw conflict();
      const { rows: [updated] } = await client.query<SavedRow>(`UPDATE ai_help.saved_conversations SET
        title=$3,capsules=COALESCE($4::jsonb,capsules),revision=revision+1,updated_at=statement_timestamp(),
        expires_at=CASE WHEN $4::jsonb IS NULL THEN expires_at ELSE statement_timestamp()+interval '90 days' END
        WHERE owner_id=$1 AND id=$2 RETURNING ${returning}`,
      [owner, id, input.title, input.capsules ? JSON.stringify(input.capsules) : null]);
      return summary(updated!);
    });
  }

  async delete(owner: string, id: string, revision: number, assertCurrent: () => Promise<void>) {
    return this.forOwner(owner, async client => {
      await this.lockOwner(client, owner);
      const { rows: [row] } = await client.query<Pick<SavedRow, "revision" | "deleted_at">>(
        "SELECT revision,deleted_at FROM ai_help.saved_conversations WHERE owner_id=$1 AND id=$2", [owner, id]);
      await assertCurrent();
      if (!row || row.deleted_at) return;
      if (row.revision !== revision) throw conflict();
      // Erase the ciphertext immediately. A bounded tombstone fences a delayed create retry.
      await client.query(`UPDATE ai_help.saved_conversations SET title=NULL,capsules=NULL,deleted_at=statement_timestamp(),
        updated_at=statement_timestamp(),expires_at=statement_timestamp()+interval '1 day'
        WHERE owner_id=$1 AND id=$2`, [owner, id]);
    });
  }

  async onApplicationShutdown() { await this.pool?.end(); }
}
