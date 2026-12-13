import { Injectable, type OnApplicationShutdown } from "@nestjs/common";
import { Pool } from "pg";
import type { DatabaseTransaction } from "../database/database.service";
import { hostedHelpConfig, type HostedHelpConfig } from "./hosted-help-config";

@Injectable()
export class HostedHelpLedger implements DatabaseTransaction, OnApplicationShutdown {
  readonly config: HostedHelpConfig | null;
  private readonly pool: Pool | null;

  constructor() {
    this.config = hostedHelpConfig(process.env);
    this.pool = this.config ? new Pool({ connectionString: this.config.ledgerUrl, max: 3,
      connectionTimeoutMillis: 2_500, idleTimeoutMillis: 15_000, statement_timeout: 4_000,
      ...(this.config.ledgerTlsCa && { ssl: { ca: this.config.ledgerTlsCa, rejectUnauthorized: true } }),
    }) : null;
    // The pool can lose an idle connection independently of an in-flight turn.
    this.pool?.on("error", () => undefined);
  }

  private connection() {
    if (!this.pool) throw new Error("Hosted AI ledger unavailable");
    return this.pool;
  }

  readonly query: DatabaseTransaction["query"] = (text, values) =>
    this.connection().query(text, values && [...values]);

  async transaction<T>(work: (transaction: DatabaseTransaction) => Promise<T>): Promise<T> {
    const client = await this.connection().connect();
    try {
      await client.query("BEGIN");
      const result = await work({ query: (text, values) => client.query(text, values && [...values]) });
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally { client.release(); }
  }

  async onApplicationShutdown() { await this.pool?.end(); }
}
