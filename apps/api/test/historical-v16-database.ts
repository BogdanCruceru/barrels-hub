import { DatabaseService } from "../src/database/database.service";

/**
 * Exercises the immutable v1-v16 execution path at its historical boundary.
 * Version-specific specs keep their original assertions and partial-ledger fixtures.
 * Production startup classification and v16-to-v18 compatibility are tested separately
 * in database-initialization.spec.ts; this fixture is never used by application code.
 */
export class HistoricalV16DatabaseService extends DatabaseService {
  /** Run real LEGACY v17/v18 startup only after historical assertions, before current repositories. */
  async upgradeToCurrentSchema(): Promise<void> {
    await super.onModuleInit();
  }

  override async onModuleInit(): Promise<void> {
    if (!this.enabled) return;
    const historical = this as unknown as {
      connect(): Promise<void>;
      runLegacyMigrations(): Promise<void>;
    };
    await historical.connect();
    await historical.runLegacyMigrations();
  }
}
