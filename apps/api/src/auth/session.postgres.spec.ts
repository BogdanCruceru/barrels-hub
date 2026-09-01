import { randomBytes, randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import type { QueryResultRow } from "pg";
import { describe, expect, it } from "vitest";
import {
  type CreatedPostgresTestDatabase,
  PostgresTestHarness,
} from "../../test/postgres-test-harness";
import { DatabaseService } from "../database/database.service";
import {
  type CreateSessionFamilyInput,
  type RotateRefreshCredentialInput,
  SessionRepository,
} from "./session.repository";

const postgresTestUrl = process.env.BH103_V9_POSTGRES_URL;
const remotePostgresTestOptIn =
  process.env.BH103_V11_ALLOW_REMOTE_POSTGRES_TEST?.toLowerCase() === "true";
const postgresHarness = new PostgresTestHarness({
  allowRemote: remotePostgresTestOptIn,
  prefixRoot: "bh103_b34",
  sourceConnectionString: postgresTestUrl,
});

interface CountRow extends QueryResultRow {
  count: string | number;
}

interface FamilyStateRow extends QueryResultRow {
  active: boolean;
  revocation_reason: string | null;
  revoked_at: Date | string | null;
  version: number;
}

interface ReuseStateRow extends QueryResultRow {
  reuse_detected_at: Date | string | null;
}

function postgresDatabase(connectionString: string): DatabaseService {
  return new DatabaseService(
    new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: connectionString }),
  );
}

async function openDatabases(
  created: CreatedPostgresTestDatabase,
  count: number,
): Promise<DatabaseService[]> {
  const databases = Array.from({ length: count }, () => postgresDatabase(created.connectionString));
  try {
    await databases[0]?.onModuleInit();
    await Promise.all(databases.slice(1).map((database) => database.onModuleInit()));
    return databases;
  } catch (error) {
    await Promise.allSettled(databases.map((database) => database.onApplicationShutdown()));
    throw new Error("postgres_test_database_initialization_failed", { cause: error });
  }
}

async function insertUser(database: DatabaseService): Promise<string> {
  const userId = randomUUID();
  await database.query(
    `INSERT INTO users
       (id, display_name, employee_code, secret_hash, active,
        roles, location_ids, created_at, updated_at)
     VALUES ($1, 'B3.4 PostgreSQL Test', $2, 'test-only-hash', true,
             '["STAFF"]'::jsonb, '[]'::jsonb, now(), now())`,
    [userId, `b34.${userId}`],
  );
  return userId;
}

function createInput(userId: string): CreateSessionFamilyInput {
  return {
    absoluteTtlSeconds: 3_600,
    familyId: randomUUID(),
    idleTtlSeconds: 1_800,
    maxActiveFamilies: 10,
    tokenHash: randomBytes(32),
    tokenHashKeyVersion: 1,
    tokenId: randomUUID(),
    userId,
  };
}

function rotationInput(
  predecessor: CreateSessionFamilyInput,
  overrides: Partial<RotateRefreshCredentialInput> = {},
): RotateRefreshCredentialInput {
  return {
    graceSeconds: 30,
    idleTtlSeconds: 1_800,
    presentedTokenHash: predecessor.tokenHash,
    presentedTokenHashKeyVersion: predecessor.tokenHashKeyVersion,
    successorTokenHash: randomBytes(32),
    successorTokenHashKeyVersion: 1,
    successorTokenId: randomUUID(),
    ...overrides,
  };
}

async function createStoredSession(
  repository: SessionRepository,
  userId: string,
): Promise<CreateSessionFamilyInput> {
  const input = createInput(userId);
  const result = await repository.createSessionFamily(input);
  if (result.status !== "created") throw new Error("postgres_session_seed_failed");
  return input;
}

async function count(
  database: DatabaseService,
  text: string,
  values: readonly unknown[] = [],
): Promise<number> {
  const result = await database.query<CountRow>(text, values);
  return Number(result.rows[0]?.count ?? 0);
}

async function waitForTriggerSleep(database: DatabaseService): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const sleeping = await count(
      database,
      `SELECT count(*) AS count
       FROM pg_stat_activity
       WHERE datname = current_database()
         AND wait_event = 'PgSleep'`,
    );
    if (sleeping > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("postgres_sleep_trigger_not_observed");
}

describe.skipIf(!postgresHarness.target.allowed)("Session PostgreSQL 17 concurrency", () => {
  it("serializes two marked-login family creations at the active-family limit", async () => {
    const created = await postgresHarness.createDatabase("bh103_b34_family_limit");
    let databases: DatabaseService[] = [];
    try {
      databases = await openDatabases(created, 3);
      const [firstDatabase, secondDatabase, observer] = databases;
      if (!firstDatabase || !secondDatabase || !observer) {
        throw new Error("postgres_database_missing");
      }
      const firstRepository = new SessionRepository(firstDatabase);
      const secondRepository = new SessionRepository(secondDatabase);
      const userId = await insertUser(firstDatabase);
      for (let index = 0; index < 9; index += 1) {
        await createStoredSession(firstRepository, userId);
      }
      const firstInput = createInput(userId);
      const secondInput = createInput(userId);
      await observer.query(`
        CREATE FUNCTION b45_pause_family_creation() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
          PERFORM pg_sleep(2);
          RETURN NEW;
        END
        $$;
        CREATE TRIGGER b45_pause_family_creation_trigger
        BEFORE INSERT ON auth_session_families
        FOR EACH ROW EXECUTE FUNCTION b45_pause_family_creation();
      `);

      const firstPromise = firstRepository.createSessionFamily(firstInput);
      await waitForTriggerSleep(observer);
      const secondPromise = secondRepository.createSessionFamily(secondInput);
      const results = await Promise.all([firstPromise, secondPromise]);

      expect(results.map((result) => result.status).sort()).toEqual([
        "created",
        "session_limit_reached",
      ]);
      expect(
        await count(
          firstDatabase,
          `SELECT count(*) AS count
           FROM auth_session_families
           WHERE user_id = $1
             AND revoked_at IS NULL
             AND idle_expires_at > clock_timestamp()
             AND absolute_expires_at > clock_timestamp()`,
          [userId],
        ),
      ).toBe(10);
      expect(
        await count(
          firstDatabase,
          `SELECT count(*) AS count
           FROM auth_session_families family
           JOIN auth_refresh_tokens token ON token.family_id = family.id
           WHERE family.user_id = $1`,
          [userId],
        ),
      ).toBe(10);
      const rejectedInput =
        results[0]?.status === "session_limit_reached" ? firstInput : secondInput;
      expect(
        await count(
          firstDatabase,
          `SELECT count(*) AS count
           FROM auth_session_families family
           LEFT JOIN auth_refresh_tokens token ON token.family_id = family.id
           WHERE family.id = $1 OR token.id = $2`,
          [rejectedInput.familyId, rejectedInput.tokenId],
        ),
      ).toBe(0);
    } finally {
      await postgresHarness.closeAndDrop(created, databases);
    }
  }, 120_000);

  it("allows one concurrent refresh winner and one grace conflict without branching", async () => {
    const created = await postgresHarness.createDatabase("bh103_b34_concurrent_refresh");
    let databases: DatabaseService[] = [];
    try {
      databases = await openDatabases(created, 2);
      const [firstDatabase, secondDatabase] = databases;
      if (!firstDatabase || !secondDatabase) throw new Error("postgres_database_missing");
      const firstRepository = new SessionRepository(firstDatabase);
      const secondRepository = new SessionRepository(secondDatabase);
      const predecessor = await createStoredSession(
        firstRepository,
        await insertUser(firstDatabase),
      );

      const results = await Promise.all([
        firstRepository.rotateRefreshCredential(rotationInput(predecessor)),
        secondRepository.rotateRefreshCredential(rotationInput(predecessor)),
      ]);

      expect(results.map((result) => result.status).sort()).toEqual([
        "refresh_conflict",
        "rotated",
      ]);
      expect(
        await count(
          firstDatabase,
          "SELECT count(*) AS count FROM auth_refresh_tokens WHERE family_id = $1",
          [predecessor.familyId],
        ),
      ).toBe(2);
      expect(
        await count(
          firstDatabase,
          `SELECT count(*) AS count FROM auth_refresh_tokens
           WHERE family_id = $1 AND generation = 2`,
          [predecessor.familyId],
        ),
      ).toBe(1);
      expect(
        await count(
          firstDatabase,
          `SELECT count(*) AS count FROM auth_refresh_tokens
           WHERE family_id = $1 AND rotated_at IS NULL`,
          [predecessor.familyId],
        ),
      ).toBe(1);
    } finally {
      await postgresHarness.closeAndDrop(created, databases);
    }
  }, 120_000);

  it("restores the predecessor when the first winner rolls back and lets the waiter rotate", async () => {
    const created = await postgresHarness.createDatabase("bh103_b34_winner_rollback");
    let databases: DatabaseService[] = [];
    try {
      databases = await openDatabases(created, 3);
      const [firstDatabase, secondDatabase, observer] = databases;
      if (!firstDatabase || !secondDatabase || !observer) {
        throw new Error("postgres_database_missing");
      }
      const firstRepository = new SessionRepository(firstDatabase);
      const secondRepository = new SessionRepository(secondDatabase);
      const predecessor = await createStoredSession(
        firstRepository,
        await insertUser(firstDatabase),
      );
      const failingSuccessorHash = randomBytes(32);
      await observer.query("CREATE TABLE b34_rotation_failures (token_hash bytea PRIMARY KEY)");
      await observer.query("INSERT INTO b34_rotation_failures (token_hash) VALUES ($1)", [
        failingSuccessorHash,
      ]);
      await observer.query(`
        CREATE FUNCTION b34_fail_selected_rotation() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
          IF EXISTS (
            SELECT 1 FROM b34_rotation_failures failure
            WHERE failure.token_hash = NEW.token_hash
          ) THEN
            PERFORM pg_sleep(2);
            RAISE EXCEPTION 'controlled rotation failure';
          END IF;
          RETURN NEW;
        END
        $$;
        CREATE TRIGGER b34_fail_selected_rotation_trigger
        BEFORE INSERT ON auth_refresh_tokens
        FOR EACH ROW EXECUTE FUNCTION b34_fail_selected_rotation();
      `);
      const failing = rotationInput(predecessor, {
        successorTokenHash: failingSuccessorHash,
      });
      const succeeding = rotationInput(predecessor);

      const failingPromise = firstRepository.rotateRefreshCredential(failing);
      await waitForTriggerSleep(observer);
      const succeedingPromise = secondRepository.rotateRefreshCredential(succeeding);
      const [failingResult, succeedingResult] = await Promise.all([
        failingPromise,
        succeedingPromise,
      ]);

      expect(failingResult).toEqual({ status: "dependency_failure" });
      expect(succeedingResult).toMatchObject({ status: "rotated" });
      expect(
        await count(observer, "SELECT count(*) AS count FROM auth_refresh_tokens WHERE id = $1", [
          failing.successorTokenId,
        ]),
      ).toBe(0);
      expect(
        await count(
          observer,
          "SELECT count(*) AS count FROM auth_refresh_tokens WHERE family_id = $1",
          [predecessor.familyId],
        ),
      ).toBe(2);
      expect(
        await count(
          observer,
          `SELECT count(*) AS count FROM auth_refresh_tokens
           WHERE family_id = $1 AND rotated_at IS NULL`,
          [predecessor.familyId],
        ),
      ).toBe(1);
    } finally {
      await postgresHarness.closeAndDrop(created, databases);
    }
  }, 120_000);

  it("serializes concurrent post-grace reuse and increments the family version once", async () => {
    const created = await postgresHarness.createDatabase("bh103_b34_post_grace_reuse");
    let databases: DatabaseService[] = [];
    try {
      databases = await openDatabases(created, 2);
      const [firstDatabase, secondDatabase] = databases;
      if (!firstDatabase || !secondDatabase) throw new Error("postgres_database_missing");
      const firstRepository = new SessionRepository(firstDatabase);
      const secondRepository = new SessionRepository(secondDatabase);
      const predecessor = await createStoredSession(
        firstRepository,
        await insertUser(firstDatabase),
      );
      await firstRepository.rotateRefreshCredential(rotationInput(predecessor));
      await firstDatabase.query(
        `UPDATE auth_refresh_tokens
         SET rotated_at = clock_timestamp() - interval '2 seconds',
             grace_expires_at = clock_timestamp() - interval '1 second'
         WHERE id = $1`,
        [predecessor.tokenId],
      );

      const results = await Promise.all([
        firstRepository.rotateRefreshCredential(rotationInput(predecessor)),
        secondRepository.rotateRefreshCredential(rotationInput(predecessor)),
      ]);

      expect(results).toEqual([{ status: "confirmed_reuse" }, { status: "confirmed_reuse" }]);
      const family = await firstDatabase.query<FamilyStateRow>(
        `SELECT app_user.active, family.revoked_at, family.revocation_reason, family.version
         FROM auth_session_families family
         JOIN users app_user ON app_user.id = family.user_id
         WHERE family.id = $1`,
        [predecessor.familyId],
      );
      expect(family.rows[0]).toMatchObject({
        active: true,
        revocation_reason: "refresh_reuse",
        version: 2,
      });
      expect(family.rows[0]?.revoked_at).not.toBeNull();
      const token = await firstDatabase.query<ReuseStateRow>(
        "SELECT reuse_detected_at FROM auth_refresh_tokens WHERE id = $1",
        [predecessor.tokenId],
      );
      expect(token.rows[0]?.reuse_detected_at).not.toBeNull();
      expect(
        await count(
          firstDatabase,
          `SELECT count(*) AS count FROM auth_refresh_tokens
           WHERE family_id = $1 AND generation > 2`,
          [predecessor.familyId],
        ),
      ).toBe(0);
    } finally {
      await postgresHarness.closeAndDrop(created, databases);
    }
  }, 120_000);

  it("serializes refresh against current-session logout without leaving a usable family", async () => {
    const created = await postgresHarness.createDatabase("bh103_b34_b45_refresh_logout");
    let databases: DatabaseService[] = [];
    try {
      databases = await openDatabases(created, 3);
      const [refreshDatabase, logoutDatabase, observer] = databases;
      if (!refreshDatabase || !logoutDatabase || !observer) {
        throw new Error("postgres_database_missing");
      }
      const refreshRepository = new SessionRepository(refreshDatabase);
      const logoutRepository = new SessionRepository(logoutDatabase);
      const predecessor = await createStoredSession(
        refreshRepository,
        await insertUser(refreshDatabase),
      );
      await observer.query(`
        CREATE FUNCTION b45_pause_successor_insert() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.generation = 2 THEN
            PERFORM pg_sleep(2);
          END IF;
          RETURN NEW;
        END
        $$;
        CREATE TRIGGER b45_pause_successor_insert_trigger
        BEFORE INSERT ON auth_refresh_tokens
        FOR EACH ROW EXECUTE FUNCTION b45_pause_successor_insert();
      `);

      const refreshPromise = refreshRepository.rotateRefreshCredential(rotationInput(predecessor));
      await waitForTriggerSleep(observer);
      const logoutPromise = logoutRepository.revokeFamilyByRefreshCredential({
        reason: "manual_logout",
        tokenHash: predecessor.tokenHash,
        tokenHashKeyVersion: predecessor.tokenHashKeyVersion,
      });
      const [refreshResult, logoutResult] = await Promise.all([refreshPromise, logoutPromise]);

      expect(refreshResult.status).toBe("rotated");
      expect(logoutResult).toEqual({ status: "revoked", transitioned: true, version: 2 });
      const family = await refreshDatabase.query<FamilyStateRow>(
        `SELECT app_user.active, family.revoked_at, family.revocation_reason, family.version
         FROM auth_session_families family
         JOIN users app_user ON app_user.id = family.user_id
         WHERE family.id = $1`,
        [predecessor.familyId],
      );
      expect(family.rows[0]).toMatchObject({
        active: true,
        revocation_reason: "manual_logout",
        version: 2,
      });
      expect(family.rows[0]?.revoked_at).not.toBeNull();
      await expect(
        refreshRepository.validateFamilyForAccessToken({
          expectedVersion: 2,
          familyId: predecessor.familyId,
          userId: predecessor.userId,
        }),
      ).resolves.toEqual({ status: "invalid" });
      expect(
        await count(
          refreshDatabase,
          "SELECT count(*) AS count FROM auth_refresh_tokens WHERE family_id = $1",
          [predecessor.familyId],
        ),
      ).toBe(refreshResult.status === "rotated" ? 2 : 1);
    } finally {
      await postgresHarness.closeAndDrop(created, databases);
    }
  }, 120_000);

  it("serializes refresh against logout-all without leaving a usable family", async () => {
    const created = await postgresHarness.createDatabase("bh103_b34_b45_refresh_logout_all");
    let databases: DatabaseService[] = [];
    try {
      databases = await openDatabases(created, 3);
      const [refreshDatabase, logoutDatabase, observer] = databases;
      if (!refreshDatabase || !logoutDatabase || !observer) {
        throw new Error("postgres_database_missing");
      }
      const refreshRepository = new SessionRepository(refreshDatabase);
      const logoutRepository = new SessionRepository(logoutDatabase);
      const predecessor = await createStoredSession(
        refreshRepository,
        await insertUser(refreshDatabase),
      );
      await observer.query(`
        CREATE FUNCTION b45_pause_successor_insert() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.generation = 2 THEN
            PERFORM pg_sleep(2);
          END IF;
          RETURN NEW;
        END
        $$;
        CREATE TRIGGER b45_pause_successor_insert_trigger
        BEFORE INSERT ON auth_refresh_tokens
        FOR EACH ROW EXECUTE FUNCTION b45_pause_successor_insert();
      `);

      const refreshPromise = refreshRepository.rotateRefreshCredential(rotationInput(predecessor));
      await waitForTriggerSleep(observer);
      const logoutPromise = logoutRepository.revokeAllUserFamilies({
        reason: "manual_logout",
        userId: predecessor.userId,
      });
      const [refreshResult, logoutResult] = await Promise.all([refreshPromise, logoutPromise]);

      expect(refreshResult.status).toBe("rotated");
      expect(logoutResult).toEqual({ revokedCount: 1, status: "revoked" });
      const family = await refreshDatabase.query<FamilyStateRow>(
        `SELECT app_user.active, family.revoked_at, family.revocation_reason, family.version
         FROM auth_session_families family
         JOIN users app_user ON app_user.id = family.user_id
         WHERE family.id = $1`,
        [predecessor.familyId],
      );
      expect(family.rows[0]).toMatchObject({
        active: true,
        revocation_reason: "manual_logout",
        version: 2,
      });
      expect(family.rows[0]?.revoked_at).not.toBeNull();
      await expect(
        refreshRepository.validateFamilyForAccessToken({
          expectedVersion: 2,
          familyId: predecessor.familyId,
          userId: predecessor.userId,
        }),
      ).resolves.toEqual({ status: "invalid" });
      expect(
        await count(
          refreshDatabase,
          "SELECT count(*) AS count FROM auth_refresh_tokens WHERE family_id = $1",
          [predecessor.familyId],
        ),
      ).toBe(refreshResult.status === "rotated" ? 2 : 1);
    } finally {
      await postgresHarness.closeAndDrop(created, databases);
    }
  }, 120_000);

  it("makes repeated concurrent current-session logout idempotent", async () => {
    const created = await postgresHarness.createDatabase("bh103_b34_b45_concurrent_logout");
    let databases: DatabaseService[] = [];
    try {
      databases = await openDatabases(created, 4);
      const [seedDatabase, secondDatabase, thirdDatabase, observer] = databases;
      if (!seedDatabase || !secondDatabase || !thirdDatabase || !observer) {
        throw new Error("postgres_database_missing");
      }
      const seedRepository = new SessionRepository(seedDatabase);
      const secondRepository = new SessionRepository(secondDatabase);
      const thirdRepository = new SessionRepository(thirdDatabase);
      const predecessor = await createStoredSession(seedRepository, await insertUser(seedDatabase));
      await observer.query(`
        CREATE FUNCTION b45_pause_first_logout() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
          IF OLD.revoked_at IS NULL
             AND NEW.revoked_at IS NOT NULL
             AND NEW.revocation_reason = 'manual_logout' THEN
            PERFORM pg_sleep(2);
          END IF;
          RETURN NEW;
        END
        $$;
        CREATE TRIGGER b45_pause_first_logout_trigger
        BEFORE UPDATE ON auth_session_families
        FOR EACH ROW EXECUTE FUNCTION b45_pause_first_logout();
      `);
      const revokeInput = {
        reason: "manual_logout" as const,
        tokenHash: predecessor.tokenHash,
        tokenHashKeyVersion: predecessor.tokenHashKeyVersion,
      };

      const firstPromise = seedRepository.revokeFamilyByRefreshCredential(revokeInput);
      await waitForTriggerSleep(observer);
      const results = await Promise.all([
        firstPromise,
        secondRepository.revokeFamilyByRefreshCredential(revokeInput),
        thirdRepository.revokeFamilyByRefreshCredential(revokeInput),
      ]);

      expect(results).toEqual([
        { status: "revoked", transitioned: true, version: 2 },
        { status: "revoked", transitioned: false, version: 2 },
        { status: "revoked", transitioned: false, version: 2 },
      ]);
      const family = await seedDatabase.query<FamilyStateRow>(
        `SELECT app_user.active, family.revoked_at, family.revocation_reason, family.version
         FROM auth_session_families family
         JOIN users app_user ON app_user.id = family.user_id
         WHERE family.id = $1`,
        [predecessor.familyId],
      );
      expect(family.rows[0]).toMatchObject({
        active: true,
        revocation_reason: "manual_logout",
        version: 2,
      });
      expect(family.rows[0]?.revoked_at).not.toBeNull();
    } finally {
      await postgresHarness.closeAndDrop(created, databases);
    }
  }, 120_000);

  it("avoids deadlock when rotation races a user update plus family revocation", async () => {
    const created = await postgresHarness.createDatabase("bh103_b34_rotation_revocation");
    let databases: DatabaseService[] = [];
    try {
      databases = await openDatabases(created, 2);
      const [rotationDatabase, revocationDatabase] = databases;
      if (!rotationDatabase || !revocationDatabase) {
        throw new Error("postgres_database_missing");
      }
      const rotationRepository = new SessionRepository(rotationDatabase);
      const revocationRepository = new SessionRepository(revocationDatabase);
      const predecessor = await createStoredSession(
        rotationRepository,
        await insertUser(rotationDatabase),
      );

      const [rotationResult, revocationResult] = await Promise.all([
        rotationRepository.rotateRefreshCredential(rotationInput(predecessor)),
        revocationDatabase.transaction(async (transaction) => {
          await transaction.query("UPDATE users SET active = false WHERE id = $1", [
            predecessor.userId,
          ]);
          return revocationRepository.revokeAllUserFamiliesInTransaction(transaction, {
            reason: "user_deactivated",
            userId: predecessor.userId,
          });
        }),
      ]);

      expect(["invalid", "rotated"]).toContain(rotationResult.status);
      expect(revocationResult).toEqual({ revokedCount: 1, status: "revoked" });
      const family = await rotationDatabase.query<FamilyStateRow>(
        `SELECT app_user.active, family.revoked_at, family.revocation_reason, family.version
         FROM auth_session_families family
         JOIN users app_user ON app_user.id = family.user_id
         WHERE family.id = $1`,
        [predecessor.familyId],
      );
      expect(family.rows[0]).toMatchObject({
        active: false,
        revocation_reason: "user_deactivated",
        version: 2,
      });
      expect(family.rows[0]?.revoked_at).not.toBeNull();
      await expect(
        rotationRepository.validateFamilyForAccessToken({
          expectedVersion: 2,
          familyId: predecessor.familyId,
          userId: predecessor.userId,
        }),
      ).resolves.toEqual({ status: "invalid" });
      expect(
        await count(
          rotationDatabase,
          `SELECT count(*) AS count FROM auth_refresh_tokens
           WHERE family_id = $1 AND rotated_at IS NULL`,
          [predecessor.familyId],
        ),
      ).toBe(1);
    } finally {
      await postgresHarness.closeAndDrop(created, databases);
    }
  }, 120_000);
});
